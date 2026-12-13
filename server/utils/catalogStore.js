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
    migrateLegacyAppDataToCatalogV2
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
        const { data } = await supabaseAdmin.from('assignments').select('id, views, downloads');
        if (Array.isArray(data)) {
            data.forEach((row) => {
                if (!row || !row.id) return;
                metricMap.set(String(row.id), {
                    views: Math.max(0, Number(row.views) || 0),
                    downloads: Math.max(0, Number(row.downloads) || 0)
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
            .select('id, views, downloads')
            .eq('id', assId)
            .maybeSingle();
        if (res && res.data && res.data.id) {
            return {
                views: Math.max(0, Number(res.data.views) || 0),
                downloads: Math.max(0, Number(res.data.downloads) || 0)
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
    const catMetricsMap = new Map();
    (Array.isArray(extraCatalogAssignments) ? extraCatalogAssignments : []).forEach((item) => {
        if (!item || !item.id) return;
        catMetricsMap.set(String(item.id), {
            views: Math.max(0, Number(item.views) || 0),
            downloads: Math.max(0, Number(item.downloads) || 0)
        });
    });

    for (const a of assignmentsList) {
        if (!a || !a.id) continue;
        const id = String(a.id);
        const dbMetric = await getExistingDbAssignmentMetric(id, dbMetricsMap);
        const catMetric = catMetricsMap.get(id);
        a.views = Math.max(0, Number(a.views) || 0, dbMetric ? dbMetric.views : 0, catMetric ? catMetric.views : 0);
        a.downloads = Math.max(0, Number(a.downloads) || 0, dbMetric ? dbMetric.downloads : 0, catMetric ? catMetric.downloads : 0);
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
                const nextViews = Math.max(0, Number(a.views) || 0, existingRowMetric ? existingRowMetric.views : 0);
                const nextDownloads = Math.max(0, Number(a.downloads) || 0, existingRowMetric ? existingRowMetric.downloads : 0);
                a.views = nextViews;
                a.downloads = nextDownloads;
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
                    comments: Array.isArray(a.comments) ? a.comments : []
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

async function persistCatalog(nextCatalog, expectedVersion, forceOverwrite, updatedBy) {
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

    const normalized = normalizeCatalogV2({
        ...nextCatalog,
        schema_version: 2,
        catalog_version: nextVersion,
        updated_at: updatedAt,
        updated_by: actor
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

async function mutateCatalog(mutatorFn, { expectedVersion, forceOverwrite = false, updatedBy = 'admin' } = {}) {
    return enqueueWrite(async () => {
        const current = await hydrateFromBackend(false);
        const cloned = JSON.parse(JSON.stringify(current.catalog || normalizeCatalogV2({})));
        const errorOrResult = await mutatorFn(cloned);
        if (errorOrResult && errorOrResult.validationError) {
            return { validationError: errorOrResult.validationError };
        }
        return persistCatalog(cloned, expectedVersion, forceOverwrite, updatedBy);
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
    const current = await hydrateFromBackend(false);
    const catalog = current && current.catalog ? current.catalog : null;
    const keySet = new Set(
        (Array.isArray(subjectKeys) ? subjectKeys : [])
            .map(k => String(k || '').trim().toLowerCase())
            .filter(Boolean)
    );

    const metrics = {};
    const assignments = catalog && Array.isArray(catalog.assignments) ? catalog.assignments : [];
    assignments.forEach((a) => {
        if (!a || !a.id) return;
        const sk = String(a.subject_key || a.subjectKey || '').trim().toLowerCase();
        if (keySet.size > 0 && !keySet.has(sk)) return;
        metrics[String(a.id)] = {
            views: Math.max(0, Number(a.views) || 0),
            downloads: Math.max(0, Number(a.downloads) || 0)
        };
    });

    try {
        let query = supabaseAdmin.from('assignments').select('id, subject_key, views, downloads');
        const { data } = await query;
        if (Array.isArray(data)) {
            data.forEach((row) => {
                if (!row || !row.id) return;
                const sk = String(row.subject_key || '').trim().toLowerCase();
                if (keySet.size > 0 && !keySet.has(sk)) return;
                const existing = metrics[String(row.id)] || { views: 0, downloads: 0 };
                metrics[String(row.id)] = {
                    views: Math.max(existing.views, Number(row.views) || 0),
                    downloads: Math.max(existing.downloads, Number(row.downloads) || 0)
                };
            });
        }
    } catch {
        // Optional assignments table read
    }

    return metrics;
}

async function incrementAssignmentMetric({ id, metric } = {}) {
    const assId = String(id || '').trim();
    const metricType = String(metric || '').trim().toLowerCase();
    if (!assId || !/^[a-zA-Z0-9._-]{1,120}$/.test(assId)) {
        return { validationError: 'Valid assignment ID is required.' };
    }
    if (metricType !== 'view' && metricType !== 'download') {
        return { validationError: 'Metric must be "view" or "download".' };
    }

    const column = metricType === 'download' ? 'downloads' : 'views';

    return enqueueWrite(async () => {
        const current = await hydrateFromBackend(false);
        const cat = current.catalog ? JSON.parse(JSON.stringify(current.catalog)) : null;

        let foundInCatalog = false;
        let nextViews = 0;
        let nextDownloads = 0;

        if (cat && Array.isArray(cat.assignments)) {
            const idx = cat.assignments.findIndex(a => a && String(a.id) === assId);
            if (idx >= 0) {
                foundInCatalog = true;
                const item = cat.assignments[idx];
                const curViews = Math.max(0, Number(item.views) || 0);
                const curDownloads = Math.max(0, Number(item.downloads) || 0);
                nextViews = column === 'views' ? curViews + 1 : curViews;
                nextDownloads = column === 'downloads' ? curDownloads + 1 : curDownloads;
                cat.assignments[idx] = {
                    ...item,
                    views: nextViews,
                    downloads: nextDownloads
                };
            }
        }

        let dbRow = null;
        try {
            const { data } = await supabaseAdmin
                .from('assignments')
                .select('id, views, downloads')
                .eq('id', assId)
                .maybeSingle();
            if (data && data.id) dbRow = data;
        } catch {
            // Ignore optional DB failure when storage catalog holds assignment
        }

        if (!foundInCatalog && !dbRow) {
            return { notFound: true };
        }

        if (dbRow) {
            const dbViews = Math.max(0, Number(dbRow.views) || 0);
            const dbDownloads = Math.max(0, Number(dbRow.downloads) || 0);
            nextViews = column === 'views' ? Math.max(nextViews, dbViews + 1) : Math.max(nextViews, dbViews);
            nextDownloads = column === 'downloads' ? Math.max(nextDownloads, dbDownloads + 1) : Math.max(nextDownloads, dbDownloads);
            if (foundInCatalog && cat && Array.isArray(cat.assignments)) {
                const idx = cat.assignments.findIndex(a => a && String(a.id) === assId);
                if (idx >= 0) {
                    cat.assignments[idx] = {
                        ...cat.assignments[idx],
                        views: nextViews,
                        downloads: nextDownloads
                    };
                }
            }
            try {
                await supabaseAdmin
                    .from('assignments')
                    .update({ views: nextViews, downloads: nextDownloads })
                    .eq('id', assId);
            } catch {
                // Keep non-fatal if table update unavailable
            }
        }

        if (foundInCatalog && cat) {
            const nextCatalog = normalizeCatalogV2(cat);
            await uploadJsonToStorage(CATALOG_PATH, nextCatalog);
            cache = {
                ...cache,
                catalog: nextCatalog,
                hydrated: true
            };
        }

        return {
            id: assId,
            views: nextViews,
            downloads: nextDownloads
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
}

module.exports = {
    getVersionMeta,
    getCatalog,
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
    bumpMetaVersion,
    resetForTests
};
