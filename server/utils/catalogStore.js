const supabaseAdmin = require('../config/supabaseAdmin');
const {
    slugifyId,
    canonicalBranchCode,
    isDataUri,
    normalizeBranch,
    normalizeSemester,
    normalizeChapterItem,
    normalizeFileObj,
    normalizeSubject,
    normalizeCatalogV2,
    migrateLegacyAppDataToCatalogV2,
    normalizeCommentsSettings,
    normalizeCatalogSettings
} = require('./catalogSchema');

const BUCKET = 'academic-files';
const CATALOG_PATH = 'published_state/catalog.json';
const LEGACY_STATE_PATH = 'published_state/app_data.json';
const META_PATH = 'published_state/catalog_meta.json';

let cache = {
    version: 0,
    updatedAt: null,
    updatedBy: null,
    catalog: null,
    hydrated: false
};

let writeQueue = Promise.resolve();
const metricLocks = new Map();
const metricOverlay = new Map();
const commentSlowModeMap = new Map();
const commentDailyCountMap = new Map();
const commentBurstDedupeMap = new Map();

function runWithMetricLock(assId, taskFn) {
    const prev = metricLocks.get(assId) || Promise.resolve();
    const next = prev.then(taskFn, taskFn);
    const cleaned = next.finally(() => {
        if (metricLocks.get(assId) === cleaned) metricLocks.delete(assId);
    });
    metricLocks.set(assId, cleaned);
    return next;
}

function parsePositiveInt(val) {
    const num = Number(val);
    return Number.isInteger(num) && num >= 0 ? num : null;
}

async function downloadJsonFromStorage(filePath) {
    try {
        const storage = supabaseAdmin.storage && supabaseAdmin.storage.from(BUCKET);
        if (!storage || typeof storage.download !== 'function') return null;
        const { data: blobData, error } = await storage.download(`${filePath}?t=${Date.now()}`);
        if (error || !blobData) return null;
        const text = typeof blobData.text === 'function'
            ? await blobData.text()
            : Buffer.isBuffer(blobData)
                ? blobData.toString('utf-8')
                : String(blobData);
        const parsed = JSON.parse(text);
        return (parsed && typeof parsed === 'object') ? parsed : null;
    } catch {
        return null;
    }
}

async function uploadJsonToStorage(filePath, payload) {
    const storage = supabaseAdmin.storage && supabaseAdmin.storage.from(BUCKET);
    if (!storage || typeof storage.upload !== 'function') {
        return { error: { message: 'Supabase storage unavailable' } };
    }
    const buffer = Buffer.from(JSON.stringify(payload, null, 2), 'utf-8');
    return await storage.upload(filePath, buffer, {
        contentType: 'application/json',
        cacheControl: '0',
        upsert: true
    });
}

async function readMetaTable() {
    try {
        const { data, error } = await supabaseAdmin
            .from('catalog_meta')
            .select('catalog_version, catalog_json, updated_at, updated_by')
            .eq('id', 'global')
            .maybeSingle();
        if (!error && data) {
            return {
                version: parsePositiveInt(data.catalog_version) || 0,
                updatedAt: data.updated_at || null,
                updatedBy: data.updated_by || null,
                catalogJson: (data.catalog_json && typeof data.catalog_json === 'object') ? data.catalog_json : null
            };
        }
    } catch {
        // Optional table
    }
    return null;
}

async function readDbAssignmentMetricsMap() {
    const metricMap = new Map();
    try {
        const { data } = await supabaseAdmin.from('assignments').select('id, views, downloads, comments');
        if (Array.isArray(data)) {
            data.forEach((row) => {
                if (!row || !row.id) return;
                metricMap.set(String(row.id), {
                    views: Math.max(0, Number(row.views) || 0),
                    downloads: Math.max(0, Number(row.downloads) || 0),
                    comments: Array.isArray(row.comments) ? row.comments : []
                });
            });
        }
    } catch {
        // Optional assignments table read
    }
    return metricMap;
}

async function getExistingDbAssignmentMetric(assId, dbMetricsMap) {
    if (dbMetricsMap && dbMetricsMap.has(assId)) return dbMetricsMap.get(assId);
    try {
        const res = await supabaseAdmin
            .from('assignments')
            .select('id, views, downloads, comments')
            .eq('id', assId)
            .maybeSingle();
        if (res && res.data && res.data.id) {
            return {
                views: Math.max(0, Number(res.data.views) || 0),
                downloads: Math.max(0, Number(res.data.downloads) || 0),
                comments: Array.isArray(res.data.comments) ? res.data.comments : []
            };
        }
    } catch {
        // Optional row lookup
    }
    return null;
}

async function mergeMonotonicAssignmentMetrics(assignmentsList, extraCatalogAssignments = []) {
    if (!Array.isArray(assignmentsList) || assignmentsList.length === 0) return;
    const dbMetricsMap = await readDbAssignmentMetricsMap();
    const catMap = new Map();
    (Array.isArray(extraCatalogAssignments) ? extraCatalogAssignments : []).forEach((item) => {
        if (!item || !item.id) return;
        catMap.set(String(item.id), {
            views: Math.max(0, Number(item.views) || 0),
            downloads: Math.max(0, Number(item.downloads) || 0),
            comments: Array.isArray(item.comments) ? item.comments : []
        });
    });

    for (const a of assignmentsList) {
        if (!a || !a.id) continue;
        const id = String(a.id);
        const dbMetric = await getExistingDbAssignmentMetric(id, dbMetricsMap);
        const catMetric = catMap.get(id);
        const overlayMetric = metricOverlay.get(id);
        a.views = Math.max(0, Number(a.views) || 0, dbMetric ? dbMetric.views : 0, catMetric ? catMetric.views : 0, overlayMetric ? overlayMetric.views : 0);
        a.downloads = Math.max(0, Number(a.downloads) || 0, dbMetric ? dbMetric.downloads : 0, catMetric ? catMetric.downloads : 0, overlayMetric ? overlayMetric.downloads : 0);

        // Preserve server comments (merge by id, server wins on matching id)
        const serverComments = mergeCommentArrays(
            catMetric ? catMetric.comments : [],
            dbMetric ? dbMetric.comments : []
        );
        const mergedComments = new Map();
        normalizeCommentList(a.comments).forEach((c) => mergedComments.set(c.id, c));
        serverComments.forEach((c) => mergedComments.set(c.id, c));
        a.comments = Array.from(mergedComments.values());
    }
}

