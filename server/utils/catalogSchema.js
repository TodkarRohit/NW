'use strict';

const DEFAULT_ALIAS_HINTS = {
    dsa: ['dsa', 'ds', 'data structure', 'data structures', 'data structure and algorithm', 'data structures and algorithms'],
    'ce25pcc-202': ['dsa', 'ds', 'data structure', 'data structures', 'ce25pcc-202'],
    oop: ['oop', 'oops', 'object oriented', 'object oriented programming'],
    os: ['os', 'operating system', 'operating systems', 'operating system and administration'],
    coa: ['coa', 'hardware', 'computer organization', 'computer architecture', 'computer hardware'],
    hardware: ['coa', 'hardware', 'computer organization', 'computer architecture', 'computer hardware'],
    maths: ['maths', 'math', 'mathematics', 'engineering mathematics'],
    'oe-1': ['oe-1', 'maths', 'math', 'computational mathematics', 'mathematics']
};

const DEFAULT_COMMENTS_SETTINGS = Object.freeze({
    enabled: true,
    slowModeSeconds: 0,
    maxPerUserPerAssignmentPerDay: 5,
    holdForReview: false,
    hideExistingWhenOff: false
});

function normalizeCommentsSettings(raw) {
    const src = (raw && typeof raw === 'object') ? raw : {};
    const parsedSlow = Number(src.slowModeSeconds);
    const slowModeSeconds = Number.isFinite(parsedSlow) && parsedSlow >= 0
        ? Math.min(86400, Math.floor(parsedSlow))
        : DEFAULT_COMMENTS_SETTINGS.slowModeSeconds;
    const parsedMax = Number(src.maxPerUserPerAssignmentPerDay);
    const maxPerUserPerAssignmentPerDay = Number.isFinite(parsedMax) && parsedMax >= 0
        ? Math.min(500, Math.floor(parsedMax))
        : DEFAULT_COMMENTS_SETTINGS.maxPerUserPerAssignmentPerDay;

    return {
        enabled: src.enabled !== false && src.enabled !== 'false' && src.enabled !== 0 && src.enabled !== '0',
        slowModeSeconds,
        maxPerUserPerAssignmentPerDay,
        holdForReview: Boolean(src.holdForReview),
        hideExistingWhenOff: Boolean(src.hideExistingWhenOff)
    };
}

function normalizeCatalogSettings(raw) {
    const src = (raw && typeof raw === 'object') ? raw : {};
    const commentsSrc = (src.comments && typeof src.comments === 'object') ? src.comments : src;
    return {
        comments: normalizeCommentsSettings(commentsSrc)
    };
}

const BASELINE_BRANCHES = [
    { code: 'CE', name: 'CE', order: 1, active: true },
    { code: 'CSE', name: 'CSE', order: 2, active: true },
    { code: 'IT', name: 'IT', order: 3, active: true },
    { code: 'ECE', name: 'ECE', order: 4, active: true },
    { code: 'AIDS', name: 'AI & DS', order: 5, active: true }
];

const BASELINE_SEMESTERS = Array.from({ length: 8 }, (_, idx) => ({
    id: `Semester ${idx + 1}`,
    name: `Semester ${idx + 1}`,
    order: idx + 1
}));

function slugifyId(input, fallback = 'item') {
    const clean = String(input || '')
        .toLowerCase()
        .trim()
        .replace(/[^a-z0-9_-]+/g, '-')
        .replace(/^-+|-+$/g, '');
    return clean || fallback;
}

function isDataUri(val) {
    return typeof val === 'string' && /^data:/i.test(val.trim());
}

