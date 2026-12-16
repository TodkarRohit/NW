// Engineering Notes Hub - Dynamic Catalog State Store & Navigation Helpers
// All subjects, branches, semesters, chapters, files, and aliases come from Supabase/backend catalog.

(function () {
    const CATALOG_CACHE_KEY = 'enh_catalog_v2_cache';

    function normalizeCommentsSettingsClient(raw) {
        const src = (raw && typeof raw === 'object') ? raw : {};
        const slow = Number(src.slowModeSeconds);
        const maxDay = Number(src.maxPerUserPerAssignmentPerDay);
        return {
            enabled: src.enabled !== false && src.enabled !== 'false' && src.enabled !== 0 && src.enabled !== '0',
            slowModeSeconds: Number.isFinite(slow) && slow >= 0 ? Math.min(86400, Math.floor(slow)) : 0,
            maxPerUserPerAssignmentPerDay: Number.isFinite(maxDay) && maxDay >= 0 ? Math.min(500, Math.floor(maxDay)) : 5,
            holdForReview: Boolean(src.holdForReview),
            hideExistingWhenOff: Boolean(src.hideExistingWhenOff)
        };
    }

    function normalizeCatalogSettingsClient(raw) {
        const src = (raw && typeof raw === 'object') ? raw : {};
        const cSrc = (src.comments && typeof src.comments === 'object') ? src.comments : src;
        return {
            comments: normalizeCommentsSettingsClient(cSrc)
        };
    }

    let catalogState = {
        schema_version: 2,
        catalog_version: 0,
        updated_at: null,
        updated_by: null,
        branches: [],
        semesters: [],
        subjects: [],
        assignments: [],
        docs: {},
        deleted_keys_global: [],
        settings: normalizeCatalogSettingsClient({})
    };

    const subjectsData = {};

    function rebuildSubjectsMap() {
        Object.keys(subjectsData).forEach((k) => { delete subjectsData[k]; });
        (catalogState.subjects || []).forEach((subj) => {
            if (!subj || !subj.id) return;
            subjectsData[subj.id] = subj;
            if (subj.slug && subj.slug !== subj.id && !subjectsData[subj.slug]) {
                subjectsData[subj.slug] = subj;
            }
        });
    }

    function normalizeSubjectResources(rawRes) {
        const src = (rawRes && typeof rawRes === 'object') ? rawRes : {};
        return {
            notes: src.notes !== false && src.notes !== 'false' && src.notes !== 0 && src.notes !== '0',
            qb: src.qb !== false && src.qb !== 'false' && src.qb !== 0 && src.qb !== '0',
            assignments: src.assignments !== false && src.assignments !== 'false' && src.assignments !== 0 && src.assignments !== '0'
        };
    }

    function canonicalBranchCodeClient(rawCode) {
        const raw = String(rawCode || '').trim().toUpperCase();
        if (!raw) return '';
        const compact = raw.replace(/[^A-Z0-9]+/g, '');
        if (compact === 'AIDS' || compact === 'AIANDDS') return 'AIDS';
        return raw.replace(/[^A-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '') || raw;
    }

    function sanitizeFileDocForState(doc) {
        if (!doc || typeof doc !== 'object') return null;
        const candidates = [doc.url, doc.publicUrl, doc.data];
        const cleanUrl = candidates
            .map(v => (typeof v === 'string' ? v.trim() : ''))
            .find(v => v && !/^data:/i.test(v));
        if (!cleanUrl) return null;
        const clean = {
            name: String(doc.name || 'document.pdf').trim(),
            url: cleanUrl,
            size: Number(doc.size) || 0,
            mime: String(doc.mime || doc.type || 'application/pdf'),
            date: String(doc.date || '')
        };
        if (doc.category) clean.category = doc.category;
        return clean;
    }

    function sanitizeChapterListClient(list) {
        return (Array.isArray(list) ? list : []).filter(Boolean).map((item) => {
            const copy = { ...item };
            if (copy.files && typeof copy.files === 'object') {
                const nextFiles = {};
                Object.keys(copy.files).forEach((k) => {
                    const cleanDoc = sanitizeFileDocForState(copy.files[k]);
                    if (cleanDoc) nextFiles[k] = cleanDoc;
                });
                copy.files = nextFiles;
            }
            return copy;
        });
    }

    function sanitizeCatalogPayload(rawCat) {
        if (!rawCat || typeof rawCat !== 'object') return rawCat;
        const rawBranches = Array.isArray(rawCat.branches) ? rawCat.branches : [];
        const branchDedup = new Map();
        rawBranches.forEach((b) => {
            if (!b || typeof b !== 'object') return;
            const code = canonicalBranchCodeClient(b.code || b.id || '');
            if (!code) return;
            let name = String(b.name || code).trim();
            if (code === 'AIDS' && (!name || /^AI[_\s-]+DS$/i.test(name))) name = 'AI & DS';
            const cleanBr = { ...b, code, name };
            const prev = branchDedup.get(code);
            if (!prev || (cleanBr.name === 'AI & DS' && prev.name !== 'AI & DS')) {
                branchDedup.set(code, prev ? { ...prev, ...cleanBr, order: Math.min(prev.order || 0, cleanBr.order || 0) } : cleanBr);
            }
        });
        const branches = Array.from(branchDedup.values()).sort((a, b) => (a.order || 0) - (b.order || 0));

        const attachedUrls = new Set();
        const subjects = (Array.isArray(rawCat.subjects) ? rawCat.subjects : [])
            .filter(Boolean)
            .map((s) => {
                const chapters = sanitizeChapterListClient(s.chapters);
                const questionBanks = sanitizeChapterListClient(s.questionBanks);
                chapters.forEach((ch) => {
                    if (ch.files && ch.files.notes && ch.files.notes.url) attachedUrls.add(ch.files.notes.url);
                });
                questionBanks.forEach((qb) => {
                    if (qb.files && qb.files.qb_questions && qb.files.qb_questions.url) attachedUrls.add(qb.files.qb_questions.url);
                    if (qb.files && qb.files.qb_answers && qb.files.qb_answers.url) attachedUrls.add(qb.files.qb_answers.url);
                });
                const cleanBranches = Array.isArray(s.branches) && s.branches.length > 0
                    ? Array.from(new Set(s.branches.map(canonicalBranchCodeClient).filter(Boolean)))
                    : ['ALL'];
                return {
                    ...s,
                    branches: cleanBranches,
                    resources: normalizeSubjectResources(s.resources),
                    chapters,
                    questionBanks
                };
            })
            .sort((a, b) => (a.order || 0) - (b.order || 0));

        const assignments = (Array.isArray(rawCat.assignments) ? rawCat.assignments : []).filter(Boolean).map((a) => {
            const copy = { ...a };
            ['question_data_url', 'questionDataUrl', 'answer_data_url', 'answerDataUrl'].forEach((k) => {
                if (typeof copy[k] === 'string' && /^data:/i.test(copy[k].trim())) {
                    copy[k] = '';
                }
            });
            return copy;
        });

        const docs = {};
        if (rawCat.docs && typeof rawCat.docs === 'object') {
            Object.keys(rawCat.docs).forEach((k) => {
                const cleanDoc = sanitizeFileDocForState(rawCat.docs[k]);
                if (cleanDoc && !attachedUrls.has(cleanDoc.url)) {
                    docs[k] = cleanDoc;
                }
            });
        }

        return {
            schema_version: 2,
            catalog_version: Number(rawCat.catalog_version || 0),
            updated_at: rawCat.updated_at || null,
            updated_by: rawCat.updated_by || null,
            branches,
            semesters: Array.isArray(rawCat.semesters) ? [...rawCat.semesters].sort((a, b) => (a.order || 0) - (b.order || 0)) : [],
            subjects,
            assignments,
            docs,
            deleted_keys_global: Array.isArray(rawCat.deleted_keys_global) ? rawCat.deleted_keys_global : [],
            settings: normalizeCatalogSettingsClient(rawCat.settings)
        };
    }

    function setCatalogState(nextCatalog) {
        if (!nextCatalog || typeof nextCatalog !== 'object') return catalogState;
        catalogState = sanitizeCatalogPayload(nextCatalog);
        rebuildSubjectsMap();
        try {
            localStorage.setItem(CATALOG_CACHE_KEY, JSON.stringify(catalogState));
        } catch (e) {}
        return catalogState;
    }

    function loadCatalogCache() {
        try {
            const raw = localStorage.getItem(CATALOG_CACHE_KEY);
            if (!raw) return null;
            const parsed = JSON.parse(raw);
            if (parsed && typeof parsed === 'object' && Array.isArray(parsed.subjects)) {
                setCatalogState(parsed);
                return catalogState;
            }
        } catch (e) {}
        return null;
    }

    // Hydrate cached catalog if synced previously or holding local admin draft edits
    if (localStorage.getItem('enh_has_synced_catalog') === 'true' || localStorage.getItem('hasUnpublishedChanges') === 'true') {
        loadCatalogCache();
    }

    function getCatalogState() {
        return catalogState;
    }

    function getCatalogSettings() {
        return normalizeCatalogSettingsClient(catalogState && catalogState.settings);
    }

    function getAvailableBranches() {
        return (catalogState.branches || []).filter(b => b && b.active !== false);
    }

    function getAvailableSemesters() {
        return catalogState.semesters || [];
    }

    function getAvailableSubjects() {
        return catalogState.subjects || [];
    }

    function findCatalogSubject(keyInput) {
        if (!keyInput) return null;
        const raw = String(keyInput).trim();
        const lower = raw.toLowerCase();
        const normDash = lower.replace(/_/g, '-');
        const list = getAvailableSubjects();

        return (
            list.find(s => String(s.id || '').toLowerCase() === lower) ||
            list.find(s => String(s.slug || '').toLowerCase() === lower) ||
            list.find(s => String(s.code || '').toLowerCase() === lower) ||
            list.find(s => String(s.id || '').toLowerCase().replace(/_/g, '-') === normDash) ||
            list.find(s => Array.isArray(s.aliases) && s.aliases.some(a => String(a || '').toLowerCase() === lower)) ||
            null
        );
    }

    function matchesCatalogSearch(subj, query) {
        const searchLower = String(query || '').toLowerCase().trim();
        if (!searchLower) return true;
        if (!subj) return false;

        const fields = [
            subj.title,
            subj.code,
            subj.id,
            subj.slug,
            subj.semester,
            Array.isArray(subj.branches) ? subj.branches.join(' ') : ''
        ];
        if (fields.some(f => String(f || '').toLowerCase().includes(searchLower))) {
            return true;
        }
        if (Array.isArray(subj.aliases) && subj.aliases.some(a => {
            const al = String(a || '').toLowerCase();
            return al === searchLower || al.includes(searchLower) || (al.length >= 2 && searchLower.includes(al));
        })) {
            return true;
        }
        const allItems = [
            ...(Array.isArray(subj.chapters) ? subj.chapters : []),
            ...(Array.isArray(subj.questionBanks) ? subj.questionBanks : [])
        ];
        return allItems.some(c =>
            (c.title && c.title.toLowerCase().includes(searchLower)) ||
            (c.name && c.name.toLowerCase().includes(searchLower))
        );
    }

    function getChapterDocFile(subj, resourceType, itemIndex, view = 'notes') {
        if (!subj) return null;
        const isQB = resourceType === 'qb' || resourceType === 'question_bank';
        const list = isQB ? (subj.questionBanks || []) : (subj.chapters || []);
        const item = list[itemIndex];
        if (item && item.files) {
            const slot = isQB ? (view === 'answers' ? 'qb_answers' : 'qb_questions') : 'notes';
            if (item.files[slot]) return item.files[slot];
        }
        // Fallback check into migrated docs dictionary
        const docs = catalogState.docs || {};
        const itemId = (item && item.id) || `unit_${itemIndex}`;
        const candidates = isQB
            ? [`doc_upload_${subj.id}_qb_${itemId}_${view}`, `doc_upload_${subj.id}_qb_unit_${itemIndex}_${view}`]
            : [`doc_upload_${subj.id}_notes_${itemId}`, `doc_upload_${subj.id}_notes_unit_${itemIndex}`];
        for (const k of candidates) {
            if (docs[k]) return docs[k];
        }
        return null;
    }

    function getCatalogAssignments(subjectKeyOrSlug) {
        const all = Array.isArray(catalogState.assignments) ? catalogState.assignments : [];
        const sorted = [...all].sort((a, b) => (Number(a && a.order) || 0) - (Number(b && b.order) || 0));
        if (!subjectKeyOrSlug) return sorted;
        const subj = findCatalogSubject(subjectKeyOrSlug);
        const keys = new Set([String(subjectKeyOrSlug).toLowerCase()]);
        if (subj) {
            keys.add(String(subj.id).toLowerCase());
            if (subj.slug) keys.add(String(subj.slug).toLowerCase());
            if (subj.code) keys.add(String(subj.code).toLowerCase());
            (subj.aliases || []).forEach(a => keys.add(String(a).toLowerCase()));
        }
        return sorted.filter(a => a && keys.has(String(a.subject_key || a.subjectKey || '').toLowerCase()));
    }

    const PENDING_CLEANUP_KEY = 'enh_pending_storage_deletes';

    function getPendingCleanup() {
        try {
            const raw = localStorage.getItem(PENDING_CLEANUP_KEY);
            if (!raw) return { files: [], subjectFolders: [], assignmentIds: [] };
            const parsed = JSON.parse(raw);
            return {
                files: Array.isArray(parsed.files) ? parsed.files : [],
                subjectFolders: Array.isArray(parsed.subjectFolders) ? parsed.subjectFolders : [],
                assignmentIds: Array.isArray(parsed.assignmentIds) ? parsed.assignmentIds : []
            };
        } catch (e) {
            return { files: [], subjectFolders: [], assignmentIds: [] };
        }
    }

    function savePendingCleanup(next) {
        try {
            localStorage.setItem(PENDING_CLEANUP_KEY, JSON.stringify({
                files: Array.from(new Set(next.files || [])),
                subjectFolders: Array.from(new Set(next.subjectFolders || [])),
                assignmentIds: Array.from(new Set(next.assignmentIds || []))
            }));
        } catch (e) {}
    }

    function clearPendingCleanup() {
        try { localStorage.removeItem(PENDING_CLEANUP_KEY); } catch (e) {}
    }

    function extractStoragePathFromUrl(urlOrPath) {
        const s = String(urlOrPath || '').trim();
        if (!s || /^data:/i.test(s)) return '';
        if (s.includes('academic-files/')) return s.split('academic-files/')[1].split('?')[0];
        if (s.includes('/mock-storage/')) return s.split('/mock-storage/')[1].split('?')[0];
        if (/^(notes|question_bank|assignments|uploads)\//.test(s)) return s.split('?')[0];
        return '';
    }

    function queueFileDelete(urlOrPath) {
        const p = extractStoragePathFromUrl(urlOrPath);
        if (!p) return;
        const cur = getPendingCleanup();
        if (!cur.files.includes(p)) cur.files.push(p);
        savePendingCleanup(cur);
    }

    function queueSubjectFolderDelete(subjectId) {
        const sId = String(subjectId || '').trim();
        if (!sId) return;
        const cur = getPendingCleanup();
        if (!cur.subjectFolders.includes(sId)) cur.subjectFolders.push(sId);
        savePendingCleanup(cur);
    }

    function queueAssignmentDelete(assId) {
        const id = String(assId || '').trim();
        if (!id) return;
        const cur = getPendingCleanup();
        if (!cur.assignmentIds.includes(id)) cur.assignmentIds.push(id);
        savePendingCleanup(cur);
    }

    function cloneCatalogState(src) {
        try {
            return JSON.parse(JSON.stringify(src || catalogState));
        } catch (e) {
            return catalogState;
        }
    }

    function commitDraftCatalog(nextCatalog) {
        setCatalogState(nextCatalog);
        if (typeof window.markUnpublishedChanges === 'function') {
            window.markUnpublishedChanges();
        } else {
            try { localStorage.setItem('hasUnpublishedChanges', 'true'); } catch (e) {}
        }
        return catalogState;
    }

    function findDraftSubjectIndex(cat, subjectKeyOrId) {
        const raw = String(subjectKeyOrId || '').trim().toLowerCase();
        if (!raw || !Array.isArray(cat.subjects)) return -1;
        const normDash = raw.replace(/_/g, '-');
        return cat.subjects.findIndex(s =>
            s && (
                String(s.id || '').toLowerCase() === raw ||
                String(s.slug || '').toLowerCase() === raw ||
                String(s.code || '').toLowerCase() === raw ||
                String(s.id || '').toLowerCase().replace(/_/g, '-') === normDash ||
                (Array.isArray(s.aliases) && s.aliases.some(a => String(a || '').toLowerCase() === raw))
            )
        );
    }

    const catalogDraft = {
        getSnapshot: () => cloneCatalogState(catalogState),
        restoreSnapshot: (snap) => {
            if (!snap || typeof snap !== 'object') return catalogState;
            return setCatalogState(snap);
        },
        getPendingCleanup,
        clearPendingCleanup,
        queueFileDelete,
        queueSubjectFolderDelete,
        queueAssignmentDelete,

        saveBranch: ({ code, name, editCode } = {}) => {
            const targetRaw = String(editCode || code || '').trim().toUpperCase();
            const canonical = canonicalBranchCodeClient(targetRaw);
            const displayName = String(name || canonical).trim();
            if (!canonical || !displayName || !/^[A-Z0-9_-]{1,24}$/.test(canonical)) {
                return { ok: false, message: 'Branch code (1-24 chars) and display name are required.' };
            }
            const next = cloneCatalogState(catalogState);
            next.branches = Array.isArray(next.branches) ? next.branches : [];
            const idx = next.branches.findIndex(b => b && canonicalBranchCodeClient(b.code) === canonical);
            const updated = {
                code: canonical,
                name: displayName,
                order: idx >= 0 ? (next.branches[idx].order || idx + 1) : (next.branches.length + 1),
                active: true
            };
            if (idx >= 0) next.branches[idx] = updated;
            else next.branches.push(updated);
            next.branches.sort((a, b) => (a.order || 0) - (b.order || 0));
            commitDraftCatalog(next);
            return { ok: true, branch: updated };
        },

        deleteBranch: (codeInput) => {
            const code = canonicalBranchCodeClient(codeInput);
            if (!code || code === 'ALL') {
                return { ok: false, message: 'Valid non-ALL branch code is required.' };
            }
            const next = cloneCatalogState(catalogState);
            next.branches = (next.branches || [])
                .filter(b => b && canonicalBranchCodeClient(b.code) !== code)
                .map((b, i) => ({ ...b, order: i + 1 }));
            (next.subjects || []).forEach((s) => {
                if (s && Array.isArray(s.branches)) {
                    s.branches = s.branches.filter(b => canonicalBranchCodeClient(b) !== code);
                }
            });
            commitDraftCatalog(next);
            return { ok: true };
        },

        reorderBranches: (orderedCodes) => {
            if (!Array.isArray(orderedCodes) || orderedCodes.length === 0) {
                return { ok: false, message: 'orderedCodes array is required.' };
            }
            const next = cloneCatalogState(catalogState);
            const orderMap = new Map(orderedCodes.map((c, idx) => [canonicalBranchCodeClient(c), idx + 1]));
            next.branches = (next.branches || []).map((b, i) => ({
                ...b,
                order: orderMap.get(canonicalBranchCodeClient(b.code)) || (1000 + i)
            }));
            next.branches.sort((a, b) => a.order - b.order);
            next.branches.forEach((b, i) => { b.order = i + 1; });
            commitDraftCatalog(next);
            return { ok: true };
        },

        saveSemester: ({ id, editId, name } = {}) => {
            const cleanName = String(name || id || '').trim();
            const targetId = String(editId || id || cleanName).trim();
            if (!targetId || !cleanName) {
                return { ok: false, message: 'Semester name is required.' };
            }
            const next = cloneCatalogState(catalogState);
            next.semesters = Array.isArray(next.semesters) ? next.semesters : [];
            const idx = next.semesters.findIndex(s => s && (s.id === targetId || s.name === targetId));
            const updated = {
                id: idx >= 0 ? next.semesters[idx].id : targetId,
                name: cleanName,
                order: idx >= 0 ? (next.semesters[idx].order || idx + 1) : (next.semesters.length + 1)
            };
            if (idx >= 0) {
                const oldName = next.semesters[idx].name;
                next.semesters[idx] = updated;
                if (oldName && oldName !== cleanName) {
                    (next.subjects || []).forEach((subj) => {
                        if (subj && subj.semester === oldName) subj.semester = cleanName;
                    });
                }
            } else {
                next.semesters.push(updated);
            }
            next.semesters.sort((a, b) => (a.order || 0) - (b.order || 0));
            commitDraftCatalog(next);
            return { ok: true, semester: updated };
        },

        deleteSemester: (idInput) => {
            const id = String(idInput || '').trim();
            if (!id) return { ok: false, message: 'Semester ID is required.' };
            const next = cloneCatalogState(catalogState);
            next.semesters = (next.semesters || [])
                .filter(s => s && s.id !== id && s.name !== id)
                .map((s, i) => ({ ...s, order: i + 1 }));
            commitDraftCatalog(next);
            return { ok: true };
        },

        reorderSemesters: (orderedIds) => {
            if (!Array.isArray(orderedIds) || orderedIds.length === 0) {
                return { ok: false, message: 'orderedIds array is required.' };
            }
            const next = cloneCatalogState(catalogState);
            const orderMap = new Map(orderedIds.map((id, idx) => [String(id), idx + 1]));
            next.semesters = (next.semesters || []).map((s, i) => ({
                ...s,
                order: orderMap.get(String(s.id)) || (1000 + i)
            }));
            next.semesters.sort((a, b) => a.order - b.order);
            next.semesters.forEach((s, i) => { s.order = i + 1; });
            commitDraftCatalog(next);
            return { ok: true };
        },

        saveSubject: (payload, editId = null) => {
            if (!payload || (!payload.title && !payload.id)) {
                return { ok: false, message: 'Subject title and code are required.' };
            }
            const next = cloneCatalogState(catalogState);
            next.subjects = Array.isArray(next.subjects) ? next.subjects : [];
            const targetKey = String(editId || payload.id || payload.slug || payload.code || '').trim();
            const idx = findDraftSubjectIndex(next, targetKey);
            const existing = idx >= 0 ? next.subjects[idx] : {};
            const finalId = existing.id || payload.id || targetKey;
            const merged = {
                ...existing,
                ...payload,
                id: finalId,
                slug: existing.slug || payload.slug || finalId,
                order: idx >= 0 ? (existing.order || idx + 1) : (next.subjects.length + 1),
                chapters: Array.isArray(payload.chapters) ? payload.chapters : (existing.chapters || []),
                questionBanks: Array.isArray(payload.questionBanks) ? payload.questionBanks : (existing.questionBanks || []),
                assignments: Array.isArray(payload.assignments) ? payload.assignments : (existing.assignments || [])
            };
            if (idx >= 0) next.subjects[idx] = merged;
            else next.subjects.push(merged);
            next.subjects.sort((a, b) => (a.order || 0) - (b.order || 0));
            commitDraftCatalog(next);
            return { ok: true, subject: merged };
        },

        deleteSubject: ({ id, branchCode = null } = {}) => {
            const targetId = String(id || '').trim();
            if (!targetId) return { ok: false, message: 'Subject ID is required.' };
            const next = cloneCatalogState(catalogState);
            next.subjects = Array.isArray(next.subjects) ? next.subjects : [];
            const idx = findDraftSubjectIndex(next, targetId);
            if (idx < 0) return { ok: false, message: 'Subject not found.' };

            const subj = next.subjects[idx];
            if (branchCode && branchCode !== 'ALL') {
                const canonBr = canonicalBranchCodeClient(branchCode);
                if (Array.isArray(subj.branches) && subj.branches.includes('ALL')) {
                    subj.branches = (next.branches || []).map(b => b.code).filter(c => c !== canonBr);
                } else {
                    subj.branches = (subj.branches || []).filter(c => canonicalBranchCodeClient(c) !== canonBr);
                }
                if (subj.branches.length > 0) {
                    commitDraftCatalog(next);
                    return { ok: true, deletedGlobally: false };
                }
            }

            next.subjects.splice(idx, 1);
            next.subjects.forEach((s, i) => { s.order = i + 1; });
            queueSubjectFolderDelete(subj.id || targetId);
            commitDraftCatalog(next);
            return { ok: true, deletedGlobally: true };
        },

        reorderSubjects: (orderedIds) => {
            if (!Array.isArray(orderedIds) || orderedIds.length === 0) {
                return { ok: false, message: 'orderedIds array is required.' };
            }
            const next = cloneCatalogState(catalogState);
            const orderMap = new Map(orderedIds.map((id, idx) => [String(id).toLowerCase(), idx + 1]));
            next.subjects = (next.subjects || []).map((s, i) => ({
                ...s,
                order: orderMap.get(String(s.id || '').toLowerCase()) || (1000 + i)
            }));
            next.subjects.sort((a, b) => a.order - b.order);
            next.subjects.forEach((s, i) => { s.order = i + 1; });
            commitDraftCatalog(next);
            return { ok: true };
        },

        saveChapter: ({ subjectId, resourceType = 'notes', chapter } = {}) => {
            const payload = chapter && typeof chapter === 'object' ? chapter : {};
            const title = String(payload.title || '').trim();
            if (!subjectId || !title) {
                return { ok: false, message: 'subjectId and chapter title are required.' };
            }
            const next = cloneCatalogState(catalogState);
            const sIdx = findDraftSubjectIndex(next, subjectId);
            if (sIdx < 0) return { ok: false, message: 'Subject not found.' };
            const subj = next.subjects[sIdx];
            const isQB = resourceType === 'qb' || resourceType === 'question_bank';
            const list = isQB
                ? (Array.isArray(subj.questionBanks) ? subj.questionBanks : (subj.questionBanks = []))
                : (Array.isArray(subj.chapters) ? subj.chapters : (subj.chapters = []));
            const chId = String(payload.id || `${subj.id}-${isQB ? 'qb' : 'u'}-${Date.now()}`).trim();
            const chIdx = list.findIndex(c => c && c.id === chId);
            const existing = chIdx >= 0 ? list[chIdx] : {};
            const updated = {
                ...existing,
                ...payload,
                id: existing.id || chId,
                title,
                name: String(payload.name || existing.name || title).trim(),
                unit: String(payload.unit || existing.unit || `Unit ${(chIdx >= 0 ? chIdx : list.length) + 1}`).trim(),
                order: chIdx >= 0 ? (existing.order || chIdx + 1) : (list.length + 1),
                comingSoon: payload.comingSoon !== undefined ? Boolean(payload.comingSoon) : Boolean(existing.comingSoon),
                files: existing.files || {}
            };
            if (chIdx >= 0) list[chIdx] = updated;
            else list.push(updated);
            list.sort((a, b) => (a.order || 0) - (b.order || 0));
            commitDraftCatalog(next);
            return { ok: true, chapter: updated };
        },

        deleteChapter: ({ subjectId, resourceType = 'notes', chapterId } = {}) => {
            if (!subjectId || !chapterId) {
                return { ok: false, message: 'subjectId and chapterId are required.' };
            }
            const next = cloneCatalogState(catalogState);
            const sIdx = findDraftSubjectIndex(next, subjectId);
            if (sIdx < 0) return { ok: false, message: 'Subject not found.' };
            const subj = next.subjects[sIdx];
            const isQB = resourceType === 'qb' || resourceType === 'question_bank';
            const list = isQB ? (subj.questionBanks || []) : (subj.chapters || []);
            const removed = list.find(c => c && c.id === chapterId);
            if (removed && removed.files) {
                Object.values(removed.files).forEach(f => {
                    if (f && f.url) queueFileDelete(f.url);
                });
            }
            const filtered = list.filter(c => c && c.id !== chapterId).map((c, i) => ({ ...c, order: i + 1 }));
            if (isQB) subj.questionBanks = filtered;
            else subj.chapters = filtered;
            commitDraftCatalog(next);
            return { ok: true };
        },

        reorderChapters: ({ subjectId, resourceType = 'notes', orderedIds } = {}) => {
            if (!subjectId || !Array.isArray(orderedIds)) {
                return { ok: false, message: 'subjectId and orderedIds are required.' };
            }
            const next = cloneCatalogState(catalogState);
            const sIdx = findDraftSubjectIndex(next, subjectId);
            if (sIdx < 0) return { ok: false, message: 'Subject not found.' };
            const subj = next.subjects[sIdx];
            const isQB = resourceType === 'qb' || resourceType === 'question_bank';
            const list = isQB ? (subj.questionBanks || []) : (subj.chapters || []);
            const orderMap = new Map(orderedIds.map((id, idx) => [String(id), idx + 1]));
            list.forEach((c, i) => {
                c.order = orderMap.get(String(c.id)) || (1000 + i);
            });
            list.sort((a, b) => a.order - b.order);
            list.forEach((c, i) => { c.order = i + 1; });
            commitDraftCatalog(next);
            return { ok: true };
        },

        attachChapterFile: ({ subjectId, resourceType = 'notes', chapterId, view = 'notes', fileDoc, docKey } = {}) => {
            if (!subjectId || !chapterId || !fileDoc) {
                return { ok: false, message: 'subjectId, chapterId, and file are required.' };
            }
            const cleanDoc = sanitizeFileDocForState(fileDoc);
            if (!cleanDoc) return { ok: false, message: 'Invalid file metadata.' };
            const next = cloneCatalogState(catalogState);
            const sIdx = findDraftSubjectIndex(next, subjectId);
            if (sIdx < 0) return { ok: false, message: 'Subject not found.' };
            const subj = next.subjects[sIdx];
            const isQB = resourceType === 'qb' || resourceType === 'question_bank';
            const list = isQB ? (subj.questionBanks || []) : (subj.chapters || []);
            const ch = list.find(c => c && c.id === chapterId);
            if (!ch) return { ok: false, message: 'Chapter not found.' };

            const slot = isQB ? (view === 'answers' ? 'qb_answers' : 'qb_questions') : 'notes';
            if (ch.files && ch.files[slot] && ch.files[slot].url && ch.files[slot].url !== cleanDoc.url) {
                queueFileDelete(ch.files[slot].url);
            }
            ch.files = ch.files || {};
            ch.files[slot] = cleanDoc;
            ch.comingSoon = false;
            if (docKey) {
                if (next.docs && next.docs[docKey]) delete next.docs[docKey];
                next.deleted_keys_global = (next.deleted_keys_global || []).filter(k => k !== docKey);
            }
            commitDraftCatalog(next);
            return { ok: true, file: cleanDoc };
        },

        removeChapterFile: ({ subjectId, resourceType = 'notes', chapterId, view = 'notes', docKey } = {}) => {
            if (!subjectId || !chapterId) {
                return { ok: false, message: 'subjectId and chapterId are required.' };
            }
            const next = cloneCatalogState(catalogState);
            const sIdx = findDraftSubjectIndex(next, subjectId);
            if (sIdx >= 0) {
                const subj = next.subjects[sIdx];
                const isQB = resourceType === 'qb' || resourceType === 'question_bank';
                const list = isQB ? (subj.questionBanks || []) : (subj.chapters || []);
                const ch = list.find(c => c && c.id === chapterId);
                if (ch && ch.files) {
                    const slot = isQB ? (view === 'answers' ? 'qb_answers' : 'qb_questions') : 'notes';
                    if (ch.files[slot] && ch.files[slot].url) {
                        queueFileDelete(ch.files[slot].url);
                    }
                    delete ch.files[slot];
                }
            }
            if (docKey) {
                if (next.docs && next.docs[docKey] && next.docs[docKey].url) {
                    queueFileDelete(next.docs[docKey].url);
                }
                if (next.docs) delete next.docs[docKey];
                next.deleted_keys_global = Array.from(new Set([...(next.deleted_keys_global || []), docKey]));
            }
            commitDraftCatalog(next);
            return { ok: true };
        },

        upsertAssignment: (assPayload) => {
            if (!assPayload || !assPayload.id) {
                return { ok: false, message: 'Assignment ID is required.' };
            }
            const next = cloneCatalogState(catalogState);
            next.assignments = Array.isArray(next.assignments) ? next.assignments : [];
            const idx = next.assignments.findIndex(a => a && a.id === assPayload.id);
            if (idx >= 0) {
                const prev = next.assignments[idx];
                const oldQ = prev.question_data_url || prev.questionDataUrl || '';
                const oldA = prev.answer_data_url || prev.answerDataUrl || '';
                const newQ = assPayload.question_data_url || assPayload.questionDataUrl || '';
                const newA = assPayload.answer_data_url || assPayload.answerDataUrl || '';
                if (oldQ && newQ && oldQ !== newQ) queueFileDelete(oldQ);
                if (oldA && newA && oldA !== newA) queueFileDelete(oldA);
                next.assignments[idx] = { ...prev, ...assPayload };
            } else {
                const maxOrder = next.assignments.reduce((m, a) => Math.max(m, Number(a && a.order) || 0), 0);
                next.assignments.push({ ...assPayload, order: Number.isFinite(Number(assPayload.order)) ? Number(assPayload.order) : (maxOrder + 1) });
            }
            commitDraftCatalog(next);
            return { ok: true };
        },

        deleteAssignment: (assId) => {
            const id = String(assId || '').trim();
            if (!id) return { ok: false, message: 'Assignment ID is required.' };
            const next = cloneCatalogState(catalogState);
            next.assignments = Array.isArray(next.assignments) ? next.assignments : [];
            const existing = next.assignments.find(a => a && a.id === id);
            if (existing) {
                const qUrl = existing.question_data_url || existing.questionDataUrl;
                const aUrl = existing.answer_data_url || existing.answerDataUrl;
                if (qUrl) queueFileDelete(qUrl);
                if (aUrl) queueFileDelete(aUrl);
            }
            next.assignments = next.assignments.filter(a => a && a.id !== id);
            queueAssignmentDelete(id);
            commitDraftCatalog(next);
            return { ok: true };
        },

        reorderAssignments: ({ orderedIds } = {}) => {
            if (!Array.isArray(orderedIds) || orderedIds.length === 0) {
                return { ok: false, message: 'orderedIds array is required.' };
            }
            const next = cloneCatalogState(catalogState);
            next.assignments = Array.isArray(next.assignments) ? next.assignments : [];
            const idRank = new Map(orderedIds.map((id, i) => [String(id), i]));
            const ranked = [];
            const unranked = [];
            next.assignments.forEach((a) => {
                if (!a || !a.id) return;
                if (idRank.has(String(a.id))) ranked.push(a);
                else unranked.push(a);
            });
            ranked.sort((a, b) => idRank.get(String(a.id)) - idRank.get(String(b.id)));
            next.assignments = [...ranked, ...unranked].map((a, i) => ({ ...a, order: i + 1 }));
            commitDraftCatalog(next);
            return { ok: true };
        }
    };

    window.normalizeSubjectResources = normalizeSubjectResources;
    window.sanitizeCatalogForPublish = sanitizeCatalogPayload;
    window.canonicalBranchCode = canonicalBranchCodeClient;

    window.getCatalogState = getCatalogState;
    window.getCatalogSettings = getCatalogSettings;
    window.setCatalogState = setCatalogState;
    window.loadCatalogCache = loadCatalogCache;
    window.catalogDraft = catalogDraft;
    window.loadCustomSubjectsIntoData = function () {
        rebuildSubjectsMap();
    };
    window.getAvailableBranches = getAvailableBranches;
    window.getAvailableSemesters = getAvailableSemesters;
    window.getAvailableSubjects = getAvailableSubjects;
    window.findCatalogSubject = findCatalogSubject;
    window.matchesCatalogSearch = matchesCatalogSearch;
    window.getChapterDocFile = getChapterDocFile;
    window.getCatalogAssignments = getCatalogAssignments;
    window.subjectsData = subjectsData;
})();

/**
 * Global Confirm Modal Dialog Helper
 */
window.customConfirm = function (message) {
    return new Promise((resolve) => {
        const backdrop = document.getElementById('confirmModalBackdrop');
        const msgEl = document.getElementById('confirmModalMessage');
        const okBtn = document.getElementById('confirmOkBtn');
        const cancelBtn = document.getElementById('confirmCancelBtn');

        if (!backdrop || !okBtn || !cancelBtn) {
            resolve(window.confirm(message));
            return;
        }

        if (msgEl) msgEl.textContent = message;
        backdrop.style.zIndex = '';
        backdrop.style.display = 'flex';
        backdrop.classList.add('active');

        const onBackdropClick = (e) => {
            if (e.target === backdrop) onCancel();
        };
        const onKeyDown = (e) => {
            if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                onCancel();
            }
        };

        const cleanup = () => {
            backdrop.classList.remove('active');
            backdrop.style.display = 'none';
            okBtn.removeEventListener('click', onOk);
            cancelBtn.removeEventListener('click', onCancel);
            backdrop.removeEventListener('click', onBackdropClick);
            document.removeEventListener('keydown', onKeyDown, true);
        };

        const onOk = () => { cleanup(); resolve(true); };
        const onCancel = () => { cleanup(); resolve(false); };

        okBtn.addEventListener('click', onOk);
        cancelBtn.addEventListener('click', onCancel);
        backdrop.addEventListener('click', onBackdropClick);
        document.addEventListener('keydown', onKeyDown, true);
    });
};

class NavigationManager {
    static isInSubdir(path, dirName) {
        const clean = String(path || '').toLowerCase();
        return clean.includes(`/${dirName}/`) || clean.endsWith(`/${dirName}`);
    }

    static getRelativePrefix() {
        const path = window.location.pathname;
        if (this.isInSubdir(path, 'notes') || this.isInSubdir(path, 'question_bank') || this.isInSubdir(path, 'assignments')) {
            return '../';
        }
        return '';
    }

    static getHomeUrl() {
        const path = window.location.pathname || '';
        if (this.isInSubdir(path, 'notes') || this.isInSubdir(path, 'question_bank') || this.isInSubdir(path, 'assignments') || this.isInSubdir(path, 'login')) {
            return '../';
        }
        return './';
    }

    static getNotesUrl(subjectKey) {
        const path = window.location.pathname;
        let prefix = '';
        if (this.isInSubdir(path, 'notes')) prefix = '';
        else if (this.isInSubdir(path, 'question_bank') || this.isInSubdir(path, 'assignments') || this.isInSubdir(path, 'login')) prefix = '../notes/';
        else prefix = 'notes/';
        const base = `${prefix}viewer.html`;
        return subjectKey ? `${base}?subject=${encodeURIComponent(subjectKey)}&type=notes` : base;
    }

    static getQuestionBankUrl(subjectKey) {
        const path = window.location.pathname;
        let prefix = '';
        if (this.isInSubdir(path, 'notes')) prefix = '';
        else if (this.isInSubdir(path, 'question_bank') || this.isInSubdir(path, 'assignments') || this.isInSubdir(path, 'login')) prefix = '../notes/';
        else prefix = 'notes/';
        const base = `${prefix}viewer.html`;
        return subjectKey ? `${base}?subject=${encodeURIComponent(subjectKey)}&type=qb` : `${base}?type=qb`;
    }

    static getAssignmentsUrl(subjectKey) {
        const path = window.location.pathname;
        let prefix = '';
        if (this.isInSubdir(path, 'assignments')) prefix = '';
        else if (this.isInSubdir(path, 'notes') || this.isInSubdir(path, 'question_bank') || this.isInSubdir(path, 'login')) prefix = '../assignments/';
        else prefix = 'assignments/';
        const base = `${prefix}assignments.html`;
        return subjectKey ? `${base}?subject=${encodeURIComponent(subjectKey)}` : base;
    }

    static connectHeaderTabs(subjectKey, activeTab = 'notes') {
        const notesLink = document.getElementById('tabNotesLink') || document.getElementById('notesNavBtn');
        const qbLink = document.getElementById('tabQbLink') || document.getElementById('qbNavBtn');
        const assLink = document.getElementById('tabAssLink') || document.getElementById('assNavBtn');
        const backBtn = document.getElementById('backToHome') || document.querySelector('.back-btn');

        const subj = typeof window.findCatalogSubject === 'function' ? window.findCatalogSubject(subjectKey) : null;
        const res = typeof window.normalizeSubjectResources === 'function'
            ? window.normalizeSubjectResources(subj && subj.resources)
            : { notes: true, qb: true, assignments: true };
        const targetId = (subj && (subj.slug || subj.id)) || subjectKey;
        const isAdmin = typeof window.checkIsAdmin === 'function' ? window.checkIsAdmin() : false;
        const isPublicResEnabled = (val) => val !== false && val !== 'false' && val !== 0 && val !== '0' && !(subj && subj.comingSoon);

        const setupTab = (el, publicEnabled, url, title, isActive) => {
            if (!el) return;
            el.style.display = 'inline-flex';
            const canOpen = Boolean((publicEnabled || isAdmin) && targetId);
            if (canOpen) {
                el.href = url;
                el.classList.remove('disabled');
                el.classList.toggle('admin-coming-soon', Boolean(isAdmin && !publicEnabled));
                el.removeAttribute('aria-disabled');
                el.style.opacity = '';
                el.style.pointerEvents = '';
                el.title = (isAdmin && !publicEnabled)
                    ? `${title} (Coming soon to public — Admin manage)`
                    : title;
                el.classList.toggle('active', isActive);
            } else {
                el.href = '#';
                el.classList.remove('active', 'admin-coming-soon');
                el.classList.add('disabled');
                el.setAttribute('aria-disabled', 'true');
                el.style.opacity = '0.55';
                el.style.pointerEvents = 'none';
                el.title = `${title} coming soon`;
            }
        };

        const hasNotesContent = !subj || (Array.isArray(subj.chapters) && subj.chapters.some(c => c && !c.comingSoon));
        const hasQbContent = !subj || (Array.isArray(subj.questionBanks) && subj.questionBanks.some(q => q && !q.comingSoon));
        const subjAssignments = subj ? getCatalogAssignments(targetId) : [];
        const hasAssContent = !subj || (Array.isArray(subj.assignments) && subj.assignments.some(a => a && !a.comingSoon)) || subjAssignments.some(a => a && !a.comingSoon);

        setupTab(notesLink, isPublicResEnabled(res.notes) && hasNotesContent, this.getNotesUrl(targetId), 'Study Notes', activeTab === 'notes');
        setupTab(qbLink, isPublicResEnabled(res.qb) && hasQbContent, this.getQuestionBankUrl(targetId), 'Question Banks', activeTab === 'qb');
        setupTab(assLink, isPublicResEnabled(res.assignments) && hasAssContent, this.getAssignmentsUrl(targetId), 'Assignments', activeTab === 'assignments');

        if (backBtn && backBtn.tagName === 'A') {
            backBtn.href = this.getHomeUrl();
        }
    }

    static navigateTo(url) {
        window.location.href = url;
    }
}
window.NavigationManager = NavigationManager;