async function syncPostgresTables(catalogV2) {
    try {
        await supabaseAdmin
            .from('catalog_meta')
            .upsert({
                id: 'global',
                catalog_version: catalogV2.catalog_version,
                catalog_json: catalogV2,
                updated_at: catalogV2.updated_at,
                updated_by: catalogV2.updated_by || 'admin'
            });
    } catch {
        // Ignore if catalog_meta lacks new columns or table doesn't exist
    }

    try {
        if (Array.isArray(catalogV2.branches)) {
            for (const b of catalogV2.branches) {
                await supabaseAdmin.from('branches').upsert({
                    code: b.code,
                    name: b.name,
                    display_order: b.order,
                    is_active: b.active !== false,
                    updated_at: catalogV2.updated_at,
                    updated_by: catalogV2.updated_by || 'admin'
                });
            }
        }
    } catch {
        // Optional branches table
    }

    try {
        if (Array.isArray(catalogV2.semesters)) {
            for (const s of catalogV2.semesters) {
                await supabaseAdmin.from('semesters').upsert({
                    id: s.id,
                    name: s.name,
                    display_order: s.order,
                    updated_at: catalogV2.updated_at,
                    updated_by: catalogV2.updated_by || 'admin'
                });
            }
        }
    } catch {
        // Optional semesters table
    }

    try {
        if (Array.isArray(catalogV2.subjects)) {
            for (const subj of catalogV2.subjects) {
                await supabaseAdmin.from('subjects').upsert({
                    id: subj.id,
                    slug: subj.slug || subj.id,
                    code: subj.code,
                    title: subj.title,
                    aliases: subj.aliases || [],
                    semester: subj.semester,
                    branches: subj.branches,
                    display_order: subj.order,
                    coming_soon: Boolean(subj.comingSoon),
                    resources: subj.resources,
                    custom_links: subj.customLinks || [],
                    chapters: subj.chapters || [],
                    question_banks: subj.questionBanks || [],
                    assignments: subj.assignments || [],
                    updated_at: catalogV2.updated_at,
                    updated_by: catalogV2.updated_by || 'admin'
                });
            }
        }
    } catch {
        // Optional extended columns
    }

    try {
        if (Array.isArray(catalogV2.assignments)) {
            const validIds = new Set();
            const existingMetricMap = await readDbAssignmentMetricsMap();
            for (const a of catalogV2.assignments) {
                if (!a || !a.id) continue;
                const assId = String(a.id);
                validIds.add(assId);
                const existingRowMetric = await getExistingDbAssignmentMetric(assId, existingMetricMap);
                const overlayMetric = metricOverlay.get(assId);
                const nextViews = Math.max(0, Number(a.views) || 0, existingRowMetric ? existingRowMetric.views : 0, overlayMetric ? overlayMetric.views : 0);
                const nextDownloads = Math.max(0, Number(a.downloads) || 0, existingRowMetric ? existingRowMetric.downloads : 0, overlayMetric ? overlayMetric.downloads : 0);
                a.views = nextViews;
                a.downloads = nextDownloads;
                const serverComments = existingRowMetric && Array.isArray(existingRowMetric.comments) ? existingRowMetric.comments : [];
                const mergedComments = new Map();
                normalizeCommentList(a.comments).forEach((c) => mergedComments.set(c.id, c));
                normalizeCommentList(serverComments).forEach((c) => mergedComments.set(c.id, c));
                a.comments = Array.from(mergedComments.values());
                const row = {
                    id: assId,
                    subject_key: String(a.subject_key || a.subjectKey || ''),
                    chapter_id: String(a.chapter_id || a.chapterId || ''),
                    unit: a.unit || null,
                    chapter_title: a.chapter_title || a.chapterTitle || null,
                    num: Number.isFinite(Number(a.num)) ? Number(a.num) : null,
                    title: String(a.title || a.id),
                    question_file: String(a.question_file || a.questionFile || ''),
                    answer_file: String(a.answer_file || a.answerFile || ''),
                    question_data_url: String(a.question_data_url || a.questionDataUrl || ''),
                    answer_data_url: String(a.answer_data_url || a.answerDataUrl || ''),
                    question_preview: a.question_preview || a.questionPreview || null,
                    answer_preview: a.answer_preview || a.answerPreview || null,
                    views: nextViews,
                    downloads: nextDownloads,
                    is_custom: a.is_custom !== undefined ? Boolean(a.is_custom) : (a.isCustom !== undefined ? Boolean(a.isCustom) : true),
                    comments: a.comments
                };
                if (row.subject_key && row.chapter_id && row.question_file && row.question_data_url) {
                    await supabaseAdmin.from('assignments').upsert(row);
                }
            }
            const { data: existingRows } = await supabaseAdmin.from('assignments').select('id');
            if (Array.isArray(existingRows)) {
                const toDelete = existingRows.map(r => r && r.id).filter(id => id && !validIds.has(String(id)));
                if (toDelete.length > 0) {
                    await supabaseAdmin.from('assignments').delete().in('id', toDelete);
                }
            }
        }
    } catch {
        // Optional assignments table sync
    }
}

async function offloadBase64FileObj(doc, folderHint = 'migrated/general') {
    if (!doc || typeof doc !== 'object') return doc;
    const rawUrl = typeof doc.url === 'string' ? doc.url.trim() : '';
    const rawData = typeof doc.data === 'string' ? doc.data.trim() : '';
    const existingNonData = [rawUrl, doc.publicUrl, rawData].find(v => typeof v === 'string' && v.trim() && !isDataUri(v));
    if (existingNonData) {
        const clean = { ...doc, url: existingNonData.trim() };
        delete clean.data;
        delete clean.type;
        return clean;
    }

    const dataUri = isDataUri(rawUrl) ? rawUrl : (isDataUri(rawData) ? rawData : '');
    if (!dataUri) return doc;

    const match = dataUri.match(/^data:(application\/pdf|image\/(?:png|jpeg|jpg|webp));base64,(.+)$/i);
    if (!match) return null;

    const mime = match[1].toLowerCase();
    const ext = mime === 'application/pdf' ? 'pdf' : (mime.split('/')[1] === 'jpeg' ? 'jpg' : mime.split('/')[1]);
    const buffer = Buffer.from(match[2], 'base64');
    if (!buffer || buffer.length === 0) return null;

    try {
        const storage = supabaseAdmin.storage && supabaseAdmin.storage.from(BUCKET);
        if (storage && typeof storage.upload === 'function' && typeof storage.getPublicUrl === 'function') {
            const cleanName = String(doc.name || `document.${ext}`).replace(/[^a-zA-Z0-9.\-_]/g, '_');
            const targetPath = `${folderHint}/${Date.now()}_${cleanName}`;
            const { error } = await storage.upload(targetPath, buffer, {
                contentType: mime,
                upsert: false
            });
            if (!error) {
                const { data: pub } = storage.getPublicUrl(targetPath);
                if (pub && pub.publicUrl) {
                    const offloaded = {
                        ...doc,
                        url: pub.publicUrl,
                        size: Number(doc.size) || buffer.length,
                        mime
                    };
                    delete offloaded.data;
                    delete offloaded.type;
                    return offloaded;
                }
            }
        }
    } catch {
        // Fall through to stripping base64 so catalog JSON never stores oversized data URIs
    }
    return null;
}

async function offloadCatalogBase64Files(rawCatalog) {
    if (!rawCatalog || typeof rawCatalog !== 'object') return rawCatalog;
    const attachedNames = new Set();
    if (Array.isArray(rawCatalog.subjects)) {
        for (const subj of rawCatalog.subjects) {
            if (!subj || typeof subj !== 'object') continue;
            const sId = String(subj.id || 'subject').replace(/[^a-zA-Z0-9_-]/g, '-');
            for (const ch of (Array.isArray(subj.chapters) ? subj.chapters : [])) {
                if (ch && ch.files && ch.files.notes) {
                    const off = await offloadBase64FileObj(ch.files.notes, `notes/${sId}/${ch.id || 'unit'}`);
                    if (off) {
                        ch.files.notes = off;
                        if (off.name) attachedNames.add(`${sId}|notes|${off.name}|${off.size || 0}`);
                    } else delete ch.files.notes;
                }
            }
            for (const qb of (Array.isArray(subj.questionBanks) ? subj.questionBanks : [])) {
                if (!qb || !qb.files) continue;
                for (const slot of ['qb_questions', 'qb_answers']) {
                    if (qb.files[slot]) {
                        const off = await offloadBase64FileObj(qb.files[slot], `question_bank/${sId}/${qb.id || 'unit'}`);
                        if (off) {
                            qb.files[slot] = off;
                            if (off.name) attachedNames.add(`${sId}|qb|${off.name}|${off.size || 0}`);
                        } else delete qb.files[slot];
                    }
                }
            }
        }
    }
    if (rawCatalog.docs && typeof rawCatalog.docs === 'object') {
        for (const k of Object.keys(rawCatalog.docs)) {
            const val = rawCatalog.docs[k];
            if (!val || typeof val !== 'object') {
                delete rawCatalog.docs[k];
                continue;
            }
            // Drop legacy doc_upload_* copy if equivalent file was already uploaded/attached on chapter or QB
            const keyLower = k.toLowerCase();
            const isMatchingAttached = Array.from(attachedNames).some((sig) => {
                const [sid, kind, nm, sz] = sig.split('|');
                return keyLower.includes(sid.toLowerCase()) && keyLower.includes(kind) &&
                    String(val.name || '') === nm && Number(val.size || 0) === Number(sz);
            });
            if (isMatchingAttached) {
                delete rawCatalog.docs[k];
                continue;
            }
            const off = await offloadBase64FileObj(val, 'migrated/docs');
            if (off) rawCatalog.docs[k] = off;
            else delete rawCatalog.docs[k];
        }
    }
    return rawCatalog;
}