function canonicalBranchCode(rawCode) {
    const raw = String(rawCode || '').trim().toUpperCase();
    if (!raw) return '';
    const compact = raw.replace(/[^A-Z0-9]+/g, '');
    if (compact === 'AIDS' || compact === 'AIANDDS') return 'AIDS';
    return raw.replace(/[^A-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '') || raw;
}

function normalizeBranch(raw, idx = 0) {
    if (!raw || typeof raw !== 'object') return null;
    const code = canonicalBranchCode(raw.code || raw.id || '');
    if (!code) return null;
    let name = String(raw.name || code).trim();
    if (code === 'AIDS' && (!name || /^AI[_\s-]+DS$/i.test(name))) {
        name = 'AI & DS';
    }
    return {
        code,
        name: name || code,
        order: Number.isFinite(Number(raw.order ?? raw.display_order)) ? Number(raw.order ?? raw.display_order) : (idx + 1),
        active: raw.active !== false && raw.is_active !== false
    };
}

function normalizeSemester(raw, idx = 0) {
    if (typeof raw === 'string') {
        const s = raw.trim();
        return s ? { id: s, name: s, order: idx + 1 } : null;
    }
    if (!raw || typeof raw !== 'object') return null;
    const name = String(raw.name || raw.id || '').trim();
    const id = String(raw.id || name).trim();
    if (!id) return null;
    return {
        id,
        name: name || id,
        order: Number.isFinite(Number(raw.order ?? raw.display_order)) ? Number(raw.order ?? raw.display_order) : (idx + 1)
    };
}

function normalizeFileObj(doc) {
    if (!doc || typeof doc !== 'object') return null;
    const candidates = [doc.url, doc.publicUrl, doc.data];
    const cleanUrl = candidates
        .map(v => (typeof v === 'string' ? v.trim() : ''))
        .find(v => v && !isDataUri(v));
    if (!cleanUrl) return null;
    const result = {
        name: String(doc.name || 'document.pdf').trim(),
        url: cleanUrl,
        size: Number(doc.size) || 0,
        mime: String(doc.mime || doc.type || 'application/pdf'),
        date: String(doc.date || new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }))
    };
    if (doc.category) result.category = doc.category;
    return result;
}

function formatUnitTitle(str) {
    return String(str || '')
        .trim()
        .replace(/^((?:Unit|Chapter|Module|Mod)\s*\d+)\s*:\s*/i, '$1: ')
        .replace(/\s+:\s*$/, '')
        .replace(/\s+:\s+/g, ': ');
}

function normalizeChapterItem(raw, idx = 0) {
    if (!raw || typeof raw !== 'object') return null;
    const id = String(raw.id || `unit-${idx + 1}`).trim();
    const unit = formatUnitTitle(raw.unit || `Unit ${idx + 1}`);
    const name = formatUnitTitle(raw.name || raw.title || unit);
    const title = formatUnitTitle(raw.title || (name.startsWith(unit) ? name : `${unit}: ${name}`));

    const files = {};
    if (raw.files && typeof raw.files === 'object') {
        Object.keys(raw.files).forEach((k) => {
            const normF = normalizeFileObj(raw.files[k]);
            if (normF) files[k] = normF;
        });
    }

    return {
        id,
        unit,
        name,
        title,
        order: Number.isFinite(Number(raw.order)) ? Number(raw.order) : (idx + 1),
        comingSoon: Boolean(raw.comingSoon ?? raw.coming_soon),
        files
    };
}

function parseAliases(rawAliases, subjId, code) {
    const list = [];
    if (Array.isArray(rawAliases)) {
        rawAliases.forEach(a => {
            const s = String(a || '').trim().toLowerCase();
            if (s && !list.includes(s)) list.push(s);
        });
    } else if (typeof rawAliases === 'string') {
        rawAliases.split(',').forEach(a => {
            const s = a.trim().toLowerCase();
            if (s && !list.includes(s)) list.push(s);
        });
    }
    const idKey = String(subjId || '').toLowerCase();
    const codeKey = String(code || '').toLowerCase();
    if (DEFAULT_ALIAS_HINTS[idKey]) {
        DEFAULT_ALIAS_HINTS[idKey].forEach(a => {
            if (!list.includes(a)) list.push(a);
        });
    }
    if (codeKey && !list.includes(codeKey)) list.push(codeKey);
    return list;
}

function normalizeResourceFlag(val) {
    return val !== false && val !== 'false' && val !== 0 && val !== '0';
}

