// Engineering Notes Hub - Dynamic Catalog State Store & Navigation Helpers
// All subjects, branches, semesters, chapters, files, and aliases come from Supabase/backend catalog.

(function () {
    const CATALOG_CACHE_KEY = 'enh_catalog_v2_cache';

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
        deleted_keys_global: []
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
            deleted_keys_global: Array.isArray(rawCat.deleted_keys_global) ? rawCat.deleted_keys_global : []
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

    // Hydrate cached catalog only if this device has already synced from server
    if (localStorage.getItem('enh_has_synced_catalog') === 'true') {
        loadCatalogCache();
    }

    function getCatalogState() {
        return catalogState;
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

    window.normalizeSubjectResources = normalizeSubjectResources;
    window.sanitizeCatalogForPublish = sanitizeCatalogPayload;
    window.canonicalBranchCode = canonicalBranchCodeClient;

    window.getCatalogState = getCatalogState;
    window.setCatalogState = setCatalogState;
    window.loadCatalogCache = loadCatalogCache;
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
        backdrop.style.display = 'flex';
        backdrop.classList.add('active');

        const cleanup = () => {
            backdrop.classList.remove('active');
            backdrop.style.display = 'none';
            okBtn.removeEventListener('click', onOk);
            cancelBtn.removeEventListener('click', onCancel);
        };

        const onOk = () => { cleanup(); resolve(true); };
        const onCancel = () => { cleanup(); resolve(false); };

        okBtn.addEventListener('click', onOk);
        cancelBtn.addEventListener('click', onCancel);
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
        if (this.isInSubdir(path, 'notes') || this.isInSubdir(path, 'question_bank') || this.isInSubdir(path, 'assignments')) {
            return '../login/index.html';
        }
        if (this.isInSubdir(path, 'login')) {
            return 'index.html';
        }
        return 'login/index.html';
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

        setupTab(notesLink, isPublicResEnabled(res.notes), this.getNotesUrl(targetId), 'Study Notes', activeTab === 'notes');
        setupTab(qbLink, isPublicResEnabled(res.qb), this.getQuestionBankUrl(targetId), 'Question Banks', activeTab === 'qb');
        setupTab(assLink, isPublicResEnabled(res.assignments), this.getAssignmentsUrl(targetId), 'Assignments', activeTab === 'assignments');

        if (backBtn && backBtn.tagName === 'A') {
            backBtn.href = this.getHomeUrl();
        }
    }

    static navigateTo(url) {
        window.location.href = url;
    }
}
window.NavigationManager = NavigationManager;