async function hydrateFromBackend(force = false) {
    if (cache.hydrated && !force) {
        return cache;
    }

    const [catalogFile, metaFile, dbMeta, legacyAppData] = await Promise.all([
        downloadJsonFromStorage(CATALOG_PATH),
        downloadJsonFromStorage(META_PATH),
        readMetaTable(),
        downloadJsonFromStorage(LEGACY_STATE_PATH)
    ]);

    let rawCandidate = null;
    if (dbMeta && dbMeta.catalogJson && Number(dbMeta.catalogJson.schema_version) >= 2) {
        rawCandidate = dbMeta.catalogJson;
    }
    if (catalogFile && Number(catalogFile.schema_version) >= 2) {
        const fileVer = Number(catalogFile.catalog_version || 0);
        const dbVer = rawCandidate ? Number(rawCandidate.catalog_version || 0) : -1;
        if (!rawCandidate || fileVer >= dbVer) {
            rawCandidate = catalogFile;
        }
    }

    let chosenCatalog = null;
    if (rawCandidate) {
        const offloaded = await offloadCatalogBase64Files(JSON.parse(JSON.stringify(rawCandidate)));
        chosenCatalog = normalizeCatalogV2(offloaded);
    } else if (legacyAppData && Object.keys(legacyAppData).length > 0) {
        // Automatic lossless migration from legacy app_data.json
        chosenCatalog = normalizeCatalogV2(migrateLegacyAppDataToCatalogV2(legacyAppData));
    }

    if (!chosenCatalog) {
        chosenCatalog = normalizeCatalogV2({ schema_version: 2, catalog_version: 0, branches: [], semesters: [], subjects: [], assignments: [] });
    }

    const verCandidates = [
        chosenCatalog ? parsePositiveInt(chosenCatalog.catalog_version) : null,
        metaFile ? parsePositiveInt(metaFile.catalog_version) : null,
        dbMeta ? parsePositiveInt(dbMeta.version) : null,
        cache.version
    ].filter(v => v !== null && v > 0);

    const hasRealContent = chosenCatalog.subjects.length > 0 || chosenCatalog.branches.length > 0;
    const resolvedVersion = verCandidates.length > 0 ? Math.max(...verCandidates) : (hasRealContent ? 1 : 0);
    const resolvedUpdatedAt =
        (metaFile && metaFile.updated_at) ||
        (chosenCatalog && chosenCatalog.updated_at) ||
        (dbMeta && dbMeta.updatedAt) ||
        cache.updatedAt ||
        new Date().toISOString();
    const resolvedUpdatedBy =
        (metaFile && metaFile.updated_by) ||
        (chosenCatalog && chosenCatalog.updated_by) ||
        (dbMeta && dbMeta.updatedBy) ||
        cache.updatedBy ||
        'system';

    chosenCatalog.catalog_version = resolvedVersion;
    chosenCatalog.updated_at = resolvedUpdatedAt;
    chosenCatalog.updated_by = resolvedUpdatedBy;

    cache = {
        version: resolvedVersion,
        updatedAt: resolvedUpdatedAt,
        updatedBy: resolvedUpdatedBy,
        catalog: chosenCatalog,
        hydrated: true
    };

    return cache;
}

async function persistCatalog(nextCatalog, expectedVersion, forceOverwrite, updatedBy, opts = {}) {
    const current = await hydrateFromBackend(false);
    const currentVersion = current.version || 0;
    const parsedExpected = parsePositiveInt(expectedVersion);

    if (parsedExpected !== null && parsedExpected < currentVersion && !forceOverwrite) {
        return {
            conflict: true,
            serverVersion: currentVersion,
            updatedAt: current.updatedAt,
            updatedBy: current.updatedBy,
            latestCatalog: current.catalog
        };
    }

    const nextVersion = currentVersion + 1;
    const updatedAt = new Date().toISOString();
    const actor = String(updatedBy || 'admin');

    const preserveSettings = opts.preserveSettings !== false;
    const resolvedSettings = (preserveSettings && current && current.version > 0 && current.catalog && current.catalog.settings)
        ? current.catalog.settings
        : nextCatalog.settings;

    const normalized = normalizeCatalogV2({
        ...nextCatalog,
        schema_version: 2,
        catalog_version: nextVersion,
        updated_at: updatedAt,
        updated_by: actor,
        settings: resolvedSettings
    });

    await mergeMonotonicAssignmentMetrics(
        normalized.assignments,
        current && current.catalog ? current.catalog.assignments : []
    );

    const { error } = await uploadJsonToStorage(CATALOG_PATH, normalized);
    if (error) {
        return { error };
    }

    await Promise.all([
        uploadJsonToStorage(META_PATH, { catalog_version: nextVersion, updated_at: updatedAt, updated_by: actor }),
        syncPostgresTables(normalized)
    ]);

    cache = {
        version: nextVersion,
        updatedAt,
        updatedBy: actor,
        catalog: normalized,
        hydrated: true
    };

    return {
        conflict: false,
        catalog_version: nextVersion,
        updated_at: updatedAt,
        updated_by: actor,
        catalog: normalized
    };
}

function enqueueWrite(taskFn) {
    const run = writeQueue.then(taskFn, taskFn);
    writeQueue = run.catch(() => {});
    return run;
}

async function getVersionMeta(forceRefresh = false) {
    const state = await hydrateFromBackend(forceRefresh);
    return {
        catalog_version: state.version || 0,
        updated_at: state.updatedAt || new Date().toISOString(),
        updated_by: state.updatedBy || 'system'
    };
}

async function getCatalog(forceRefresh = false) {
    const state = await hydrateFromBackend(forceRefresh);
    return {
        catalog_version: state.version || 0,
        updated_at: state.updatedAt || new Date().toISOString(),
        updated_by: state.updatedBy || 'system',
        catalog: state.catalog
    };
}

async function saveCatalogState({ data, expectedVersion, forceOverwrite = false, updatedBy = 'admin' }) {
    return enqueueWrite(async () => {
        const current = await hydrateFromBackend(false);
        const baselineSubjects = current.catalog ? current.catalog.subjects : [];
        let nextCatalog;
        if (data && Number(data.schema_version) >= 2 && Array.isArray(data.subjects)) {
            const offloaded = await offloadCatalogBase64Files(JSON.parse(JSON.stringify(data)));
            nextCatalog = normalizeCatalogV2(offloaded);
        } else {
            nextCatalog = migrateLegacyAppDataToCatalogV2(data || {}, { baselineSubjects });
        }
        return persistCatalog(nextCatalog, expectedVersion, forceOverwrite, updatedBy);
    });
}

async function mutateCatalog(mutatorFn, { expectedVersion, forceOverwrite = false, updatedBy = 'admin', preserveSettings = true } = {}) {
    return enqueueWrite(async () => {
        const current = await hydrateFromBackend(false);
        const cloned = JSON.parse(JSON.stringify(current.catalog || normalizeCatalogV2({})));
        const errorOrResult = await mutatorFn(cloned);
        if (errorOrResult && errorOrResult.validationError) {
            return { validationError: errorOrResult.validationError };
        }
        return persistCatalog(cloned, expectedVersion, forceOverwrite, updatedBy, { preserveSettings });
    });
}

async function saveBranch(payload, opts = {}) {
    const rawCode = String(payload.code || '').trim().toUpperCase();
    const code = canonicalBranchCode(rawCode);
    const name = String(payload.name || '').trim();
    if (!code || !name || !/^[A-Z0-9_-]{1,24}$/.test(code)) {
        return { validationError: 'Branch code (1-24 alphanumeric/hyphen/underscore) and display name are required.' };
    }
    return mutateCatalog((cat) => {
        const existingIdx = cat.branches.findIndex(b => canonicalBranchCode(b.code) === code);
        const updated = normalizeBranch({
            code,
            name,
            order: existingIdx >= 0 ? cat.branches[existingIdx].order : (cat.branches.length + 1),
            active: payload.active !== false
        }, cat.branches.length);
        if (existingIdx >= 0) {
            cat.branches[existingIdx] = updated;
        } else {
            cat.branches.push(updated);
        }
        cat.branches.sort((a, b) => a.order - b.order);
    }, opts);
}

async function deleteBranch(codeInput, opts = {}) {
    const code = String(codeInput || '').trim().toUpperCase();
    if (!code || code === 'ALL') {
        return { validationError: 'Valid non-ALL branch code is required.' };
    }
    return mutateCatalog((cat) => {
        cat.branches = cat.branches
            .filter(b => b.code.toUpperCase() !== code)
            .map((b, idx) => ({ ...b, order: idx + 1 }));
        cat.subjects.forEach((s) => {
            if (Array.isArray(s.branches)) {
                s.branches = s.branches.filter(b => b !== code);
            }
        });
        supabaseAdmin.from('branches').delete().eq('code', code).catch(() => {});
    }, opts);
}

async function reorderBranches(orderedCodes, opts = {}) {
    if (!Array.isArray(orderedCodes) || orderedCodes.length === 0) {
        return { validationError: 'orderedCodes array is required.' };
    }
    return mutateCatalog((cat) => {
        const orderIndex = new Map(orderedCodes.map((c, idx) => [String(c).toUpperCase(), idx + 1]));
        cat.branches.forEach((b, i) => {
            b.order = orderIndex.get(b.code.toUpperCase()) || (1000 + i);
        });
        cat.branches.sort((a, b) => a.order - b.order);
        cat.branches.forEach((b, i) => { b.order = i + 1; });
    }, opts);
}