function normalizeSubject(raw, idx = 0) {
    if (!raw || typeof raw !== 'object') return null;
    const id = String(raw.id || raw.slug || raw.code || '').trim();
    if (!id) return null;
    const slug = String(raw.slug || id).trim();
    const code = String(raw.code || id.toUpperCase()).trim();
    const title = String(raw.title || id).trim();
    const semester = String(raw.semester || 'Semester 1').trim();
    const branches = Array.isArray(raw.branches) && raw.branches.length > 0
        ? Array.from(new Set(raw.branches.map(b => canonicalBranchCode(b)).filter(Boolean)))
        : ['ALL'];

    const resObj = (raw.resources && typeof raw.resources === 'object') ? raw.resources : {};
    const resources = {
        notes: normalizeResourceFlag(resObj.notes),
        qb: normalizeResourceFlag(resObj.qb),
        assignments: normalizeResourceFlag(resObj.assignments)
    };

    const chapters = (Array.isArray(raw.chapters) ? raw.chapters : [])
        .map((c, i) => normalizeChapterItem(c, i))
        .filter(Boolean)
        .sort((a, b) => a.order - b.order);

    const questionBanks = (Array.isArray(raw.questionBanks || raw.question_banks) ? (raw.questionBanks || raw.question_banks) : [])
        .map((q, i) => normalizeChapterItem(q, i))
        .filter(Boolean)
        .sort((a, b) => a.order - b.order);

    const assignments = Array.isArray(raw.assignments) ? raw.assignments : [];

    return {
        id,
        slug,
        code,
        title,
        aliases: parseAliases(raw.aliases, id, code),
        semester,
        branches,
        order: Number.isFinite(Number(raw.order ?? raw.display_order)) ? Number(raw.order ?? raw.display_order) : (idx + 1),
        comingSoon: Boolean(raw.comingSoon ?? raw.coming_soon),
        resources,
        customLinks: Array.isArray(raw.customLinks || raw.custom_links) ? (raw.customLinks || raw.custom_links) : [],
        chapters,
        questionBanks,
        assignments
    };
}

function safeJsonParse(raw, fallback) {
    if (raw === null || raw === undefined) return fallback;
    if (typeof raw !== 'string') return raw;
    try {
        return JSON.parse(raw);
    } catch {
        return fallback;
    }
}

/**
 * Losslessly migrate legacy app_data.json + optional baseline subjects into canonical catalog_v2.
 */
