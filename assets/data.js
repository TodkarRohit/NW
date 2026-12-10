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

    function setCatalogState(nextCatalog) {
        if (!nextCatalog || typeof nextCatalog !== 'object') return catalogState;
        catalogState = {
            schema_version: 2,
            catalog_version: Number(nextCatalog.catalog_version || 0),
            updated_at: nextCatalog.updated_at || null,
            updated_by: nextCatalog.updated_by || null,
            branches: Array.isArray(nextCatalog.branches) ? [...nextCatalog.branches].sort((a, b) => (a.order || 0) - (b.order || 0)) : [],
            semesters: Array.isArray(nextCatalog.semesters) ? [...nextCatalog.semesters].sort((a, b) => (a.order || 0) - (b.order || 0)) : [],
            subjects: Array.isArray(nextCatalog.subjects) ? [...nextCatalog.subjects].sort((a, b) => (a.order || 0) - (b.order || 0)) : [],
            assignments: Array.isArray(nextCatalog.assignments) ? nextCatalog.assignments : [],
            docs: (nextCatalog.docs && typeof nextCatalog.docs === 'object') ? nextCatalog.docs : {},
            deleted_keys_global: Array.isArray(nextCatalog.deleted_keys_global) ? nextCatalog.deleted_keys_global : []
        };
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
        if (!subjectKeyOrSlug) return all;
        const subj = findCatalogSubject(subjectKeyOrSlug);
        const keys = new Set([String(subjectKeyOrSlug).toLowerCase()]);
        if (subj) {
            keys.add(String(subj.id).toLowerCase());
            if (subj.slug) keys.add(String(subj.slug).toLowerCase());
            if (subj.code) keys.add(String(subj.code).toLowerCase());
            (subj.aliases || []).forEach(a => keys.add(String(a).toLowerCase()));
        }
        return all.filter(a => a && keys.has(String(a.subject_key || a.subjectKey || '').toLowerCase()));
    }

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

        const cleanup = () => {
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
    static getRelativePrefix() {
        const path = window.location.pathname;
        if (path.includes('/notes/') || path.includes('/question_bank/') || path.includes('/assignments/')) {
            return '../';
        }
        return '';
    }

    static getHomeUrl() {
        const path = window.location.pathname || '';
        if (path.includes('/notes/') || path.includes('/question_bank/') || path.includes('/assignments/')) {
            return '../login/index.html';
        }
        if (path.includes('/login/')) {
            return 'index.html';
        }
        return 'login/index.html';
    }

    static getNotesUrl(subjectKey) {
        const path = window.location.pathname;
        let prefix = '';
        if (path.includes('/notes/')) prefix = '';
        else if (path.includes('/question_bank/') || path.includes('/assignments/') || path.includes('/login/')) prefix = '../notes/';
        else prefix = 'notes/';
        const base = `${prefix}viewer.html`;
        return subjectKey ? `${base}?subject=${encodeURIComponent(subjectKey)}&type=notes` : base;
    }

    static getQuestionBankUrl(subjectKey) {
        const path = window.location.pathname;
        let prefix = '';
        if (path.includes('/notes/')) prefix = '';
        else if (path.includes('/question_bank/') || path.includes('/assignments/') || path.includes('/login/')) prefix = '../notes/';
        else prefix = 'notes/';
        const base = `${prefix}viewer.html`;
        return subjectKey ? `${base}?subject=${encodeURIComponent(subjectKey)}&type=qb` : `${base}?type=qb`;
    }

    static getAssignmentsUrl(subjectKey) {
        const path = window.location.pathname;
        let prefix = '';
        if (path.includes('/assignments/')) prefix = '';
        else if (path.includes('/notes/') || path.includes('/question_bank/') || path.includes('/login/')) prefix = '../assignments/';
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
        const res = (subj && subj.resources) ? subj.resources : { notes: true, qb: true, assignments: true };
        const targetId = (subj && (subj.slug || subj.id)) || subjectKey;
        const isResEnabled = (val) => val !== false && val !== 'false' && val !== 0 && val !== '0' && val !== undefined && !(subj && subj.comingSoon);

        const setupTab = (el, enabled, url, title, isActive) => {
            if (!el) return;
            el.style.display = 'inline-flex';
            if (enabled && targetId) {
                el.href = url;
                el.classList.remove('disabled');
                el.removeAttribute('aria-disabled');
                el.style.opacity = '';
                el.style.pointerEvents = '';
                el.title = title;
                el.classList.toggle('active', isActive);
            } else {
                el.href = '#';
                el.classList.remove('active');
                el.classList.add('disabled');
                el.setAttribute('aria-disabled', 'true');
                el.style.opacity = '0.55';
                el.style.pointerEvents = 'none';
                el.title = `${title} coming soon`;
            }
        };

        setupTab(notesLink, isResEnabled(res.notes), this.getNotesUrl(targetId), 'Study Notes', activeTab === 'notes');
        setupTab(qbLink, isResEnabled(res.qb), this.getQuestionBankUrl(targetId), 'Question Banks', activeTab === 'qb');
        setupTab(assLink, isResEnabled(res.assignments), this.getAssignmentsUrl(targetId), 'Assignments', activeTab === 'assignments');

        if (backBtn && backBtn.tagName === 'A') {
            backBtn.href = this.getHomeUrl();
        }
    }

    static navigateTo(url) {
        window.location.href = url;
    }
}
window.NavigationManager = NavigationManager;