async function saveSemester(payload, opts = {}) {
    const id = String(payload.id || payload.name || '').trim();
    const name = String(payload.name || id).trim();
    if (!id || !name) {
        return { validationError: 'Semester name is required.' };
    }
    return mutateCatalog((cat) => {
        const editId = String(payload.editId || '').trim();
        const targetId = editId || id;
        const idx = cat.semesters.findIndex(s => s.id === targetId || s.name === targetId);
        const item = normalizeSemester({
            id: targetId,
            name,
            order: idx >= 0 ? cat.semesters[idx].order : (cat.semesters.length + 1)
        }, cat.semesters.length);
        if (idx >= 0) {
            const oldName = cat.semesters[idx].name;
            cat.semesters[idx] = item;
            if (oldName && oldName !== item.name) {
                cat.subjects.forEach((subj) => {
                    if (subj.semester === oldName) subj.semester = item.name;
                });
            }
        } else {
            cat.semesters.push(item);
        }
        cat.semesters.sort((a, b) => a.order - b.order);
    }, opts);
}

async function deleteSemester(idInput, opts = {}) {
    const id = String(idInput || '').trim();
    if (!id) return { validationError: 'Semester ID is required.' };
    return mutateCatalog((cat) => {
        cat.semesters = cat.semesters
            .filter(s => s.id !== id && s.name !== id)
            .map((s, idx) => ({ ...s, order: idx + 1 }));
        supabaseAdmin.from('semesters').delete().eq('id', id).catch(() => {});
    }, opts);
}

async function reorderSemesters(orderedIds, opts = {}) {
    if (!Array.isArray(orderedIds) || orderedIds.length === 0) {
        return { validationError: 'orderedIds array is required.' };
    }
    return mutateCatalog((cat) => {
        const orderIndex = new Map(orderedIds.map((id, idx) => [String(id), idx + 1]));
        cat.semesters.forEach((s, i) => {
            s.order = orderIndex.get(s.id) || (1000 + i);
        });
        cat.semesters.sort((a, b) => a.order - b.order);
        cat.semesters.forEach((s, i) => { s.order = i + 1; });
    }, opts);
}

async function saveSubject(payload, opts = {}) {
    if (!payload || (!payload.title && !payload.id)) {
        return { validationError: 'Subject title and code are required.' };
    }
    return mutateCatalog((cat) => {
        const editId = String(payload.editId || '').trim();
        const rawId = String(editId || payload.id || slugifyId(payload.code || payload.title)).trim();
        const idx = cat.subjects.findIndex(s => s.id.toLowerCase() === rawId.toLowerCase() || (s.slug && s.slug.toLowerCase() === rawId.toLowerCase()));
        const existing = idx >= 0 ? cat.subjects[idx] : {};

        const merged = normalizeSubject({
            ...existing,
            ...payload,
            id: existing.id || rawId,
            slug: existing.slug || payload.slug || rawId,
            order: idx >= 0 ? existing.order : (cat.subjects.length + 1),
            chapters: Array.isArray(payload.chapters) ? payload.chapters : (existing.chapters || []),
            questionBanks: Array.isArray(payload.questionBanks) ? payload.questionBanks : (existing.questionBanks || [])
        }, cat.subjects.length);

        if (idx >= 0) {
            cat.subjects[idx] = merged;
        } else {
            cat.subjects.push(merged);
        }
        cat.subjects.sort((a, b) => a.order - b.order);
    }, opts);
}

async function deleteSubject({ id, branchCode = null }, opts = {}) {
    const targetId = String(id || '').trim();
    if (!targetId) return { validationError: 'Subject ID is required.' };
    return mutateCatalog((cat) => {
        const idx = cat.subjects.findIndex(s => s.id.toLowerCase() === targetId.toLowerCase());
        if (idx < 0) return;

        if (branchCode && branchCode !== 'ALL') {
            const subj = cat.subjects[idx];
            if (Array.isArray(subj.branches) && subj.branches.includes('ALL')) {
                subj.branches = cat.branches.map(b => b.code).filter(c => c !== branchCode);
            } else {
                subj.branches = (subj.branches || []).filter(c => c !== branchCode);
            }
            if (subj.branches.length > 0) return;
        }

        cat.subjects.splice(idx, 1);
        cat.subjects.forEach((s, i) => { s.order = i + 1; });
        supabaseAdmin.from('subjects').delete().eq('id', targetId).catch(() => {});
    }, opts);
}

async function reorderSubjects(orderedIds, opts = {}) {
    if (!Array.isArray(orderedIds) || orderedIds.length === 0) {
        return { validationError: 'orderedIds array is required.' };
    }
    return mutateCatalog((cat) => {
        const orderIndex = new Map(orderedIds.map((id, idx) => [String(id).toLowerCase(), idx + 1]));
        cat.subjects.forEach((s, i) => {
            s.order = orderIndex.get(s.id.toLowerCase()) || (1000 + i);
        });
        cat.subjects.sort((a, b) => a.order - b.order);
        cat.subjects.forEach((s, i) => { s.order = i + 1; });
    }, opts);
}

function getTargetChapterList(subj, resourceType) {
    if (resourceType === 'qb' || resourceType === 'question_bank') {
        if (!Array.isArray(subj.questionBanks)) subj.questionBanks = [];
        return subj.questionBanks;
    }
    if (!Array.isArray(subj.chapters)) subj.chapters = [];
    return subj.chapters;
}

async function saveChapter(payload, opts = {}) {
    const subjectId = String(payload.subjectId || '').trim();
    const resourceType = String(payload.resourceType || 'notes').trim().toLowerCase();
    const title = String(payload.title || '').trim();
    if (!subjectId || !title) {
        return { validationError: 'subjectId and chapter title are required.' };
    }
    return mutateCatalog((cat) => {
        const subj = cat.subjects.find(s => s.id.toLowerCase() === subjectId.toLowerCase() || (s.aliases || []).includes(subjectId.toLowerCase()));
        if (!subj) return { validationError: 'Subject not found.' };
        const list = getTargetChapterList(subj, resourceType);
        const chapterId = String(payload.id || `${subj.id}-${resourceType === 'qb' ? 'qb' : 'u'}-${Date.now()}`).trim();
        const idx = list.findIndex(c => c.id === chapterId);
        const existing = idx >= 0 ? list[idx] : {};

        const updated = normalizeChapterItem({
            ...existing,
            ...payload,
            id: existing.id || chapterId,
            title,
            name: String(payload.name || existing.name || title).trim(),
            unit: String(payload.unit || existing.unit || `Unit ${(idx >= 0 ? idx : list.length) + 1}`).trim(),
            order: idx >= 0 ? existing.order : (list.length + 1),
            comingSoon: payload.comingSoon !== undefined ? Boolean(payload.comingSoon) : Boolean(existing.comingSoon),
            files: existing.files || {}
        }, idx >= 0 ? idx : list.length);

        if (idx >= 0) list[idx] = updated;
        else list.push(updated);
        list.sort((a, b) => a.order - b.order);
    }, opts);
}

async function deleteChapter({ subjectId, resourceType = 'notes', chapterId }, opts = {}) {
    if (!subjectId || !chapterId) {
        return { validationError: 'subjectId and chapterId are required.' };
    }
    return mutateCatalog((cat) => {
        const subj = cat.subjects.find(s => s.id.toLowerCase() === String(subjectId).toLowerCase());
        if (!subj) return { validationError: 'Subject not found.' };
        const list = getTargetChapterList(subj, resourceType);
        const filtered = list.filter(c => c.id !== chapterId).map((c, i) => ({ ...c, order: i + 1 }));
        if (resourceType === 'qb' || resourceType === 'question_bank') {
            subj.questionBanks = filtered;
        } else {
            subj.chapters = filtered;
        }
    }, opts);
}

async function reorderChapters({ subjectId, resourceType = 'notes', orderedIds }, opts = {}) {
    if (!subjectId || !Array.isArray(orderedIds)) {
        return { validationError: 'subjectId and orderedIds are required.' };
    }
    return mutateCatalog((cat) => {
        const subj = cat.subjects.find(s => s.id.toLowerCase() === String(subjectId).toLowerCase());
        if (!subj) return { validationError: 'Subject not found.' };
        const list = getTargetChapterList(subj, resourceType);
        const orderIndex = new Map(orderedIds.map((id, idx) => [String(id), idx + 1]));
        list.forEach((c, i) => {
            c.order = orderIndex.get(c.id) || (1000 + i);
        });
        list.sort((a, b) => a.order - b.order);
        list.forEach((c, i) => { c.order = i + 1; });
    }, opts);
}