function migrateLegacyAppDataToCatalogV2(legacyData = {}, options = {}) {
    const raw = (legacyData && typeof legacyData === 'object') ? legacyData : {};
    const version = Number(raw.__catalog_version || options.version || 1);
    const updatedAt = raw.__updated_at || options.updatedAt || new Date().toISOString();
    const updatedBy = raw.__updated_by || options.updatedBy || 'migration';

    // 1. Branches
    const deletedBranches = new Set((safeJsonParse(raw.deleted_branches_list, []) || []).map(b => String(b).toUpperCase()));
    const modifiedBranches = safeJsonParse(raw.modified_branches_data, {}) || {};
    const customBranches = safeJsonParse(raw.custom_branches_list, []) || [];

    const branchMap = new Map();
    BASELINE_BRANCHES.forEach((b, i) => {
        if (!deletedBranches.has(b.code)) {
            const mod = modifiedBranches[b.code];
            branchMap.set(b.code, normalizeBranch({
                ...b,
                name: (mod && mod.name) ? mod.name : b.name,
                order: i + 1
            }, i));
        }
    });
    customBranches.forEach((cb) => {
        const nb = normalizeBranch(cb, branchMap.size);
        if (nb && !branchMap.has(nb.code)) {
            branchMap.set(nb.code, nb);
        }
    });
    const branches = Array.from(branchMap.values()).sort((a, b) => a.order - b.order);

    // 2. Semesters
    const semesters = BASELINE_SEMESTERS.map((s, i) => normalizeSemester(s, i));

    // 3. Subjects from custom_subjects_list + modified_subjects_data + optional baselineSubjects
    const deletedSubjects = new Set(
        (safeJsonParse(raw.deleted_subjects_list, []) || [])
            .map(s => String(s || '').toLowerCase().trim())
            .filter(Boolean)
    );
    const customSubjects = safeJsonParse(raw.custom_subjects_list, []) || [];
    const modifiedSubjects = safeJsonParse(raw.modified_subjects_data, {}) || {};
    const baselineSubjects = Array.isArray(options.baselineSubjects) ? options.baselineSubjects : [];

    const subjectMap = new Map();
    const ingestSubject = (rawSubj) => {
        if (!rawSubj || typeof rawSubj !== 'object') return;
        const id = String(rawSubj.id || rawSubj.code || '').trim();
        if (!id) return;
        const idLower = id.toLowerCase();
        const normLower = idLower.replace(/_/g, '-');
        if (deletedSubjects.has(idLower) || deletedSubjects.has(normLower)) return;
        if (idLower === 'math' || idLower === 'hardware') return; // skip legacy alias keys when canonical exists

        const normalized = normalizeSubject(rawSubj, subjectMap.size);
        if (normalized) {
            subjectMap.set(normalized.id.toLowerCase(), normalized);
        }
    };

    baselineSubjects.forEach(ingestSubject);
    customSubjects.forEach(ingestSubject);
    Object.keys(modifiedSubjects).forEach((k) => {
        const m = modifiedSubjects[k];
        if (m && typeof m === 'object') {
            const canonicalId = String(m.id || k).trim();
            const existing = subjectMap.get(canonicalId.toLowerCase()) || {};
            ingestSubject({ ...existing, ...m, id: canonicalId });
        }
    });

    // Ensure semesters include any custom semester labels used on subjects
    for (const s of subjectMap.values()) {
        if (s.semester && !semesters.some(sem => sem.id === s.semester || sem.name === s.semester)) {
            semesters.push({ id: s.semester, name: s.semester, order: semesters.length + 1 });
        }
    }

    // 4. Merge unit modifications, custom items, deleted units, and doc_upload_* files
    const deletedKeysGlobal = new Set(safeJsonParse(raw.deleted_keys_global, []) || []);
    const allDocs = {};

    Object.keys(raw).forEach((key) => {
        if (key.startsWith('doc_upload_') && !deletedKeysGlobal.has(key)) {
            const parsedDoc = normalizeFileObj(safeJsonParse(raw[key], null));
            if (parsedDoc) {
                allDocs[key] = parsedDoc;
            }
        }
    });

    for (const subj of subjectMap.values()) {
        const sKey = subj.id;
        const norm = sKey.toLowerCase();
        const alt1 = norm.replace(/-/g, '_');
        const alt2 = norm.replace(/_/g, '-');
        const keysToTry = Array.from(new Set([sKey, norm, alt1, alt2]));

        const collectDeletedUnits = () => {
            const del = new Set();
            keysToTry.forEach((k) => {
                ['notes', 'qb', 'question_bank', 'assignments'].forEach((rt) => {
                    const list = safeJsonParse(raw[`deleted_units_${k}_${rt}`], []) || [];
                    list.forEach(item => del.add(String(item)));
                });
            });
            return del;
        };
        const delUnits = collectDeletedUnits();

        const mergeList = (baseList, rtNames) => {
            const list = (Array.isArray(baseList) ? baseList : []).map((it, i) => ({ ...it, order: it.order || i + 1 }));
            const mods = {};
            keysToTry.forEach((k) => {
                const gMods = safeJsonParse(raw[`modified_units_${k}`], {}) || {};
                Object.assign(mods, gMods);
                rtNames.forEach((rt) => {
                    const rMods = safeJsonParse(raw[`modified_items_${k}_${rt}`], {}) || {};
                    Object.assign(mods, rMods);
                    const cItems = safeJsonParse(raw[`custom_items_${k}_${rt}`], []) || [];
                    cItems.forEach((ci) => {
                        const nci = normalizeChapterItem(ci, list.length);
                        if (nci && !list.some(x => x.id === nci.id)) {
                            list.push(nci);
                        }
                    });
                });
            });

            return list
                .filter(it => it && !delUnits.has(it.id) && !delUnits.has(it.title))
                .map((it, idx) => {
                    const m = (it.id && mods[it.id]) || (it.unit && mods[it.unit]) || mods[`unit_idx_${idx}`];
                    if (m && typeof m === 'object') {
                        return {
                            ...it,
                            title: m.title || it.title,
                            name: m.name || it.name
                        };
                    }
                    return it;
                });
        };

        subj.chapters = mergeList(subj.chapters, ['notes']);
        subj.questionBanks = mergeList(subj.questionBanks, ['qb', 'question_bank']);

        // Attach doc_upload_* files into each matching chapter/questionBank item
        subj.chapters.forEach((ch, idx) => {
            const candidateKeys = [
                `doc_upload_${sKey}_notes_${ch.id}`,
                `doc_upload_${norm}_notes_${ch.id}`,
                `doc_upload_${sKey}_notes_unit_${idx}`
            ];
            for (const dk of candidateKeys) {
                if (allDocs[dk]) {
                    ch.files = ch.files || {};
                    ch.files.notes = ch.files.notes || allDocs[dk];
                    delete allDocs[dk];
                    break;
                }
            }
        });

        subj.questionBanks.forEach((qb, idx) => {
            ['questions', 'answers'].forEach((view) => {
                const candidateKeys = [
                    `doc_upload_${sKey}_qb_${qb.id}_${view}`,
                    `doc_upload_${norm}_qb_${qb.id}_${view}`,
                    `doc_upload_${sKey}_qb_unit_${idx}_${view}`
                ];
                for (const dk of candidateKeys) {
                    if (allDocs[dk]) {
                        qb.files = qb.files || {};
                        qb.files[`qb_${view}`] = qb.files[`qb_${view}`] || allDocs[dk];
                        delete allDocs[dk];
                        break;
                    }
                }
            });
        });
    }

    // 5. Assignments
    const assignments = [];
    Object.keys(raw).forEach((key) => {
        if (key.startsWith('custom_assignments_')) {
            const subKey = key.slice('custom_assignments_'.length);
            const list = safeJsonParse(raw[key], []) || [];
            list.forEach((ass) => {
                if (ass && typeof ass === 'object') {
                    assignments.push({ ...ass, subject_key: ass.subject_key || subKey });
                }
            });
        }
    });

    return {
        schema_version: 2,
        catalog_version: version,
        updated_at: updatedAt,
        updated_by: updatedBy,
        branches,
        semesters,
        subjects: Array.from(subjectMap.values()).sort((a, b) => a.order - b.order),
        assignments,
        docs: allDocs,
        deleted_keys_global: Array.from(deletedKeysGlobal),
        settings: normalizeCatalogSettings(raw.settings)
    };
}

function normalizeCatalogV2(input) {
    if (!input || typeof input !== 'object') {
        return migrateLegacyAppDataToCatalogV2({});
    }
    if (Number(input.schema_version) >= 2 && Array.isArray(input.subjects)) {
        const rawBranches = (Array.isArray(input.branches) ? input.branches : [])
            .map((b, i) => normalizeBranch(b, i))
            .filter(Boolean);
        const branchDedupMap = new Map();
        rawBranches.forEach((b) => {
            const existing = branchDedupMap.get(b.code);
            if (!existing || (b.name === 'AI & DS' && existing.name !== 'AI & DS')) {
                branchDedupMap.set(b.code, existing ? { ...existing, ...b, order: Math.min(existing.order, b.order) } : b);
            }
        });
        const branches = Array.from(branchDedupMap.values())
            .sort((a, b) => a.order - b.order)
            .map((b, i) => ({ ...b, order: i + 1 }));

        const semesters = (Array.isArray(input.semesters) && input.semesters.length > 0 ? input.semesters : BASELINE_SEMESTERS)
            .map((s, i) => normalizeSemester(s, i))
            .filter(Boolean)
            .sort((a, b) => a.order - b.order);
        const subjects = input.subjects
            .map((s, i) => normalizeSubject(s, i))
            .filter(Boolean)
            .sort((a, b) => a.order - b.order);

        // Strip any data: base64 URLs on assignments & collect attached files/keys to prune duplicate docs
        const attachedUrls = new Set();
        const attachedDocKeys = new Set();
        subjects.forEach((s) => {
            const sId = s.id;
            const sLow = String(sId || '').toLowerCase();
            (s.chapters || []).forEach((ch, idx) => {
                if (ch.files && ch.files.notes && ch.files.notes.url) {
                    attachedUrls.add(ch.files.notes.url);
                    attachedDocKeys.add(`doc_upload_${sId}_notes_${ch.id}`);
                    attachedDocKeys.add(`doc_upload_${sLow}_notes_${ch.id}`);
                    attachedDocKeys.add(`doc_upload_${sId}_notes_unit_${idx}`);
                }
            });
            (s.questionBanks || []).forEach((qb, idx) => {
                ['questions', 'answers'].forEach((view) => {
                    const slot = `qb_${view}`;
                    if (qb.files && qb.files[slot] && qb.files[slot].url) {
                        attachedUrls.add(qb.files[slot].url);
                        attachedDocKeys.add(`doc_upload_${sId}_qb_${qb.id}_${view}`);
                        attachedDocKeys.add(`doc_upload_${sLow}_qb_${qb.id}_${view}`);
                        attachedDocKeys.add(`doc_upload_${sId}_qb_unit_${idx}_${view}`);
                    }
                });
            });
        });

        const cleanAssignments = (Array.isArray(input.assignments) ? input.assignments : [])
            .filter(Boolean)
            .map((a, i) => {
                const copy = { ...a, order: Number.isFinite(Number(a.order)) ? Number(a.order) : (i + 1) };
                ['question_data_url', 'questionDataUrl', 'answer_data_url', 'answerDataUrl'].forEach((k) => {
                    if (isDataUri(copy[k])) copy[k] = '';
                });
                return copy;
            })
            .sort((a, b) => (a.order || 0) - (b.order || 0));

        const docs = {};
        if (input.docs && typeof input.docs === 'object') {
            Object.keys(input.docs).forEach((k) => {
                if (attachedDocKeys.has(k)) return;
                const nf = normalizeFileObj(input.docs[k]);
                if (nf && !attachedUrls.has(nf.url)) {
                    docs[k] = nf;
                }
            });
        }
        return {
            schema_version: 2,
            catalog_version: Number(input.catalog_version || 1),
            updated_at: input.updated_at || new Date().toISOString(),
            updated_by: input.updated_by || 'admin',
            branches,
            semesters,
            subjects,
            assignments: cleanAssignments,
            docs,
            deleted_keys_global: Array.isArray(input.deleted_keys_global) ? input.deleted_keys_global : [],
            settings: normalizeCatalogSettings(input.settings)
        };
    }
    return migrateLegacyAppDataToCatalogV2(input);
}