async function attachChapterFile({ subjectId, resourceType = 'notes', chapterId, view = 'notes', fileDoc, docKey }, opts = {}) {
    if (!subjectId || !chapterId || !fileDoc) {
        return { validationError: 'subjectId, chapterId, and fileDoc are required.' };
    }
    return mutateCatalog((cat) => {
        const subj = cat.subjects.find(s => s.id.toLowerCase() === String(subjectId).toLowerCase());
        if (!subj) return { validationError: 'Subject not found.' };
        const list = getTargetChapterList(subj, resourceType);
        const ch = list.find(c => c.id === chapterId);
        if (!ch) return { validationError: 'Chapter not found.' };

        const slot = (resourceType === 'qb' || resourceType === 'question_bank')
            ? (view === 'answers' ? 'qb_answers' : 'qb_questions')
            : 'notes';
        const normDoc = normalizeFileObj(fileDoc);
        if (!normDoc) return { validationError: 'Invalid file object.' };

        ch.files = ch.files || {};
        ch.files[slot] = normDoc;
        ch.comingSoon = false;

        if (docKey) {
            if (cat.docs && cat.docs[docKey]) delete cat.docs[docKey];
            cat.deleted_keys_global = (cat.deleted_keys_global || []).filter(k => k !== docKey);
        }
    }, opts);
}

async function removeChapterFile({ subjectId, resourceType = 'notes', chapterId, view = 'notes', docKey }, opts = {}) {
    if (!subjectId || !chapterId) {
        return { validationError: 'subjectId and chapterId are required.' };
    }
    return mutateCatalog((cat) => {
        const subj = cat.subjects.find(s => s.id.toLowerCase() === String(subjectId).toLowerCase());
        if (subj) {
            const list = getTargetChapterList(subj, resourceType);
            const ch = list.find(c => c.id === chapterId);
            if (ch && ch.files) {
                const slot = (resourceType === 'qb' || resourceType === 'question_bank')
                    ? (view === 'answers' ? 'qb_answers' : 'qb_questions')
                    : 'notes';
                delete ch.files[slot];
            }
        }
        if (docKey) {
            if (cat.docs) delete cat.docs[docKey];
            cat.deleted_keys_global = Array.from(new Set([...(cat.deleted_keys_global || []), docKey]));
        }
    }, opts);
}

async function upsertAssignmentInCatalog(assPayload, opts = {}) {
    if (!assPayload || !assPayload.id) return bumpMetaVersion(opts.updatedBy);
    return mutateCatalog((cat) => {
        cat.assignments = Array.isArray(cat.assignments) ? cat.assignments : [];
        const idx = cat.assignments.findIndex(a => a && a.id === assPayload.id);
        if (idx >= 0) {
            const existing = cat.assignments[idx];
            cat.assignments[idx] = {
                ...existing,
                ...assPayload,
                views: Math.max(Number(existing.views) || 0, Number(assPayload.views) || 0),
                downloads: Math.max(Number(existing.downloads) || 0, Number(assPayload.downloads) || 0)
            };
        } else {
            const nextOrder = Number.isFinite(Number(assPayload.order))
                ? Number(assPayload.order)
                : (cat.assignments.reduce((max, a) => Math.max(max, Number(a && a.order) || 0), 0) + 1);
            cat.assignments.push({ ...assPayload, order: nextOrder });
        }
    }, opts);
}

async function reorderAssignments({ subjectKey, orderedIds }, opts = {}) {
    if (!Array.isArray(orderedIds) || orderedIds.length === 0) {
        return { validationError: 'orderedIds array is required.' };
    }
    return mutateCatalog((cat) => {
        cat.assignments = Array.isArray(cat.assignments) ? cat.assignments : [];
        const idRank = new Map(orderedIds.map((id, i) => [String(id), i]));
        const rankedItems = [];
        const unrankedItems = [];
        cat.assignments.forEach((a) => {
            if (!a || !a.id) return;
            if (idRank.has(String(a.id))) rankedItems.push(a);
            else unrankedItems.push(a);
        });
        rankedItems.sort((a, b) => idRank.get(String(a.id)) - idRank.get(String(b.id)));
        const merged = [...rankedItems, ...unrankedItems].map((a, i) => ({
            ...a,
            order: i + 1
        }));
        cat.assignments = merged;
    }, opts);
}

async function deleteAssignmentFromCatalog(assId, opts = {}) {
    if (!assId) return bumpMetaVersion(opts.updatedBy);
    return mutateCatalog((cat) => {
        cat.assignments = (cat.assignments || []).filter(a => a && a.id !== assId);
    }, opts);
}

async function getAssignmentMetrics(subjectKeys = []) {
    const keySet = new Set(
        (Array.isArray(subjectKeys) ? subjectKeys : [])
            .map(k => String(k || '').trim().toLowerCase())
            .filter(Boolean)
    );

    const metrics = {};
    const catalog = cache.hydrated && cache.catalog ? cache.catalog : (await hydrateFromBackend(false)).catalog;
    const assignments = catalog && Array.isArray(catalog.assignments) ? catalog.assignments : [];
    assignments.forEach((a) => {
        if (!a || !a.id) return;
        const sk = String(a.subject_key || a.subjectKey || '').trim().toLowerCase();
        if (keySet.size > 0 && !keySet.has(sk)) return;
        const ov = metricOverlay.get(String(a.id));
        const views = Math.max(0, Number(a.views) || 0, ov ? ov.views : 0);
        const downloads = Math.max(0, Number(a.downloads) || 0, ov ? ov.downloads : 0);
        const qV = Math.max(0, Number(a.questionViews) || 0, ov ? (ov.questionViews || 0) : 0);
        const qD = Math.max(0, Number(a.questionDownloads) || 0, ov ? (ov.questionDownloads || 0) : 0);
        const sV = Math.max(0, Number(a.solutionViews) || 0, ov ? (ov.solutionViews || 0) : 0);
        const sD = Math.max(0, Number(a.solutionDownloads) || 0, ov ? (ov.solutionDownloads || 0) : 0);
        metrics[String(a.id)] = {
            views,
            downloads,
            questionViews: (qV || sV) ? qV : views,
            questionDownloads: (qD || sD) ? qD : downloads,
            solutionViews: sV,
            solutionDownloads: sD
        };
    });

    try {
        const { data } = await supabaseAdmin.from('assignments').select('id, subject_key, views, downloads');
        if (Array.isArray(data)) {
            data.forEach((row) => {
                if (!row || !row.id) return;
                const sk = String(row.subject_key || '').trim().toLowerCase();
                if (keySet.size > 0 && !keySet.has(sk)) return;
                const id = String(row.id);
                const existing = metrics[id] || { views: 0, downloads: 0, questionViews: 0, questionDownloads: 0, solutionViews: 0, solutionDownloads: 0 };
                const ov = metricOverlay.get(id);
                const nextV = Math.max(existing.views, Number(row.views) || 0, ov ? ov.views : 0);
                const nextD = Math.max(existing.downloads, Number(row.downloads) || 0, ov ? ov.downloads : 0);
                metrics[id] = {
                    views: nextV,
                    downloads: nextD,
                    questionViews: existing.questionViews || nextV,
                    questionDownloads: existing.questionDownloads || nextD,
                    solutionViews: existing.solutionViews || 0,
                    solutionDownloads: existing.solutionDownloads || 0
                };
            });
        }
    } catch {
        // Optional assignments table read
    }

    return metrics;
}

/**
 * DB-only atomic counter increment (zero full catalog.json Storage rewrites per view/download).
 */
async function incrementAssignmentMetric({ id, metric, slot = 'default' } = {}) {
    const assId = String(id || '').trim();
    const metricType = String(metric || '').trim().toLowerCase();
    const slotKey = (String(slot || '').trim().toLowerCase() === 'answer' || String(slot || '').trim().toLowerCase() === 'solution')
        ? 'solution'
        : 'question';
    if (!assId || !/^[a-zA-Z0-9._-]{1,120}$/.test(assId)) {
        return { validationError: 'Valid assignment ID is required.' };
    }
    if (metricType !== 'view' && metricType !== 'download') {
        return { validationError: 'Metric must be "view" or "download".' };
    }

    const column = metricType === 'download' ? 'downloads' : 'views';

    return runWithMetricLock(assId, async () => {
        let dbRow = null;
        try {
            const { data } = await supabaseAdmin
                .from('assignments')
                .select('id, views, downloads')
                .eq('id', assId)
                .maybeSingle();
            if (data && data.id) dbRow = data;
        } catch {
            // Optional DB read fallback
        }

        if (!cache.hydrated && !dbRow) {
            await hydrateFromBackend(false);
        }

        const catAssignments = cache.catalog && Array.isArray(cache.catalog.assignments) ? cache.catalog.assignments : [];
        const catIdx = catAssignments.findIndex(a => a && String(a.id) === assId);
        const catItem = catIdx >= 0 ? catAssignments[catIdx] : null;

        if (!dbRow && !catItem) {
            return { notFound: true };
        }

        const prevOverlay = metricOverlay.get(assId);
        const curViews = Math.max(
            0,
            dbRow ? (Number(dbRow.views) || 0) : 0,
            catItem ? (Number(catItem.views) || 0) : 0,
            prevOverlay ? prevOverlay.views : 0
        );
        const curDownloads = Math.max(
            0,
            dbRow ? (Number(dbRow.downloads) || 0) : 0,
            catItem ? (Number(catItem.downloads) || 0) : 0,
            prevOverlay ? prevOverlay.downloads : 0
        );

        const nextViews = column === 'views' ? curViews + 1 : curViews;
        const nextDownloads = column === 'downloads' ? curDownloads + 1 : curDownloads;
        const baseQv = Math.max(0, catItem && Number.isFinite(Number(catItem.questionViews)) ? Number(catItem.questionViews) : curViews, prevOverlay ? (prevOverlay.questionViews || 0) : 0);
        const baseQd = Math.max(0, catItem && Number.isFinite(Number(catItem.questionDownloads)) ? Number(catItem.questionDownloads) : curDownloads, prevOverlay ? (prevOverlay.questionDownloads || 0) : 0);
        const baseSv = Math.max(0, catItem && Number.isFinite(Number(catItem.solutionViews)) ? Number(catItem.solutionViews) : 0, prevOverlay ? (prevOverlay.solutionViews || 0) : 0);
        const baseSd = Math.max(0, catItem && Number.isFinite(Number(catItem.solutionDownloads)) ? Number(catItem.solutionDownloads) : 0, prevOverlay ? (prevOverlay.solutionDownloads || 0) : 0);

        const nextQuestionViews = (column === 'views' && slotKey === 'question') ? baseQv + 1 : baseQv;
        const nextQuestionDownloads = (column === 'downloads' && slotKey === 'question') ? baseQd + 1 : baseQd;
        const nextSolutionViews = (column === 'views' && slotKey === 'solution') ? baseSv + 1 : baseSv;
        const nextSolutionDownloads = (column === 'downloads' && slotKey === 'solution') ? baseSd + 1 : baseSd;

        if (dbRow) {
            const { error: updateErr } = await supabaseAdmin
                .from('assignments')
                .update({ [column]: column === 'views' ? nextViews : nextDownloads })
                .eq('id', assId);
            if (updateErr) {
                return { error: updateErr };
            }
        } else if (catItem) {
            // Assignment has no DB row yet: try creating a DB row first, else persist metric to Storage catalog so it survives restarts
            let seededDbRow = false;
            const row = {
                id: assId,
                subject_key: String(catItem.subject_key || catItem.subjectKey || ''),
                chapter_id: String(catItem.chapter_id || catItem.chapterId || ''),
                unit: catItem.unit || null,
                chapter_title: catItem.chapter_title || catItem.chapterTitle || null,
                num: Number.isFinite(Number(catItem.num)) ? Number(catItem.num) : null,
                title: String(catItem.title || assId),
                question_file: String(catItem.question_file || catItem.questionFile || ''),
                answer_file: String(catItem.answer_file || catItem.answerFile || ''),
                question_data_url: String(catItem.question_data_url || catItem.questionDataUrl || ''),
                answer_data_url: String(catItem.answer_data_url || catItem.answerDataUrl || ''),
                views: nextViews,
                downloads: nextDownloads,
                is_custom: catItem.is_custom !== undefined ? Boolean(catItem.is_custom) : (catItem.isCustom !== undefined ? Boolean(catItem.isCustom) : true),
                comments: normalizeCommentList(catItem.comments)
            };
            if (row.subject_key && row.chapter_id && row.question_file && row.question_data_url) {
                try {
                    const upsertRes = await supabaseAdmin.from('assignments').upsert(row);
                    if (!upsertRes || !upsertRes.error) {
                        seededDbRow = true;
                    }
                } catch {
                    seededDbRow = false;
                }
            }

            if (!seededDbRow) {
                const storageResult = await enqueueWrite(async () => {
                    const fresh = await hydrateFromBackend(false);
                    const cat = fresh.catalog ? JSON.parse(JSON.stringify(fresh.catalog)) : null;
                    if (!cat || !Array.isArray(cat.assignments)) return { error: { message: 'Catalog unavailable' } };
                    const idx = cat.assignments.findIndex(a => a && String(a.id) === assId);
                    if (idx < 0) return { notFound: true };
                    cat.assignments[idx] = {
                        ...cat.assignments[idx],
                        views: nextViews,
                        downloads: nextDownloads,
                        questionViews: nextQuestionViews,
                        questionDownloads: nextQuestionDownloads,
                        solutionViews: nextSolutionViews,
                        solutionDownloads: nextSolutionDownloads
                    };
                    const nextCatalog = normalizeCatalogV2(cat);
                    const upRes = await uploadJsonToStorage(CATALOG_PATH, nextCatalog);
                    if (upRes && upRes.error) return { error: upRes.error };
                    cache = {
                        ...cache,
                        catalog: nextCatalog,
                        hydrated: true
                    };
                    return { ok: true };
                });
                if (storageResult && storageResult.error) {
                    return { error: storageResult.error };
                }
            }
        }

        metricOverlay.set(assId, {
            views: nextViews,
            downloads: nextDownloads,
            questionViews: nextQuestionViews,
            questionDownloads: nextQuestionDownloads,
            solutionViews: nextSolutionViews,
            solutionDownloads: nextSolutionDownloads
        });
        if (catItem && cache.catalog && Array.isArray(cache.catalog.assignments)) {
            cache.catalog.assignments[catIdx] = {
                ...catItem,
                views: nextViews,
                downloads: nextDownloads,
                questionViews: nextQuestionViews,
                questionDownloads: nextQuestionDownloads,
                solutionViews: nextSolutionViews,
                solutionDownloads: nextSolutionDownloads
            };
        }

        return {
            id: assId,
            views: nextViews,
            downloads: nextDownloads,
            questionViews: nextQuestionViews,
            questionDownloads: nextQuestionDownloads,
            solutionViews: nextSolutionViews,
            solutionDownloads: nextSolutionDownloads
        };
    });
}

function normalizeCommentSlot(rawSlot) {
    const s = String(rawSlot || '').trim().toLowerCase();
    return (s === 'solution' || s === 'answer' || s === 'sol') ? 'solution' : 'question';
}

function normalizeCommentList(rawList) {
    if (!Array.isArray(rawList)) return [];
    const seenIds = new Set();
    const out = [];
    rawList.forEach((raw, idx) => {
        if (!raw || typeof raw !== 'object') return;
        const text = String(raw.text || '').trim();
        if (!text) return;
        const id = String(raw.id || `cmt_legacy_${idx}_${String(raw.createdAt || raw.date || '').slice(0, 20)}`).trim();
        if (seenIds.has(id)) return;
        seenIds.add(id);
        const status = raw.status === 'pending' ? 'pending' : 'approved';
        out.push({
            id,
            slot: normalizeCommentSlot(raw.slot),
            name: String(raw.name || 'Anonymous Student').trim().slice(0, 60) || 'Anonymous Student',
            text: text.slice(0, 500),
            date: String(raw.date || 'Just now'),
            createdAt: raw.createdAt || null,
            status
        });
    });
    return out;
}

function mergeCommentArrays(listA, listB) {
    const combined = new Map();
    [...normalizeCommentList(listA), ...normalizeCommentList(listB)].forEach((c) => {
        const sig = c.id || `${c.slot}|${c.name}|${c.text}|${c.createdAt || c.date}`;
        const prev = combined.get(sig);
        if (!prev) {
            combined.set(sig, c);
        } else {
            combined.set(sig, {
                ...prev,
                ...c,
                slot: normalizeCommentSlot(c.slot || prev.slot),
                status: (prev.status === 'approved' || c.status === 'approved') ? 'approved' : 'pending'
            });
        }
    });
    return Array.from(combined.values());
}

function groupCommentsBySlot(list) {
    const grouped = { question: [], solution: [] };
    normalizeCommentList(list).forEach((c) => {
        if (c.slot === 'solution') grouped.solution.push(c);
        else grouped.question.push(c);
    });
    return grouped;
}

async function getSettings() {
    const state = await hydrateFromBackend(false);
    const normalized = normalizeCatalogSettings(state.catalog && state.catalog.settings);
    return {
        catalog_version: state.version || 0,
        updated_at: state.updatedAt || new Date().toISOString(),
        updated_by: state.updatedBy || 'system',
        settings: normalized
    };
}