function extractCatalogCounts(catalogV2) {
    const c = normalizeCatalogV2(catalogV2);
    let chapterCount = 0;
    let qbCount = 0;
    let chapterFileCount = 0;
    c.subjects.forEach((s) => {
        chapterCount += s.chapters.length;
        qbCount += s.questionBanks.length;
        s.chapters.forEach((ch) => {
            if (ch.files && ch.files.notes) chapterFileCount++;
        });
        s.questionBanks.forEach((qb) => {
            if (qb.files && qb.files.qb_questions) chapterFileCount++;
            if (qb.files && qb.files.qb_answers) chapterFileCount++;
        });
    });
    return {
        branches: c.branches.length,
        semesters: c.semesters.length,
        subjects: c.subjects.length,
        chapters: chapterCount,
        questionBanks: qbCount,
        attachedChapterFiles: chapterFileCount,
        totalDocsMapEntries: Object.keys(c.docs || {}).length,
        assignments: c.assignments.length
    };
}

module.exports = {
    BASELINE_BRANCHES,
    BASELINE_SEMESTERS,
    slugifyId,
    canonicalBranchCode,
    isDataUri,
    normalizeBranch,
    normalizeSemester,
    formatUnitTitle,
    normalizeChapterItem,
    normalizeFileObj,
    normalizeSubject,
    normalizeCatalogV2,
    migrateLegacyAppDataToCatalogV2,
    extractCatalogCounts,
    DEFAULT_COMMENTS_SETTINGS,
    normalizeCommentsSettings,
    normalizeCatalogSettings
};