async function saveSettings(rawPayload, opts = {}) {
    const incoming = (rawPayload && typeof rawPayload === 'object')
        ? ((rawPayload.comments && typeof rawPayload.comments === 'object') ? rawPayload.comments : rawPayload)
        : null;
    if (!incoming) {
        return { validationError: 'Valid settings object is required.' };
    }
    if (incoming.slowModeSeconds !== undefined) {
        const s = Number(incoming.slowModeSeconds);
        if (!Number.isFinite(s) || s < 0 || s > 86400) {
            return { validationError: 'slowModeSeconds must be between 0 and 86400.' };
        }
    }
    if (incoming.maxPerUserPerAssignmentPerDay !== undefined) {
        const m = Number(incoming.maxPerUserPerAssignmentPerDay);
        if (!Number.isFinite(m) || m < 0 || m > 500) {
            return { validationError: 'maxPerUserPerAssignmentPerDay must be between 0 and 500.' };
        }
    }

    const res = await mutateCatalog((cat) => {
        const currentComments = normalizeCommentsSettings(cat.settings && cat.settings.comments);
        cat.settings = normalizeCatalogSettings({
            comments: {
                ...currentComments,
                ...incoming
            }
        });
    }, { ...opts, preserveSettings: false });

    if (res && (res.validationError || res.conflict || res.error)) {
        return res;
    }

    return {
        ...res,
        settings: res.catalog ? res.catalog.settings : normalizeCatalogSettings({ comments: incoming })
    };
}

function filterVisibleComments(list, commentsSettings, includePending) {
    const all = normalizeCommentList(list);
    if (includePending) return all;
    if (commentsSettings && commentsSettings.enabled === false && commentsSettings.hideExistingWhenOff) {
        return [];
    }
    return all.filter(c => c.status !== 'pending');
}

async function getAssignmentComments({ id, subjectKeys = [], slot = '', includePending = false } = {}) {
    const state = await hydrateFromBackend(false);
    const catalog = state && state.catalog ? state.catalog : null;
    const settings = normalizeCatalogSettings(catalog && catalog.settings);
    const targetId = String(id || '').trim();
    const rawSlot = String(slot || '').trim().toLowerCase();
    const hasSlotFilter = rawSlot === 'question' || rawSlot === 'solution' || rawSlot === 'answer' || rawSlot === 'sol';
    const targetSlot = hasSlotFilter ? normalizeCommentSlot(rawSlot) : '';
    const keySet = new Set(
        (Array.isArray(subjectKeys) ? subjectKeys : [])
            .map(k => String(k || '').trim().toLowerCase())
            .filter(Boolean)
    );

    const rawById = new Map();
    const assignments = catalog && Array.isArray(catalog.assignments) ? catalog.assignments : [];
    assignments.forEach((a) => {
        if (!a || !a.id) return;
        const aid = String(a.id);
        if (targetId && aid !== targetId) return;
        const sk = String(a.subject_key || a.subjectKey || '').trim().toLowerCase();
        if (!targetId && keySet.size > 0 && !keySet.has(sk)) return;
        rawById.set(aid, normalizeCommentList(a.comments));
    });

    try {
        const { data } = await supabaseAdmin.from('assignments').select('id, subject_key, comments');
        if (Array.isArray(data)) {
            data.forEach((row) => {
                if (!row || !row.id) return;
                const aid = String(row.id);
                if (targetId && aid !== targetId) return;
                const sk = String(row.subject_key || '').trim().toLowerCase();
                if (!targetId && keySet.size > 0 && !keySet.has(sk)) return;
                rawById.set(aid, mergeCommentArrays(rawById.get(aid) || [], row.comments));
            });
        }
    } catch {
        // Optional assignments table read
    }

    const commentsByAssignment = {};
    const commentsBySlot = {};
    rawById.forEach((list, aid) => {
        const visibleAll = filterVisibleComments(list, settings.comments, includePending);
        const grouped = groupCommentsBySlot(visibleAll);
        commentsBySlot[aid] = grouped;
        commentsByAssignment[aid] = targetSlot ? grouped[targetSlot] : visibleAll;
    });

    return {
        commentsByAssignment,
        commentsBySlot,
        settings: settings.comments
    };
}

async function persistAssignmentComments(assId, updatedComments, { hasDbRow = false, updatedBy = 'system' } = {}) {
    const cleanList = normalizeCommentList(updatedComments);
    if (hasDbRow) {
        const dbRes = await supabaseAdmin
            .from('assignments')
            .update({ comments: cleanList })
            .eq('id', assId);
        if (dbRes && dbRes.error) {
            return { error: dbRes.error };
        }
    }

    const current = await hydrateFromBackend(false);
    const nextVersion = (current.version || 0) + 1;
    const updatedAt = new Date().toISOString();
    const actor = String(updatedBy || 'system');

    if (current.catalog) {
        const cat = JSON.parse(JSON.stringify(current.catalog));
        if (Array.isArray(cat.assignments)) {
            const idx = cat.assignments.findIndex(a => a && String(a.id) === assId);
            if (idx >= 0) {
                cat.assignments[idx] = {
                    ...cat.assignments[idx],
                    comments: cleanList
                };
            }
            await mergeMonotonicAssignmentMetrics(cat.assignments);
        }
        cat.catalog_version = nextVersion;
        cat.updated_at = updatedAt;
        cat.updated_by = actor;

        const nextCatalog = normalizeCatalogV2(cat);
        const catUploadRes = await uploadJsonToStorage(CATALOG_PATH, nextCatalog);
        if (catUploadRes && catUploadRes.error) {
            return { error: catUploadRes.error };
        }
        const metaUploadRes = await uploadJsonToStorage(META_PATH, {
            catalog_version: nextVersion,
            updated_at: updatedAt,
            updated_by: actor
        });
        if (metaUploadRes && metaUploadRes.error) {
            return { error: metaUploadRes.error };
        }

        try {
            await supabaseAdmin.from('catalog_meta').upsert({
                id: 'global',
                catalog_version: nextVersion,
                catalog_json: nextCatalog,
                updated_at: updatedAt,
                updated_by: actor
            });
        } catch {
            // Optional catalog_meta table mirror
        }

        cache = {
            version: nextVersion,
            updatedAt,
            updatedBy: actor,
            catalog: nextCatalog,
            hydrated: true
        };
    }

    return {
        comments: cleanList,
        catalog_version: nextVersion,
        updated_at: updatedAt,
        updated_by: actor
    };
}

function buildCommentRateKeys({ ip, sessionId, sessionKey } = {}) {
    const keys = [];
    const normIp = String(ip || '').trim();
    const normSess = String(sessionId || '').trim();
    if (normIp) keys.push(`ip:${normIp}`);
    if (normSess) keys.push(`sess:${normSess}`);
    if (keys.length === 0) {
        keys.push(String(sessionKey || 'anon').trim() || 'anon');
    }
    return keys;
}

async function addAssignmentComment({ id, name, text, slot = 'question', ip = '', sessionId = '', sessionKey = 'anon', includePending = false, isAdmin = false } = {}) {
    const assId = String(id || '').trim();
    if (!assId || !/^[a-zA-Z0-9._-]{1,120}$/.test(assId)) {
        return { validationError: 'Valid assignment ID is required.' };
    }
    const rawSlot = slot === undefined || slot === null ? '' : String(slot).trim().toLowerCase();
    if (rawSlot && !['question', 'solution', 'answer', 'sol'].includes(rawSlot)) {
        return { validationError: 'Comment slot must be "question" or "solution".' };
    }
    const commentSlot = normalizeCommentSlot(rawSlot);
    const cleanText = String(text || '').replace(/\u0000/g, '').trim();
    if (!cleanText || cleanText.length > 500) {
        return { validationError: 'Comment text must be between 1 and 500 characters.' };
    }
    const rawName = String(name || '').replace(/\u0000/g, '').trim();
    if (rawName.length > 60) {
        return { validationError: 'Author name must be 60 characters or fewer.' };
    }
    const cleanName = rawName || 'Anonymous Student';

    return enqueueWrite(async () => {
        const current = await hydrateFromBackend(false);
        const settings = normalizeCatalogSettings(current.catalog && current.catalog.settings);
        const cfg = settings.comments;

        if (!cfg.enabled && !isAdmin) {
            return {
                disabled: true,
                statusCode: 403,
                message: 'Comments are currently turned off by the admin.'
            };
        }

        let dbRow = null;
        try {
            const { data } = await supabaseAdmin
                .from('assignments')
                .select('id, comments')
                .eq('id', assId)
                .maybeSingle();
            if (data && data.id) dbRow = data;
        } catch {
            // Optional DB lookup fallback
        }

        const catAssignments = current.catalog && Array.isArray(current.catalog.assignments)
            ? current.catalog.assignments
            : [];
        const catItem = catAssignments.find(a => a && String(a.id) === assId);
        if (!dbRow && !catItem) {
            return { notFound: true };
        }

        const rateKeys = buildCommentRateKeys({ ip, sessionId, sessionKey });
        const now = Date.now();

        // Identical duplicate burst guard (5s) per slot across IP and sessionId (skipped for admins)
        const normalizedText = cleanText.toLowerCase();
        if (!isAdmin) {
            for (const rk of rateKeys) {
                const burstExp = commentBurstDedupeMap.get(`${rk}:${assId}:${commentSlot}:${normalizedText}`) || 0;
                if (burstExp > now) {
                    const existingList = mergeCommentArrays(catItem ? catItem.comments : [], dbRow ? dbRow.comments : []);
                    const visibleExisting = filterVisibleComments(existingList, cfg, includePending);
                    return {
                        deduped: true,
                        slot: commentSlot,
                        comments: visibleExisting,
                        commentsBySlot: groupCommentsBySlot(visibleExisting),
                        settings: cfg,
                        catalog_version: current.version || 0,
                        updated_at: current.updatedAt || null
                    };
                }
            }

            // Slow mode check across BOTH IP and sessionId
            if (cfg.slowModeSeconds > 0) {
                const windowMs = cfg.slowModeSeconds * 1000;
                let maxRemainingSec = 0;
                for (const rk of rateKeys) {
                    const lastPosted = commentSlowModeMap.get(rk) || 0;
                    const elapsedMs = now - lastPosted;
                    if (lastPosted > 0 && elapsedMs < windowMs) {
                        const rem = Math.max(1, Math.ceil((windowMs - elapsedMs) / 1000));
                        if (rem > maxRemainingSec) maxRemainingSec = rem;
                    }
                }
                if (maxRemainingSec > 0) {
                    return {
                        rateLimited: true,
                        code: 'SLOW_MODE',
                        statusCode: 429,
                        retryAfterSeconds: maxRemainingSec,
                        message: `Slow mode is active. Please wait ${maxRemainingSec}s before posting another comment.`
                    };
                }
            }

            // Daily limit per assignment per day across BOTH IP and sessionId
            const dayKey = new Date(now).toISOString().slice(0, 10);
            if (cfg.maxPerUserPerAssignmentPerDay > 0) {
                for (const rk of rateKeys) {
                    const curDaily = commentDailyCountMap.get(`${dayKey}:${rk}:${assId}`) || 0;
                    if (curDaily >= cfg.maxPerUserPerAssignmentPerDay) {
                        return {
                            rateLimited: true,
                            code: 'DAILY_LIMIT',
                            statusCode: 429,
                            message: `Daily limit reached (${cfg.maxPerUserPerAssignmentPerDay} comments per assignment per day).`
                        };
                    }
                }
            }
        }

        const dayKey = new Date(now).toISOString().slice(0, 10);
        const nowDate = new Date(now);
        const formattedDate = nowDate.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
        const newComment = {
            id: `cmt_${now.toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
            slot: commentSlot,
            name: cleanName,
            text: cleanText,
            date: formattedDate,
            createdAt: nowDate.toISOString(),
            status: (cfg.holdForReview && !isAdmin) ? 'pending' : 'approved'
        };

        const existingList = mergeCommentArrays(catItem ? catItem.comments : [], dbRow ? dbRow.comments : []);
        const nextList = [...existingList, newComment];

        const persistRes = await persistAssignmentComments(assId, nextList, {
            hasDbRow: Boolean(dbRow),
            updatedBy: cleanName
        });
        if (persistRes && persistRes.error) {
            return { error: persistRes.error };
        }

        if (!isAdmin) {
            rateKeys.forEach((rk) => {
                commentBurstDedupeMap.set(`${rk}:${assId}:${commentSlot}:${normalizedText}`, now + 5000);
                commentSlowModeMap.set(rk, now);
                const dk = `${dayKey}:${rk}:${assId}`;
                commentDailyCountMap.set(dk, (commentDailyCountMap.get(dk) || 0) + 1);
            });
        }

        const visibleAfterPost = filterVisibleComments(persistRes.comments, cfg, includePending || isAdmin);
        return {
            id: assId,
            slot: commentSlot,
            comment: newComment,
            pending: newComment.status === 'pending',
            comments: visibleAfterPost,
            commentsBySlot: groupCommentsBySlot(visibleAfterPost),
            settings: cfg,
            catalog_version: persistRes.catalog_version,
            updated_at: persistRes.updated_at
        };
    });
}

async function moderateAssignmentComment({ id, commentId, action, updatedBy = 'admin' } = {}) {
    const assId = String(id || '').trim();
    const targetCmtId = String(commentId || '').trim();
    const op = String(action || '').trim().toLowerCase();
    if (!assId || !targetCmtId || (op !== 'approve' && op !== 'delete')) {
        return { validationError: 'Valid assignment ID, commentId, and action ("approve" | "delete") are required.' };
    }

    return enqueueWrite(async () => {
        const current = await hydrateFromBackend(false);
        let dbRow = null;
        try {
            const { data } = await supabaseAdmin
                .from('assignments')
                .select('id, comments')
                .eq('id', assId)
                .maybeSingle();
            if (data && data.id) dbRow = data;
        } catch {
            // Optional DB read
        }

        const catAssignments = current.catalog && Array.isArray(current.catalog.assignments)
            ? current.catalog.assignments
            : [];
        const catItem = catAssignments.find(a => a && String(a.id) === assId);
        if (!dbRow && !catItem) {
            return { notFound: true };
        }

        const existingList = mergeCommentArrays(catItem ? catItem.comments : [], dbRow ? dbRow.comments : []);
        let found = false;
        let nextList;
        if (op === 'delete') {
            nextList = existingList.filter((c) => {
                if (c.id === targetCmtId) {
                    found = true;
                    return false;
                }
                return true;
            });
        } else {
            nextList = existingList.map((c) => {
                if (c.id === targetCmtId) {
                    found = true;
                    return { ...c, status: 'approved' };
                }
                return c;
            });
        }

        if (!found) {
            return { notFound: true };
        }

        const persistRes = await persistAssignmentComments(assId, nextList, {
            hasDbRow: Boolean(dbRow),
            updatedBy
        });
        if (persistRes && persistRes.error) {
            return { error: persistRes.error };
        }

        return {
            id: assId,
            commentId: targetCmtId,
            action: op,
            comments: persistRes.comments,
            commentsBySlot: groupCommentsBySlot(persistRes.comments),
            catalog_version: persistRes.catalog_version,
            updated_at: persistRes.updated_at
        };
    });
}

async function bumpMetaVersion(updatedBy = 'admin') {
    return enqueueWrite(async () => {
        const current = await hydrateFromBackend(false);
        const nextVersion = (current.version || 0) + 1;
        const updatedAt = new Date().toISOString();
        const actor = String(updatedBy || 'admin');

        const nextCatalog = current.catalog
            ? normalizeCatalogV2({ ...current.catalog, catalog_version: nextVersion, updated_at: updatedAt, updated_by: actor })
            : null;

        await Promise.all([
            uploadJsonToStorage(META_PATH, { catalog_version: nextVersion, updated_at: updatedAt, updated_by: actor }),
            nextCatalog ? uploadJsonToStorage(CATALOG_PATH, nextCatalog) : Promise.resolve(),
            nextCatalog ? syncPostgresTables(nextCatalog) : Promise.resolve()
        ]);

        cache = {
            version: nextVersion,
            updatedAt,
            updatedBy: actor,
            catalog: nextCatalog,
            hydrated: true
        };

        return {
            catalog_version: nextVersion,
            updated_at: updatedAt,
            updated_by: actor
        };
    });
}

function resetForTests() {
    cache = {
        version: 0,
        updatedAt: null,
        updatedBy: null,
        catalog: null,
        hydrated: false
    };
    writeQueue = Promise.resolve();
    metricLocks.clear();
    metricOverlay.clear();
    commentSlowModeMap.clear();
    commentDailyCountMap.clear();
    commentBurstDedupeMap.clear();
}

module.exports = {
    getVersionMeta,
    getCatalog,
    getSettings,
    saveSettings,
    saveCatalogState,
    saveBranch,
    deleteBranch,
    reorderBranches,
    saveSemester,
    deleteSemester,
    reorderSemesters,
    saveSubject,
    deleteSubject,
    reorderSubjects,
    saveChapter,
    deleteChapter,
    reorderChapters,
    attachChapterFile,
    removeChapterFile,
    upsertAssignmentInCatalog,
    reorderAssignments,
    deleteAssignmentFromCatalog,
    getAssignmentMetrics,
    incrementAssignmentMetric,
    getAssignmentComments,
    addAssignmentComment,
    moderateAssignmentComment,
    bumpMetaVersion,
    resetForTests
};
