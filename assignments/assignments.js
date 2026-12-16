// Engineering Notes Hub - Assignments Section Script
// Features: Chapter/Unit Navigation, Admin-Only File Upload, Side-by-Side Q&A, PDF Previews & Discussion

document.addEventListener('DOMContentLoaded', async () => {
    function formatFileSize(bytes) {
        const size = Number(bytes) || 0;
        if (size < 1024) return `${size} B`;
        const kb = size / 1024;
        if (kb < 1024) return `${kb.toFixed(1)} KB`;
        return `${(kb / 1024).toFixed(2)} MB`;
    }

    function getDisplayFileName(rawName, rawUrl, fallbackName = 'assignment.pdf') {
        let candidate = rawName ? String(rawName).trim() : '';
        if (!candidate && rawUrl) {
            try {
                const pathPart = String(rawUrl).split('?')[0].split('/').pop() || '';
                candidate = decodeURIComponent(pathPart);
            } catch {
                candidate = String(rawUrl).split('?')[0].split('/').pop() || '';
            }
        }
        candidate = candidate.replace(/^\d{10,16}[_-](?:[0-9a-f]{4,16}[_-])?/i, '');
        return candidate || fallbackName;
    }

    function isMobilePdfFallbackBrowser() {
        const ua = (navigator && navigator.userAgent) || '';
        const isMobileUA = /Android|iPhone|iPad|iPod|Mobile/i.test(ua);
        const isSmallCoarse = window.innerWidth <= 768 && window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
        return isMobileUA || isSmallCoarse;
    }

    function getMediaKind(fileName, url) {
        const val = String(url || '').trim().toLowerCase();
        const name = String(fileName || '').trim().toLowerCase();
        if (/^data:image\/(png|jpeg|jpg|webp);base64,/i.test(val) || /\.(png|jpe?g|webp)(\?.*)?$/i.test(val) || /\.(png|jpe?g|webp)$/i.test(name)) {
            return 'image';
        }
        return 'pdf';
    }

    function getAssClientSessionId() {
        try {
            let sid = sessionStorage.getItem('ass_client_session_id');
            if (!sid) {
                sid = `s_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
                sessionStorage.setItem('ass_client_session_id', sid);
            }
            return sid;
        } catch {
            return 's_fallback';
        }
    }
    // ---------------------------------------------------------
    // 1. Theme Management (Dark / Light Mode)
    // ---------------------------------------------------------
    const themeToggleBtn = document.getElementById('themeToggleBtn');

    function safeLocalStorageSetItem(key, value) {
        try {
            localStorage.setItem(key, value);
        } catch (error) {
            if (error.name === 'QuotaExceededError' || error.code === 22 || error.code === 1014 || error.number === -2147024882) {
                const msg = 'Storage is full (QuotaExceededError)! Unable to save data locally. Please free up space or restore cloud connection.';
                if (typeof showToast === 'function') {
                    showToast(msg, true);
                } else if (typeof window.showToast === 'function') {
                    window.showToast(msg, true);
                } else {
                    alert(msg);
                }
            } else {
                console.error('localStorage.setItem error:', error);
            }
        }
    }

    function initTheme() {
        const savedTheme = localStorage.getItem('theme') || 'light';
        applyTheme(savedTheme);
    }

    function applyTheme(theme) {
        if (theme === 'dark') {
            document.documentElement.setAttribute('data-theme', 'dark');
            document.body.setAttribute('data-theme', 'dark');
            safeLocalStorageSetItem('theme', 'dark');
            if (themeToggleBtn) {
                themeToggleBtn.setAttribute('aria-pressed', 'true');
                themeToggleBtn.innerHTML = '<i class="fa-solid fa-sun"></i> <span class="theme-btn-text">Light Mode</span>';
            }
        } else {
            document.documentElement.removeAttribute('data-theme');
            document.body.removeAttribute('data-theme');
            safeLocalStorageSetItem('theme', 'light');
            if (themeToggleBtn) {
                themeToggleBtn.setAttribute('aria-pressed', 'false');
                themeToggleBtn.innerHTML = '<i class="fa-solid fa-moon"></i> <span class="theme-btn-text">Dark Mode</span>';
            }
        }
    }

    // Event delegation for theme toggle
    document.body.addEventListener('click', (e) => {
        if (e.target.closest('#themeToggleBtn')) {
            const isDark = document.documentElement.getAttribute('data-theme') === 'dark' || document.body.getAttribute('data-theme') === 'dark';
            applyTheme(isDark ? 'light' : 'dark');
        }
    });

    initTheme();

    // ---------------------------------------------------------
    // 2. Dynamic Subject & Chapter Resolution (DB catalog v2)
    // ---------------------------------------------------------
    const urlParams = new URLSearchParams(window.location.search);
    const rawSubjectParam = (urlParams.get('subject') || '').trim();
    let subjectKey = rawSubjectParam;

    function resolveAssignmentSubject() {
        if (!rawSubjectParam) return null;
        let matched = null;
        if (typeof window.findCatalogSubject === 'function') {
            matched = window.findCatalogSubject(rawSubjectParam);
        } else if (typeof subjectsData !== 'undefined') {
            matched = subjectsData[rawSubjectParam] || Object.values(subjectsData).find(s => s && s.id && s.id.toLowerCase() === rawSubjectParam.toLowerCase());
        }
        if (!matched) return null;
        subjectKey = matched.id || matched.slug || rawSubjectParam;
        return {
            id: subjectKey,
            title: matched.title,
            semester: matched.semester || 'Semester 2',
            subtitle: `${matched.semester || 'Semester 2'} • Course Assignments & Answer Keys`,
            comingSoon: Boolean(matched.comingSoon),
            resources: (matched.resources && typeof matched.resources === 'object') ? matched.resources : { notes: true, qb: true, assignments: true },
            chapters: Array.isArray(matched.chapters) ? matched.chapters : [],
            assignments: []
        };
    }

    let currentSubject = resolveAssignmentSubject() || {
        id: '',
        title: 'Loading...',
        semester: '',
        subtitle: 'Engineering Notes Hub',
        comingSoon: false,
        resources: { notes: true, qb: true, assignments: true },
        chapters: [],
        assignments: []
    };
    let isSubjectNotFound = !rawSubjectParam || !resolveAssignmentSubject();

    function isAssignmentsDisabledForPublic() {
        if (isAdminMode) return false;
        if (!currentSubject || !currentSubject.id) return false;
        const assEnabled = !currentSubject.resources || currentSubject.resources.assignments !== false;
        return Boolean(currentSubject.comingSoon || !assEnabled);
    }

    function syncPublicDisabledSections() {
        const blocked = isAssignmentsDisabledForPublic();
        const searchRow = document.querySelector('.header-search-row');
        const chapterSection = document.getElementById('chapterNavSection');
        const switcherSection = document.querySelector('.view-switcher-section');
        if (searchRow) searchRow.style.display = blocked ? 'none' : '';
        if (chapterSection) chapterSection.style.display = (blocked || subjectChapters.length === 0) ? 'none' : '';
        if (switcherSection) switcherSection.style.display = blocked ? 'none' : '';
    }

    let subjectChapters = currentSubject.chapters || [];

    // Active Chapter Filter State ('all' or specific chapter id)
    let activeChapterId = 'all';

    // ---------------------------------------------------------
    // 4. Update Header Elements & Navigation Links
    // ---------------------------------------------------------
    const subjectTitleEl = document.getElementById('subjectTitle');
    const subjectSubtitleEl = document.getElementById('subjectSubtitle');
    const assignmentsBreadcrumb = document.getElementById('assignmentsBreadcrumb');
    const notesNavBtn = document.getElementById('notesNavBtn');
    const qbNavBtn = document.getElementById('qbNavBtn');
    const assNavBtn = document.getElementById('assNavBtn');

    function renderAssignmentsBreadcrumb() {
        if (!assignmentsBreadcrumb) return;
        const homeHref = typeof NavigationManager !== 'undefined' ? NavigationManager.getHomeUrl() : '../';
        if (isSubjectNotFound) {
            assignmentsBreadcrumb.innerHTML = `<a href="${escapeHtml(homeHref)}">Home</a> <span>/</span> <span>Assignments</span>`;
            return;
        }
        const semPart = currentSubject.semester ? `<span>${escapeHtml(currentSubject.semester)}</span> <span>/</span>` : '';
        assignmentsBreadcrumb.innerHTML = `
            <a href="${escapeHtml(homeHref)}">Home</a> <span>/</span>
            ${semPart}
            <span>${escapeHtml(currentSubject.title)}</span> <span>/</span>
            <strong>Assignments</strong>
        `;
    }

    if (subjectTitleEl) subjectTitleEl.textContent = currentSubject.title;
    if (subjectSubtitleEl) subjectSubtitleEl.textContent = currentSubject.subtitle;
    renderAssignmentsBreadcrumb();
    if (typeof NavigationManager !== 'undefined' && subjectKey) {
        NavigationManager.connectHeaderTabs(subjectKey, 'assignments');
    } else if (subjectKey) {
        if (notesNavBtn) notesNavBtn.href = `../notes/viewer.html?subject=${encodeURIComponent(subjectKey)}&type=notes`;
        if (qbNavBtn) qbNavBtn.href = `../question_bank/viewer.html?subject=${encodeURIComponent(subjectKey)}&type=qb`;
        if (assNavBtn) assNavBtn.href = `assignments.html?subject=${encodeURIComponent(subjectKey)}`;
    }

    document.title = `${currentSubject.title} - Assignments | Engineering Notes Hub`;

    // ---------------------------------------------------------
    // 5. Admin Mode State & Authentication
    // ---------------------------------------------------------
    // 5. Admin & User Auth State & Modal Management
    // ---------------------------------------------------------
    const openUploadModalBtn = document.getElementById('openUploadModalBtn');
    const adminUploadPortalSection = document.getElementById('adminUploadPortalSection');

    function checkIsAdmin() {
        if (typeof window.checkIsAdmin === 'function') {
            return window.checkIsAdmin();
        }
        return window.authService ? window.authService.isAdmin() : false;
    }

    function requireAdmin(actionName) {
        if (typeof window.requireAdmin === 'function') {
            return window.requireAdmin(actionName);
        }
        if (!checkIsAdmin()) {
            const msg = actionName ? `Admin access required to ${actionName}.` : "Admin access required.";
            if (typeof showToast === 'function') showToast(msg, true);
            else if (typeof window.showToast === 'function') window.showToast(msg, true);
            else alert(msg);
            return false;
        }
        return true;
    }

    let isAdminMode = checkIsAdmin();

    // ---------------------------------------------------------
    // 6. OOP StorageManager & AssignmentManager Classes
    // ---------------------------------------------------------
    class StorageManager {
        static extractPath(urlOrPath) {
            if (!urlOrPath) return null;
            if (urlOrPath.includes('/academic-files/')) {
                const parts = urlOrPath.split('/academic-files/');
                return decodeURIComponent(parts[1]);
            }
            if (urlOrPath.startsWith('assignments/')) {
                return urlOrPath;
            }
            return null;
        }

        static async removeFile(urlOrPath) {
            if (typeof window.requireAdmin === 'function' ? !window.requireAdmin('delete files') : !checkIsAdmin()) {
                return;
            }
            const path = StorageManager.extractPath(urlOrPath);
            if (!path) return;
            try {
                const token = window.authService ? window.authService.getToken() : localStorage.getItem('enh_auth_token');
                const apiUrl = typeof window.getApiUrl === 'function' ? window.getApiUrl('/api/assignments/delete-file') : '/api/assignments/delete-file';
                const res = await fetch(apiUrl, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'Authorization': 'Bearer ' + (token || '')
                    },
                    body: JSON.stringify({ path })
                });
                if (!res.ok) {
                    const errJson = await res.json().catch(() => ({ message: 'Storage file deletion failed' }));
                    console.warn('Storage file deletion API failed:', res.status, errJson.message || '');
                }
            } catch (e) {
                console.warn('Storage file deletion error:', path, e);
            }
        }

        static fileToDataUrl(file) {
            return new Promise((resolve, reject) => {
                const reader = new FileReader();
                reader.onload = () => resolve(reader.result);
                reader.onerror = reject;
                reader.readAsDataURL(file);
            });
        }

        static async uploadWithFallback(bucket, path, file) {
            if (typeof window.requireAdmin === 'function' ? !window.requireAdmin('upload files') : !checkIsAdmin()) {
                throw new Error('Admin access required for file upload.');
            }
            const formData = new FormData();
            formData.append('path', path);
            formData.append('file', file);
            const token = window.authService ? window.authService.getToken() : localStorage.getItem('enh_auth_token');

            const apiUrl = typeof window.getApiUrl === 'function' ? window.getApiUrl('/api/assignments/upload') : '/api/assignments/upload';
            const res = await fetch(apiUrl, {
                method: 'POST',
                headers: {
                    'Authorization': 'Bearer ' + (token || '')
                },
                body: formData
            });

            if (res.ok) {
                const resJson = await res.json();
                if (resJson.publicUrl) return resJson.publicUrl;
            }

            const errJson = await res.json().catch(() => null);
            throw new Error((errJson && errJson.message) || `Upload failed (HTTP ${res.status})`);
        }
    }

    class AssignmentManager {
        constructor(subjectKey) {
            this.subjectKey = subjectKey;
            this.dbAssignments = [];
        }

        getSubjectKeys() {
            const keys = new Set([this.subjectKey, rawSubjectParam].filter(Boolean));
            const matched = typeof window.findCatalogSubject === 'function' ? window.findCatalogSubject(this.subjectKey || rawSubjectParam) : null;
            if (matched) {
                if (matched.id) keys.add(matched.id);
                if (matched.slug) keys.add(matched.slug);
                if (matched.code) keys.add(matched.code.toLowerCase());
                if (Array.isArray(matched.aliases)) {
                    matched.aliases.forEach(a => { if (a) keys.add(String(a).toLowerCase()); });
                }
            }
            return Array.from(keys);
        }

        getCombinedAssignments() {
            return Array.isArray(this.dbAssignments) ? this.dbAssignments : [];
        }

        async fetchAssignments() {
            const normalizeAssRecord = (item) => {
                if (!item || !item.id) return null;
                return {
                    id: item.id,
                    subject_key: item.subject_key || item.subjectKey || this.subjectKey,
                    chapterId: item.chapterId || item.chapter_id,
                    chapter_id: item.chapter_id || item.chapterId,
                    unit: item.unit,
                    chapterTitle: item.chapterTitle || item.chapter_title,
                    chapter_title: item.chapter_title || item.chapterTitle,
                    num: item.num,
                    title: item.title,
                    questionFile: item.questionFile || item.question_file || '',
                    answerFile: item.answerFile || item.answer_file || '',
                    questionDataUrl: item.questionDataUrl || item.question_data_url || '',
                    answerDataUrl: item.answerDataUrl || item.answer_data_url || '',
                    views: item.views || 1,
                    downloads: item.downloads || 0,
                    isCustom: item.isCustom !== undefined ? item.isCustom : item.is_custom,
                    comments: item.comments || [],
                    questionPreview: item.questionPreview || item.question_preview || '',
                    answerPreview: item.answerPreview || item.answer_preview || '',
                    order: item.order
                };
            };

            const catalogItems = typeof window.getCatalogAssignments === 'function'
                ? window.getCatalogAssignments(this.subjectKey || rawSubjectParam)
                : [];
            const combinedMap = new Map();
            (Array.isArray(catalogItems) ? catalogItems : []).forEach(item => {
                const norm = normalizeAssRecord(item);
                if (norm) combinedMap.set(norm.id, norm);
            });

            const hasLocalDraft = window.supabaseRealtime && typeof window.supabaseRealtime.isLocalDraftDirty === 'function'
                ? window.supabaseRealtime.isLocalDraftDirty()
                : (localStorage.getItem('hasUnpublishedChanges') === 'true');

            if (window.supabaseClient && !hasLocalDraft) {
                try {
                    const keysToQuery = this.getSubjectKeys();
                    if (keysToQuery.length > 0) {
                        const { data, error } = await window.supabaseClient
                            .from('assignments')
                            .select('*')
                            .in('subject_key', keysToQuery);

                        if (!error && Array.isArray(data)) {
                            data.forEach(row => {
                                const norm = normalizeAssRecord(row);
                                if (norm) combinedMap.set(norm.id, norm);
                            });
                        }
                    }
                } catch (e) {
                    console.warn('Supabase assignments table fetch notice:', e);
                }
            }

            this.dbAssignments = Array.from(combinedMap.values());
            await Promise.all([
                syncServerAssignmentMetrics(this.dbAssignments),
                syncServerAssignmentComments(this.dbAssignments)
            ]);
            return this.dbAssignments;
        }

        saveLocalCache() {
            // Draft catalog stored cleanly in enh_catalog_v2_cache
        }

        async publishAssignment(params) {
            if (!requireAdmin('save assignments')) return null;
            const { targetSubjectKey, targetChapterId, targetChObj, assNum, assTitle, qFile, aFile, qNotes, aNotes } = params;

            const qStoragePath = `assignments/${targetSubjectKey}/${targetChapterId}/questions/${Date.now()}_${qFile.name.replace(/[^a-zA-Z0-9.\-_]/g, '_')}`;
            const qDataUrl = await StorageManager.uploadWithFallback('academic-files', qStoragePath, qFile);

            let aDataUrl = '';
            let aFileName = '';
            let aPreviewHtml = `
                <div class="pdf-doc-view" style="text-align:center; padding:1.5rem 1rem;">
                    <i class="fa-solid fa-hourglass-half" style="font-size:2rem; color:#f59e0b; margin-bottom:0.5rem;"></i>
                    <div class="pdf-doc-title" style="color:#f1f5f9; font-weight:600;">Solution Document Coming Soon</div>
                    <p style="font-size:0.85rem; color:#94a3b8; margin-top:4px;">${escapeHtml(aNotes || 'Solution PDF will be uploaded soon.')}</p>
                </div>
            `;

            if (aFile) {
                aFileName = aFile.name;
                const aStoragePath = `assignments/${targetSubjectKey}/${targetChapterId}/solutions/${Date.now()}_${aFile.name.replace(/[^a-zA-Z0-9.\-_]/g, '_')}`;
                aDataUrl = await StorageManager.uploadWithFallback('academic-files', aStoragePath, aFile);
                aPreviewHtml = `
                    <div class="pdf-doc-view">
                        <div class="pdf-doc-title"><i class="fa-solid fa-file-pdf" style="color:#16a34a"></i> ${escapeHtml(aFile.name)}</div>
                        <p>${escapeHtml(aNotes || 'Uploaded PDF Solution Document. Click Download below to get full PDF file.')}</p>
                        <div class="pdf-doc-meta" style="margin-top:8px;">File size: ${formatFileSize(aFile.size)} • PDF Document</div>
                    </div>
                `;
            }

            const safeAnswerFile = aFileName || '';
            const safeAnswerDataUrl = aDataUrl || '';
            const safeQuestionDataUrl = qDataUrl || '';

            const newAssId = `custom_ass_${Date.now()}`;
            const newAssignment = {
                id: newAssId,
                subject_key: targetSubjectKey,
                chapterId: targetChapterId,
                chapter_id: targetChapterId,
                unit: targetChObj ? (targetChObj.unit || 'Unit 1') : 'Unit 1',
                chapterTitle: targetChObj ? (targetChObj.name || targetChObj.title) : 'Unit 1',
                chapter_title: targetChObj ? (targetChObj.name || targetChObj.title) : 'Unit 1',
                num: assNum,
                title: assTitle,
                questionFile: qFile.name,
                question_file: qFile.name,
                answerFile: safeAnswerFile,
                answer_file: safeAnswerFile,
                questionDataUrl: safeQuestionDataUrl,
                question_data_url: safeQuestionDataUrl,
                answerDataUrl: safeAnswerDataUrl,
                answer_data_url: safeAnswerDataUrl,
                views: 1,
                downloads: 0,
                isCustom: true,
                is_custom: true,
                comments: [],
                questionPreview: `
                    <div class="pdf-doc-view">
                        <div class="pdf-doc-title"><i class="fa-solid fa-file-pdf" style="color:#0284c7"></i> ${escapeHtml(qFile.name)}</div>
                        <p>${escapeHtml(qNotes || 'Uploaded PDF Question Document. Click Download below to get full PDF file.')}</p>
                        <div class="pdf-doc-meta" style="margin-top:8px;">File size: ${formatFileSize(qFile.size)} • PDF Document</div>
                    </div>
                `,
                answerPreview: aPreviewHtml
            };
            newAssignment.question_preview = newAssignment.questionPreview;
            newAssignment.answer_preview = newAssignment.answerPreview;

            if (window.catalogDraft && typeof window.catalogDraft.upsertAssignment === 'function') {
                window.catalogDraft.upsertAssignment(newAssignment);
            }

            this.dbAssignments.unshift(newAssignment);
            this.saveLocalCache();
            return newAssignment;
        }

        async updatePanelPdf(assId, targetChapterId, file, slot = 'solution') {
            const isQuestion = normalizeCommentSlot(slot) === 'question';
            if (!requireAdmin(isQuestion ? 'update assignment question' : 'update assignment solution')) return;
            const targetItem = this.dbAssignments.find(a => a.id === assId);
            if (!targetItem) return;

            const folderSlot = isQuestion ? 'questions' : 'solutions';
            const iconColor = isQuestion ? '#0284c7' : '#16a34a';
            const docLabel = isQuestion ? 'Question' : 'Solution';
            const safeName = file.name.replace(/[^a-zA-Z0-9.\-_]/g, '_');
            const storagePath = `assignments/${this.subjectKey}/${targetChapterId}/${folderSlot}/${Date.now()}_${safeName}`;
            const newUrl = await StorageManager.uploadWithFallback('academic-files', storagePath, file);

            const newPreview = `
                <div class="pdf-doc-view">
                    <div class="pdf-doc-title"><i class="fa-solid fa-file-pdf" style="color:${iconColor}"></i> ${escapeHtml(file.name)}</div>
                    <p>Uploaded PDF ${docLabel} Document. Click Download below or Full View to inspect.</p>
                    <div class="pdf-doc-meta" style="margin-top:8px;">File size: ${formatFileSize(file.size)} • PDF Document</div>
                </div>
            `;

            if (isQuestion) {
                targetItem.questionFile = file.name;
                targetItem.question_file = file.name;
                targetItem.questionDataUrl = newUrl;
                targetItem.question_data_url = newUrl;
                targetItem.questionPreview = newPreview;
                targetItem.question_preview = newPreview;
            } else {
                targetItem.answerFile = file.name;
                targetItem.answer_file = file.name;
                targetItem.answerDataUrl = newUrl;
                targetItem.answer_data_url = newUrl;
                targetItem.answerPreview = newPreview;
                targetItem.answer_preview = newPreview;
            }

            if (window.catalogDraft && typeof window.catalogDraft.upsertAssignment === 'function') {
                window.catalogDraft.upsertAssignment({ ...targetItem, subject_key: targetItem.subject_key || this.subjectKey });
            }
            this.saveLocalCache();
        }

        async updateSolution(assId, targetChapterId, aFile) {
            return this.updatePanelPdf(assId, targetChapterId, aFile, 'solution');
        }

        deleteAssignment(assId) {
            if (!requireAdmin('delete assignments')) return;
            if (window.catalogDraft && typeof window.catalogDraft.deleteAssignment === 'function') {
                window.catalogDraft.deleteAssignment(assId);
            }
            this.dbAssignments = this.dbAssignments.filter(a => a.id !== assId);
            this.saveLocalCache();
        }

        async editAssignment(params) {
            if (!requireAdmin('edit assignments')) return null;
            const { assId, targetSubjectKey, targetChapterId, targetChObj, assNum, assTitle, qFile, aFile, qNotes, aNotes } = params;
            const existing = this.dbAssignments.find(a => a.id === assId);
            if (!existing) throw new Error('Assignment not found.');

            let nextQFile = existing.questionFile || '';
            let nextQDataUrl = existing.questionDataUrl || '';
            let nextQPreview = existing.questionPreview || '';

            if (qFile) {
                const qPath = `assignments/${targetSubjectKey}/${targetChapterId}/questions/${Date.now()}_${qFile.name.replace(/[^a-zA-Z0-9.\-_]/g, '_')}`;
                nextQDataUrl = await StorageManager.uploadWithFallback('academic-files', qPath, qFile);
                nextQFile = qFile.name;
                nextQPreview = `
                    <div class="pdf-doc-view">
                        <div class="pdf-doc-title"><i class="fa-solid fa-file-pdf" style="color:#0284c7"></i> ${escapeHtml(qFile.name)}</div>
                        <p>${escapeHtml(qNotes || 'Uploaded PDF Question Document. Click Download below to get full PDF file.')}</p>
                        <div class="pdf-doc-meta" style="margin-top:8px;">File size: ${formatFileSize(qFile.size)} • PDF Document</div>
                    </div>
                `;
            } else if (qNotes) {
                nextQPreview = `
                    <div class="pdf-doc-view">
                        <div class="pdf-doc-title"><i class="fa-solid fa-file-pdf" style="color:#0284c7"></i> ${escapeHtml(nextQFile || assTitle)}</div>
                        <p>${escapeHtml(qNotes)}</p>
                    </div>
                `;
            }

            let nextAFile = existing.answerFile || '';
            let nextADataUrl = existing.answerDataUrl || '';
            let nextAPreview = existing.answerPreview || '';

            if (aFile) {
                const aPath = `assignments/${targetSubjectKey}/${targetChapterId}/solutions/${Date.now()}_${aFile.name.replace(/[^a-zA-Z0-9.\-_]/g, '_')}`;
                nextADataUrl = await StorageManager.uploadWithFallback('academic-files', aPath, aFile);
                nextAFile = aFile.name;
                nextAPreview = `
                    <div class="pdf-doc-view">
                        <div class="pdf-doc-title"><i class="fa-solid fa-file-pdf" style="color:#16a34a"></i> ${escapeHtml(aFile.name)}</div>
                        <p>${escapeHtml(aNotes || 'Uploaded PDF Solution Document. Click Download below to get full PDF file.')}</p>
                        <div class="pdf-doc-meta" style="margin-top:8px;">File size: ${formatFileSize(aFile.size)} • PDF Document</div>
                    </div>
                `;
            } else if (aNotes) {
                nextAPreview = nextAFile
                    ? `<div class="pdf-doc-view"><div class="pdf-doc-title"><i class="fa-solid fa-file-pdf" style="color:#16a34a"></i> ${escapeHtml(nextAFile)}</div><p>${escapeHtml(aNotes)}</p></div>`
                    : `<div class="pdf-doc-view" style="text-align:center; padding:1.5rem 1rem;"><i class="fa-solid fa-hourglass-half" style="font-size:2rem; color:#f59e0b; margin-bottom:0.5rem;"></i><div class="pdf-doc-title" style="color:#f1f5f9; font-weight:600;">Solution Document Coming Soon</div><p style="font-size:0.85rem; color:#94a3b8; margin-top:4px;">${escapeHtml(aNotes)}</p></div>`;
            }

            const updatedUnit = targetChObj ? (targetChObj.unit || 'Unit 1') : (existing.unit || 'Unit 1');
            const updatedChapterTitle = targetChObj ? (targetChObj.name || targetChObj.title) : (existing.chapterTitle || 'Unit 1');

            Object.assign(existing, {
                subject_key: targetSubjectKey,
                chapterId: targetChapterId,
                chapter_id: targetChapterId,
                unit: updatedUnit,
                chapterTitle: updatedChapterTitle,
                chapter_title: updatedChapterTitle,
                num: assNum,
                title: assTitle,
                questionFile: nextQFile,
                question_file: nextQFile,
                answerFile: nextAFile,
                answer_file: nextAFile,
                questionDataUrl: nextQDataUrl,
                question_data_url: nextQDataUrl,
                answerDataUrl: nextADataUrl,
                answer_data_url: nextADataUrl,
                questionPreview: nextQPreview,
                question_preview: nextQPreview,
                answerPreview: nextAPreview,
                answer_preview: nextAPreview
            });

            if (window.catalogDraft && typeof window.catalogDraft.upsertAssignment === 'function') {
                window.catalogDraft.upsertAssignment(existing);
            }
            return existing;
        }

        reorderAssignments(orderedIds) {
            if (!requireAdmin('reorder assignments')) return false;
            if (window.catalogDraft && typeof window.catalogDraft.reorderAssignments === 'function') {
                const res = window.catalogDraft.reorderAssignments({
                    subjectKey: this.subjectKey,
                    orderedIds
                });
                if (!res.ok) {
                    if (typeof showToast === 'function') showToast(res.message || 'Failed to reorder assignments.', true);
                    return false;
                }
                const rank = new Map(orderedIds.map((id, i) => [id, i]));
                this.dbAssignments.sort((a, b) => (rank.get(a.id) ?? 9999) - (rank.get(b.id) ?? 9999));
                return true;
            }
            return false;
        }
    }

    const assignmentService = new AssignmentManager(subjectKey);

    async function fetchAssignments() {
        return await assignmentService.fetchAssignments();
    }

    function getCombinedAssignments(sKey) {
        return assignmentService.getCombinedAssignments(sKey);
    }

    // ---------------------------------------------------------
    // 7. Render Visible Chapter Navigation Pills
    // ---------------------------------------------------------
    const chapterNavSection = document.getElementById('chapterNavSection');
    const chapterNavPills = document.getElementById('chapterNavPills');

    function renderChapterNav() {
        if (!chapterNavPills) return;
        chapterNavPills.innerHTML = '';

        // Hide unit bar completely when the subject has no defined units
        if (!Array.isArray(subjectChapters) || subjectChapters.length === 0 || isAssignmentsDisabledForPublic()) {
            if (chapterNavSection) chapterNavSection.style.display = 'none';
            return;
        }
        if (chapterNavSection) chapterNavSection.style.display = '';

        const allAssignments = getCombinedAssignments(subjectKey);

        // 'All' Inline Unit Pill
        const allPill = document.createElement('button');
        allPill.type = 'button';
        allPill.className = `chapter-pill ${activeChapterId === 'all' ? 'active' : ''}`;
        allPill.innerHTML = `
            <span class="chapter-pill-title">All</span>
            <span class="chapter-pill-badge">${allAssignments.length}</span>
        `;
        allPill.addEventListener('click', () => {
            activeChapterId = 'all';
            renderChapterNav();
            renderAssignments();
            updateUploadChapterDropdown();
        });
        chapterNavPills.appendChild(allPill);

        // Individual Unit Pills
        subjectChapters.forEach((ch, idx) => {
            const count = allAssignments.filter(a => a && (a.chapterId === ch.id || a.unit === ch.unit || a.chapterTitle === ch.title)).length;
            const pill = document.createElement('button');
            pill.type = 'button';
            pill.className = `chapter-pill ${activeChapterId === ch.id ? 'active' : ''}`;

            const fullTitle = ch.title || (ch.name ? `${ch.unit || `Unit ${idx + 1}`}: ${ch.name}` : `Unit ${idx + 1}`);
            const shortLabel = ch.unit || `Unit ${idx + 1}`;

            pill.title = fullTitle;
            pill.innerHTML = `
                <span class="chapter-pill-title">${escapeHtml(shortLabel)}</span>
                <span class="chapter-pill-badge">${count}</span>
            `;

            pill.addEventListener('click', () => {
                activeChapterId = ch.id;
                renderChapterNav();
                renderAssignments();
                updateUploadChapterDropdown();
            });

            chapterNavPills.appendChild(pill);
        });
    }

    // ---------------------------------------------------------
    // 8. Update Admin Upload Section UI
    // ---------------------------------------------------------
    function updateAdminUI() {
        isAdminMode = checkIsAdmin();
        if (openUploadModalBtn) {
            openUploadModalBtn.style.display = isAdminMode ? 'inline-flex' : 'none';
        }
        const publishStateBtn = document.getElementById('publishStateBtn');
        if (publishStateBtn) {
            publishStateBtn.style.display = isAdminMode ? 'inline-flex' : 'none';
            if (typeof window.updateUnpublishedBanner === 'function') {
                window.updateUnpublishedBanner();
            }
        }
        if (typeof NavigationManager !== 'undefined' && subjectKey) {
            NavigationManager.connectHeaderTabs(subjectKey, 'assignments');
        }

        renderAdminUploadSection();
        renderChapterNav();
        renderAssignments(searchInput ? searchInput.value : '');
        updateUploadChapterDropdown();
    }

    const publishStateBtn = document.getElementById('publishStateBtn');
    if (publishStateBtn) {
        publishStateBtn.addEventListener('click', async () => {
            if (!requireAdmin('publish changes')) return;
            publishStateBtn.disabled = true;
            const origHtml = publishStateBtn.innerHTML;
            publishStateBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> <span>Publishing...</span>';
            showToast('Publishing draft changes live...');
            try {
                const success = window.supabaseRealtime && typeof window.supabaseRealtime.pushAndBroadcast === 'function'
                    ? await window.supabaseRealtime.pushAndBroadcast()
                    : false;
                if (success) {
                    await refreshAssignmentsFromCatalog();
                    renderAdminUploadSection();
                    showToast('Published all changes live to all devices!');
                } else {
                    const lastErr = window.supabaseRealtime && typeof window.supabaseRealtime.getLastPublishError === 'function'
                        ? window.supabaseRealtime.getLastPublishError()
                        : null;
                    if (lastErr && lastErr.reloaded) {
                        await refreshAssignmentsFromCatalog();
                        renderAdminUploadSection();
                    }
                    showToast((lastErr && lastErr.message) || 'Publish failed: Draft kept safely locally — retry anytime.', true);
                }
            } catch (err) {
                showToast('Publish failed: ' + (err.message || 'Draft kept locally — click Publish to retry.'), true);
            } finally {
                publishStateBtn.disabled = false;
                publishStateBtn.innerHTML = origHtml;
                if (typeof window.updateUnpublishedBanner === 'function') {
                    window.updateUnpublishedBanner();
                }
            }
        });
    }

    function renderAdminUploadSection() {
        if (!adminUploadPortalSection) return;
        if (!isAdminMode) {
            adminUploadPortalSection.style.display = 'none';
            adminUploadPortalSection.innerHTML = '';
            return;
        }

        const rawSubj = typeof window.findCatalogSubject === 'function' ? window.findCatalogSubject(subjectKey) : null;
        const assResFlag = !rawSubj || !rawSubj.resources || rawSubj.resources.assignments !== false;
        const isPublicVisible = Boolean(rawSubj && !rawSubj.comingSoon && assResFlag);

        adminUploadPortalSection.style.display = 'flex';
        adminUploadPortalSection.innerHTML = `
            <div class="admin-ass-status-group">
                <span class="admin-vis-pill ${isPublicVisible ? 'is-live' : 'is-soon'}" id="assVisibilityPill">
                    <i class="fa-solid ${isPublicVisible ? 'fa-eye' : 'fa-eye-slash'}"></i>
                    ${isPublicVisible ? 'Assignments: Live to Public' : 'Assignments: Coming Soon to Public (Admin Manage)'}
                </span>
                <button type="button" class="ass-admin-mini-btn" id="toggleAssVisibilityBtn">
                    <i class="fa-solid ${isPublicVisible ? 'fa-lock' : 'fa-globe'}"></i>
                    ${isPublicVisible ? 'Set Coming Soon' : 'Publish Live to Public'}
                </button>
            </div>
            <div class="admin-ass-actions-group">
                <button type="button" class="ass-admin-mini-btn" id="inlineManageUnitsBtn">
                    <i class="fa-solid fa-folder-tree"></i> Manage Units (${subjectChapters.length})
                </button>
                <button type="button" class="action-btn primary-btn" id="inlineAddAssignmentBtn" style="padding: 8px 14px; font-size: 0.84rem;">
                    <i class="fa-solid fa-plus"></i> Add Assignment
                </button>
            </div>
        `;

        const inlineAddBtn = document.getElementById('inlineAddAssignmentBtn');
        if (inlineAddBtn) {
            inlineAddBtn.addEventListener('click', () => openUploadModalForAdd());
        }

        const inlineUnitsBtn = document.getElementById('inlineManageUnitsBtn');
        if (inlineUnitsBtn) {
            inlineUnitsBtn.addEventListener('click', () => openAssUnitManagerModal());
        }

        const visBtn = document.getElementById('toggleAssVisibilityBtn');
        if (visBtn && rawSubj) {
            visBtn.addEventListener('click', () => {
                if (!requireAdmin('change assignment visibility')) return;
                if (!window.catalogDraft || typeof window.catalogDraft.saveSubject !== 'function') {
                    showToast('Catalog draft store unavailable.', true);
                    return;
                }
                const nextEnable = !isPublicVisible;
                const currentRes = (rawSubj.resources && typeof rawSubj.resources === 'object')
                    ? rawSubj.resources
                    : { notes: true, qb: true, assignments: true };
                const payload = {
                    ...rawSubj,
                    comingSoon: nextEnable ? false : Boolean(rawSubj.comingSoon),
                    resources: {
                        notes: currentRes.notes !== false,
                        qb: currentRes.qb !== false,
                        assignments: nextEnable
                    }
                };
                const res = window.catalogDraft.saveSubject(payload, rawSubj.id);
                if (res.ok) {
                    showToast(nextEnable
                        ? 'Assignments set Live in Draft — click Publish Draft to go live.'
                        : 'Assignments set Coming Soon in Draft — click Publish Draft to go live.');
                    refreshAssignmentsFromCatalog().catch(() => {});
                    renderAdminUploadSection();
                } else {
                    showToast(res.message || 'Failed to update visibility.', true);
                }
            });
        }
    }

    function syncGetUnitMod(sKey, itemId, unitName, idx) {
        if (!sKey) return null;
        const norm = sKey.toLowerCase();
        const alias = norm === 'math' ? 'maths' : (norm === 'coa' ? 'hardware' : norm);
        const keysToCheck = [
            `modified_units_${norm}`,
            `modified_units_${alias}`,
            `modified_items_${norm}_notes`,
            `modified_items_${alias}_notes`,
            `modified_items_${norm}_question_bank`,
            `modified_items_${alias}_question_bank`,
            `modified_items_${norm}_assignments`,
            `modified_items_${alias}_assignments`
        ];

        for (const k of keysToCheck) {
            try {
                const data = JSON.parse(localStorage.getItem(k));
                if (data && typeof data === 'object') {
                    if (itemId && data[itemId]) return data[itemId];
                    if (unitName && data[unitName]) return data[unitName];
                    if (idx !== undefined && idx !== null && data[`unit_idx_${idx}`]) return data[`unit_idx_${idx}`];
                }
            } catch (e) { }
        }
        return null;
    }

    function populateUploadSubjectSelect(selectedKey = null) {
        const subSelect = document.getElementById('uploadSubjectSelect');
        if (!subSelect) return;
        const subjects = typeof window.getAvailableSubjects === 'function' ? window.getAvailableSubjects() : [];
        subSelect.innerHTML = subjects.map(s => `<option value="${escapeHtml(s.id)}">${escapeHtml(s.title)}</option>`).join('');
        const target = selectedKey || subjectKey;
        if (target && subjects.some(s => s.id === target)) {
            subSelect.value = target;
        }
    }

    function updateUploadChapterDropdown(targetSubKey = null) {
        const modalSelect = document.getElementById('uploadChapterSelect');
        if (!modalSelect) return;

        const subSelect = document.getElementById('uploadSubjectSelect');
        const rawKey = targetSubKey || (subSelect ? subSelect.value : subjectKey) || '';
        const matched = typeof window.findCatalogSubject === 'function' ? window.findCatalogSubject(rawKey) : null;
        const chaptersToUse = matched && Array.isArray(matched.chapters) ? matched.chapters : (subjectChapters || []);

        if (chaptersToUse.length === 0) {
            modalSelect.innerHTML = '<option value="unit-1">Unit 1</option>';
            return;
        }

        modalSelect.innerHTML = chaptersToUse.map((ch, idx) => {
            const val = ch.id || ch.unit || `unit-${idx + 1}`;
            const titleToUse = ch.title || ((ch.unit ? `${ch.unit}: ` : '') + (ch.name || `Unit ${idx + 1}`));
            return `<option value="${escapeHtml(val)}">${escapeHtml(titleToUse)}</option>`;
        }).join('');
    }

    const uploadSubjectSelect = document.getElementById('uploadSubjectSelect');
    if (uploadSubjectSelect) {
        uploadSubjectSelect.addEventListener('change', (e) => {
            updateUploadChapterDropdown(e.target.value);
        });
    }

    populateUploadSubjectSelect();
    updateUploadChapterDropdown();

    function attachInPageUploadListeners() {
        const inpageForm = document.getElementById('inPageAdminUploadForm');
        const qInput = document.getElementById('inpageUploadQPdf');
        const aInput = document.getElementById('inpageUploadAPdf');
        const qNameDisplay = document.getElementById('inpageQPdfName');
        const aNameDisplay = document.getElementById('inpageAPdfName');

        if (qInput && qNameDisplay) {
            qInput.addEventListener('change', (e) => {
                if (e.target.files && e.target.files[0]) {
                    qNameDisplay.textContent = '📄 ' + e.target.files[0].name;
                }
            });
        }

        if (aInput && aNameDisplay) {
            aInput.addEventListener('change', (e) => {
                if (e.target.files && e.target.files[0]) {
                    aNameDisplay.textContent = '📄 ' + e.target.files[0].name;
                }
            });
        }

        if (inpageForm) {
            inpageForm.addEventListener('submit', async (e) => {
                e.preventDefault();
                if (!requireAdmin('upload assignments')) return;

                const targetChapterId = document.getElementById('inpageUploadChapter').value;
                const assNum = parseInt(document.getElementById('inpageUploadAssNum').value, 10);
                const assTitle = document.getElementById('inpageUploadAssTitle').value.trim();
                const qNotes = document.getElementById('inpageUploadQNotes').value.trim();
                const aNotes = document.getElementById('inpageUploadANotes').value.trim();

                const qFile = qInput.files[0];
                const aFile = aInput.files[0];

                if (!qFile || !aFile) {
                    showToast('Please select both Question PDF and Solution PDF files!');
                    return;
                }

                const submitBtn = inpageForm.querySelector('button[type="submit"]');
                const origHtml = submitBtn ? submitBtn.innerHTML : '';
                if (submitBtn) {
                    submitBtn.disabled = true;
                    submitBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Uploading...';
                }

                try {
                    showToast('Uploading and publishing assignment...');
                    const targetChObj = subjectChapters.find(c => c.id === targetChapterId) || subjectChapters[0];
                    await assignmentService.publishAssignment({
                        targetSubjectKey: subjectKey,
                        targetChapterId: targetChapterId,
                        targetChObj: targetChObj,
                        assNum: assNum,
                        assTitle: assTitle,
                        qFile: qFile,
                        aFile: aFile,
                        qNotes: qNotes,
                        aNotes: aNotes
                    });

                    inpageForm.reset();
                    if (qNameDisplay) qNameDisplay.textContent = 'Choose Question PDF file...';
                    if (aNameDisplay) aNameDisplay.textContent = 'Choose Solution PDF file...';

                    activeChapterId = targetChapterId;
                    renderChapterNav();
                    renderAssignments(searchInput ? searchInput.value : '');

                    showToast('Assignment saved in Draft under ' + (targetChObj ? targetChObj.unit || 'chapter' : 'chapter') + ' — click Publish Draft to go live.');
                } catch (err) {
                    console.error(err);
                    showToast('Error uploading files.', true);
                } finally {
                    if (submitBtn) {
                        submitBtn.disabled = false;
                        if (origHtml) submitBtn.innerHTML = origHtml;
                    }
                }
            });
        }
    }

    // ---------------------------------------------------------
    // 9. Persistent Server Counters & Comments Helper
    // ---------------------------------------------------------
    const serverMetricsCache = {};
    const serverCommentsCache = {};
    const metricInFlightMap = new Map();
    const downloadDebounceMap = new Map();
    let commentsSettingsState = (typeof window.getCatalogSettings === 'function' && window.getCatalogSettings().comments)
        ? { ...window.getCatalogSettings().comments }
        : {
            enabled: true,
            slowModeSeconds: 0,
            maxPerUserPerAssignmentPerDay: 5,
            holdForReview: false,
            hideExistingWhenOff: false
        };

    function normalizeCommentSlot(rawSlot) {
        const s = String(rawSlot || '').trim().toLowerCase();
        return (s === 'solution' || s === 'answer' || s === 'sol') ? 'solution' : 'question';
    }

    function syncSettingsFromCatalogState() {
        if (typeof window.getCatalogSettings === 'function') {
            const c = window.getCatalogSettings().comments;
            if (c && typeof c === 'object') {
                commentsSettingsState = { ...commentsSettingsState, ...c };
            }
        }
    }

    function normalizeCounterPair(viewsVal, downloadsVal, extra = null) {
        const v = Number(viewsVal);
        const d = Number(downloadsVal);
        const safeV = Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0;
        const safeD = Number.isFinite(d) && d >= 0 ? Math.floor(d) : 0;
        const src = (extra && typeof extra === 'object') ? extra : {};
        const qv = Number(src.questionViews);
        const qd = Number(src.questionDownloads);
        const sv = Number(src.solutionViews);
        const sd = Number(src.solutionDownloads);
        return {
            views: safeV,
            downloads: safeD,
            questionViews: Number.isFinite(qv) && qv >= 0 ? Math.floor(qv) : safeV,
            questionDownloads: Number.isFinite(qd) && qd >= 0 ? Math.floor(qd) : safeD,
            solutionViews: Number.isFinite(sv) && sv >= 0 ? Math.floor(sv) : 0,
            solutionDownloads: Number.isFinite(sd) && sd >= 0 ? Math.floor(sd) : 0
        };
    }

    function applyMetricCountsToDom(assId, counts) {
        if (!assId || !counts) return;
        const norm = normalizeCounterPair(counts.views, counts.downloads, counts);
        const qViewEl = document.getElementById(`view-count-q-${assId}`);
        if (qViewEl) qViewEl.innerHTML = `<i class="fa-regular fa-eye"></i> ${norm.questionViews} views`;
        const qDlEl = document.getElementById(`dl-count-q-${assId}`);
        if (qDlEl) qDlEl.innerHTML = `<i class="fa-solid fa-cloud-arrow-down"></i> ${norm.questionDownloads} downloads`;

        const aViewEl = document.getElementById(`view-count-a-${assId}`);
        if (aViewEl) aViewEl.innerHTML = `<i class="fa-regular fa-eye"></i> ${norm.solutionViews} views`;
        const aDlEl = document.getElementById(`dl-count-a-${assId}`);
        if (aDlEl) aDlEl.innerHTML = `<i class="fa-solid fa-cloud-arrow-down"></i> ${norm.solutionDownloads} downloads`;
    }

    async function syncServerAssignmentMetrics(assignmentsList = []) {
        const keys = assignmentService ? assignmentService.getSubjectKeys() : [subjectKey, rawSubjectParam].filter(Boolean);
        const query = keys.length > 0 ? `subject=${encodeURIComponent(keys.join(','))}&` : '';
        const apiUrl = typeof window.getApiUrl === 'function'
            ? window.getApiUrl(`/api/assignments/metrics?${query}t=${Date.now()}`)
            : `/api/assignments/metrics?${query}t=${Date.now()}`;
        try {
            const res = await fetch(apiUrl, { method: 'GET', cache: 'no-store' });
            if (res && res.ok) {
                const json = await res.json().catch(() => null);
                if (json && json.metrics && typeof json.metrics === 'object') {
                    Object.entries(json.metrics).forEach(([id, pair]) => {
                        if (!pair || typeof pair !== 'object') return;
                        serverMetricsCache[id] = normalizeCounterPair(pair.views, pair.downloads, pair);
                    });
                }
            }
        } catch (err) {
            // Fall back smoothly to catalog/DB metrics when offline
        }
        (Array.isArray(assignmentsList) ? assignmentsList : []).forEach((item) => {
            if (!item || !item.id) return;
            const cached = serverMetricsCache[item.id];
            if (cached) {
                item.views = Math.max(Number(item.views) || 0, cached.views);
                item.downloads = Math.max(Number(item.downloads) || 0, cached.downloads);
                item.questionViews = Math.max(Number(item.questionViews) || 0, cached.questionViews);
                item.questionDownloads = Math.max(Number(item.questionDownloads) || 0, cached.questionDownloads);
                item.solutionViews = Math.max(Number(item.solutionViews) || 0, cached.solutionViews);
                item.solutionDownloads = Math.max(Number(item.solutionDownloads) || 0, cached.solutionDownloads);
                serverMetricsCache[item.id] = normalizeCounterPair(item.views, item.downloads, item);
                saveStoredCounts(item.id, serverMetricsCache[item.id]);
            }
        });
    }

    async function trackAssignmentMetric(assId, metricType, slot = 'default') {
        if (!assId || (metricType !== 'view' && metricType !== 'download')) return null;
        const flightKey = `${assId}:${metricType}:${slot}`;
        if (metricInFlightMap.has(flightKey)) return metricInFlightMap.get(flightKey);

        const apiUrl = typeof window.getApiUrl === 'function'
            ? window.getApiUrl('/api/assignments/metric')
            : '/api/assignments/metric';

        const postMetricAttempt = async () => {
            const res = await fetch(apiUrl, {
                method: 'POST',
                cache: 'no-store',
                keepalive: true,
                headers: {
                    'Content-Type': 'application/json',
                    'X-Client-Session': getAssClientSessionId()
                },
                body: JSON.stringify({
                    id: assId,
                    metric: metricType,
                    slot,
                    sessionId: getAssClientSessionId()
                })
            });
            if (!res || !res.ok) {
                const status = res ? res.status : 0;
                const err = new Error(`Metric HTTP ${status}`);
                err.status = status;
                throw err;
            }
            return res.json().catch(() => null);
        };

        const promise = (async () => {
            try {
                let data = null;
                try {
                    data = await postMetricAttempt();
                } catch (firstErr) {
                    if (!firstErr || firstErr.status === 0 || firstErr.status >= 500) {
                        await new Promise(r => setTimeout(r, 400));
                        data = await postMetricAttempt();
                    } else {
                        throw firstErr;
                    }
                }
                if (data && data.success) {
                    const updated = normalizeCounterPair(data.views, data.downloads, data);
                    serverMetricsCache[assId] = updated;
                    saveStoredCounts(assId, updated);
                    const match = (assignmentService.getCombinedAssignments() || []).find(a => a && a.id === assId);
                    if (match) {
                        match.views = updated.views;
                        match.downloads = updated.downloads;
                        match.questionViews = updated.questionViews;
                        match.questionDownloads = updated.questionDownloads;
                        match.solutionViews = updated.solutionViews;
                        match.solutionDownloads = updated.solutionDownloads;
                    }
                    applyMetricCountsToDom(assId, updated);
                    return updated;
                }
            } catch (err) {
                if (metricType === 'view') {
                    try { sessionStorage.removeItem(`ass_metric_viewed_${assId}`); } catch {}
                }
            } finally {
                metricInFlightMap.delete(flightKey);
            }
            return null;
        })();

        metricInFlightMap.set(flightKey, promise);
        return promise;
    }

    async function syncServerAssignmentComments(assignmentsList = [], singleAssId = '') {
        syncSettingsFromCatalogState();
        const keys = assignmentService ? assignmentService.getSubjectKeys() : [subjectKey, rawSubjectParam].filter(Boolean);
        const queryParts = [];
        if (singleAssId) {
            queryParts.push(`id=${encodeURIComponent(singleAssId)}`);
        } else if (keys.length > 0) {
            queryParts.push(`subject=${encodeURIComponent(keys.join(','))}`);
        }
        queryParts.push(`t=${Date.now()}`);
        const apiUrl = typeof window.getApiUrl === 'function'
            ? window.getApiUrl(`/api/assignments/comments?${queryParts.join('&')}`)
            : `/api/assignments/comments?${queryParts.join('&')}`;
        try {
            const headers = {};
            const token = window.authService ? window.authService.getToken() : localStorage.getItem('enh_auth_token');
            if (token) headers['Authorization'] = 'Bearer ' + token;
            const res = await fetch(apiUrl, { method: 'GET', cache: 'no-store', headers });
            if (res && res.ok) {
                const json = await res.json().catch(() => null);
                if (json && json.settings && typeof json.settings === 'object') {
                    commentsSettingsState = { ...commentsSettingsState, ...json.settings };
                }
                if (json && json.commentsByAssignment && typeof json.commentsByAssignment === 'object') {
                    Object.entries(json.commentsByAssignment).forEach(([id, list]) => {
                        if (!Array.isArray(list)) return;
                        serverCommentsCache[id] = list;
                        saveStoredComments(id, list);
                    });
                }
            }
        } catch {
            // Fall back smoothly to catalog/localStorage when offline
        }
        (Array.isArray(assignmentsList) ? assignmentsList : []).forEach((item) => {
            if (!item || !item.id) return;
            if (Array.isArray(serverCommentsCache[item.id])) {
                item.comments = serverCommentsCache[item.id];
            } else if (Array.isArray(item.comments)) {
                serverCommentsCache[item.id] = item.comments;
            }
        });
    }

    function getStoredCounts(assId, defaultViews, defaultDownloads, itemObj = null) {
        if (serverMetricsCache[assId]) {
            return { ...serverMetricsCache[assId] };
        }
        if (Number.isFinite(Number(defaultViews)) || Number.isFinite(Number(defaultDownloads))) {
            return normalizeCounterPair(defaultViews ?? 0, defaultDownloads ?? 0, itemObj);
        }
        try {
            const stored = localStorage.getItem(`counts_${assId}`);
            if (stored) {
                const parsed = JSON.parse(stored);
                return normalizeCounterPair(parsed.views, parsed.downloads, parsed);
            }
        } catch {
            // Ignore malformed storage entry
        }
        return normalizeCounterPair(0, 0);
    }

    function saveStoredCounts(assId, counts) {
        safeLocalStorageSetItem(`counts_${assId}`, JSON.stringify(normalizeCounterPair(counts && counts.views, counts && counts.downloads, counts)));
    }

    function getStoredComments(assId, defaultComments) {
        if (Array.isArray(serverCommentsCache[assId])) {
            return serverCommentsCache[assId];
        }
        if (Array.isArray(defaultComments)) {
            return defaultComments;
        }
        try {
            const stored = localStorage.getItem(`comments_${assId}`);
            if (stored) {
                const parsed = JSON.parse(stored);
                return Array.isArray(parsed) ? parsed : [];
            }
        } catch {}
        return [];
    }

    function saveStoredComments(assId, comments) {
        safeLocalStorageSetItem(`comments_${assId}`, JSON.stringify(comments));
    }

    // ---------------------------------------------------------
    // 10. Render Assignments List
    // ---------------------------------------------------------
    const assignmentsContainer = document.getElementById('assignmentsList');
    let allowMetricViewTracking = false;

    async function triggerSafeDownload(safeUrl, fileName) {
        const cleanName = fileName || 'assignment.pdf';
        if (!safeUrl) return;
        if (/^(data:|blob:)/i.test(safeUrl)) {
            const link = document.createElement('a');
            link.href = safeUrl;
            link.download = cleanName;
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
            return;
        }
        try {
            const res = await fetch(safeUrl, { mode: 'cors' });
            if (res && res.ok) {
                const blob = await res.blob();
                const blobUrl = URL.createObjectURL(blob);
                const link = document.createElement('a');
                link.href = blobUrl;
                link.download = cleanName;
                document.body.appendChild(link);
                link.click();
                document.body.removeChild(link);
                setTimeout(() => URL.revokeObjectURL(blobUrl), 4000);
                return;
            }
        } catch (err) {
            // Fall through to opening safely in new tab without navigating away
        }
        const fallbackLink = document.createElement('a');
        fallbackLink.href = safeUrl;
        fallbackLink.target = '_blank';
        fallbackLink.rel = 'noopener noreferrer';
        fallbackLink.download = cleanName;
        document.body.appendChild(fallbackLink);
        fallbackLink.click();
        document.body.removeChild(fallbackLink);
    }

    function buildPanelMediaHtml({ safeUrl, displayName, assId, assNum, assTitle, slot, unitTag, chapterId, isPendingSolution, isAdmin }) {
        if (isPendingSolution) {
            return `
                <div class="pending-solution-box ass-pending-solution">
                    <div class="pending-icon"><i class="fa-solid fa-hourglass-half"></i></div>
                    <div class="pending-badge">SOLUTION PENDING</div>
                    <h4>Solution Document Coming Soon</h4>
                    <p>Question PDF is available. Faculty/Admin will upload the solution PDF for Assignment ${escapeHtml(assNum)} soon.</p>
                    ${isAdmin ? `
                        <button type="button" class="action-btn admin-upload-solution-btn primary-action-btn" data-id="${escapeHtml(assId)}" data-chapter="${escapeHtml(chapterId)}" data-slot="solution">
                            <i class="fa-solid fa-cloud-arrow-up"></i> Upload Solution PDF
                        </button>
                    ` : ''}
                </div>
            `;
        }

        if (!safeUrl) {
            return `
                <div class="pending-solution-box">
                    <div class="pending-icon"><i class="fa-solid fa-file-circle-xmark"></i></div>
                    <h4>No Document Attached Yet</h4>
                    <p>${escapeHtml(unitTag)} &bull; Assignment ${escapeHtml(assNum)} preview is unavailable.</p>
                </div>
            `;
        }

        const kind = getMediaKind(displayName, safeUrl);
        if (kind === 'image') {
            return `<img src="${escapeHtml(safeUrl)}" alt="${escapeHtml(displayName)}" class="ass-preview-image" loading="lazy">`;
        }

        if (isMobilePdfFallbackBrowser()) {
            const label = slot === 'answer' ? 'Solution PDF' : 'Question PDF';
            return `
                <div class="mobile-pdf-fallback-card">
                    <span class="mobile-pdf-badge"><i class="fa-solid fa-file-pdf"></i> ${label}</span>
                    <a href="${escapeHtml(safeUrl)}" target="_blank" rel="noopener noreferrer" class="upload-action-pill mobile-pdf-open-btn" data-id="${escapeHtml(assId)}" data-slot="${escapeHtml(slot)}">
                        <i class="fa-solid fa-arrow-up-right-from-square"></i> Open PDF
                    </a>
                </div>
            `;
        }

        const iframeTitle = `${assTitle || 'Assignment'} - ${slot === 'answer' ? 'Solution' : 'Question'} PDF`;
        const iframeSrc = (!/^data:/i.test(safeUrl) && !safeUrl.includes('#')) ? `${safeUrl}#view=FitH` : safeUrl;
        return `<iframe src="${escapeHtml(iframeSrc)}" loading="lazy" title="${escapeHtml(iframeTitle)}"></iframe>`;
    }

    function buildAssignmentPanelHtml({
        assId,
        assNum,
        unitTag,
        assTitle,
        chapterId,
        slot,
        rawFile,
        rawUrl,
        counts,
        commentsCount,
        isAdmin
    }) {
        const isAnswer = slot === 'answer';
        const hasMedia = !!(rawFile || rawUrl);
        const isPendingSolution = isAnswer && !hasMedia;
        const safeUrl = hasMedia ? safeMediaUrl(rawUrl) : '';
        const defaultName = isAnswer ? `Assignment_${assNum}_Solution.pdf` : `Assignment_${assNum}_Question.pdf`;
        const displayName = hasMedia ? getDisplayFileName(rawFile, safeUrl, defaultName) : 'Solution Pending';
        const isImg = hasMedia && getMediaKind(displayName, safeUrl) === 'image';
        const isInlineDesktop = Boolean(safeUrl && (isImg || !isMobilePdfFallbackBrowser()));

        const badgeText = isPendingSolution
            ? `<i class="fa-solid fa-clock"></i> SOLUTION PENDING`
            : `ASSIGNMENT ${escapeHtml(assNum)} &bull; ${escapeHtml(unitTag)} ${isAnswer ? 'SOLUTION' : 'QUESTION'}`;

        const headerIconClass = isPendingSolution
            ? 'fa-solid fa-clock'
            : (isImg ? 'fa-solid fa-image' : 'fa-solid fa-file-pdf');

        const panelModeSwitcherHtml = hasMedia ? `
            <div class="pdf-mode-switcher" role="group" aria-label="${isAnswer ? 'Solution' : 'Question'} view mode">
                <button type="button" class="pdf-mode-btn active" data-mode="normal" data-ass-id="${escapeHtml(assId)}" data-slot="${escapeHtml(slot)}" title="Normal Side-by-Side View">
                    <i class="fa-solid fa-table-cells-large"></i> <span>Normal</span>
                </button>
                <button type="button" class="pdf-mode-btn" data-mode="fullsite" data-ass-id="${escapeHtml(assId)}" data-slot="${escapeHtml(slot)}" title="Full Width View">
                    <i class="fa-solid fa-expand"></i> <span>Full width</span>
                </button>
                <button type="button" class="pdf-mode-btn" data-mode="fullscreen" data-ass-id="${escapeHtml(assId)}" data-slot="${escapeHtml(slot)}" title="Full Screen View">
                    <i class="fa-solid fa-maximize"></i> <span>Full screen</span>
                </button>
            </div>
        ` : '';

        const commentSlot = isAnswer ? 'solution' : 'question';
        const slotDiscussionLabel = isAnswer ? 'Solution Discussion' : 'Question Discussion';

        const primaryDownloadBtnHtml = hasMedia ? `
            <button type="button" class="action-btn download-btn primary-action-btn" data-id="${escapeHtml(assId)}" data-file="${escapeHtml(displayName)}" data-type="${escapeHtml(slot)}" title="Download PDF (tracked in assignment download stats)">
                <i class="fa-solid fa-download"></i> Download
            </button>
        ` : (isAdmin && isPendingSolution ? `
            <button type="button" class="action-btn admin-upload-solution-btn primary-action-btn" data-id="${escapeHtml(assId)}" data-chapter="${escapeHtml(chapterId)}" data-slot="solution">
                <i class="fa-solid fa-cloud-arrow-up"></i> Upload Solution
            </button>
        ` : `
            <button type="button" class="action-btn" disabled title="Solution PDF not uploaded yet">
                <i class="fa-solid fa-clock"></i> Solution Pending
            </button>
        `);

        const adminUpdateBtnHtml = (isAdmin && (hasMedia || !isAnswer)) ? `
            <button type="button" class="action-btn admin-update-pdf-btn admin-upload-solution-btn" data-id="${escapeHtml(assId)}" data-chapter="${escapeHtml(chapterId)}" data-slot="${escapeHtml(commentSlot)}" title="${isAnswer ? 'Replace Solution PDF' : 'Replace Question PDF'}">
                <i class="fa-solid fa-pen-to-square"></i> Update
            </button>
        ` : '';
        const commentsEnabled = commentsSettingsState.enabled !== false;
        const hideExistingWhenOff = Boolean(commentsSettingsState.hideExistingWhenOff);
        const pendingCountVal = Number(counts && counts.pendingComments) || 0;
        const pendingBadgeHtml = (isAdmin && pendingCountVal > 0)
            ? ` <span class="comment-pending-pill" title="${pendingCountVal} pending approval">${pendingCountVal} pending</span>`
            : '';

        let commentControlsHtml = '';
        if (!commentsEnabled && !isAdmin) {
            commentControlsHtml = `
                <button type="button" class="action-btn comment-btn is-comments-off" data-slot="${escapeHtml(commentSlot)}" disabled aria-disabled="true" title="Comments are currently turned off by admin">
                    <i class="fa-regular fa-comment-slash"></i> Comments Off
                </button>
                ${!hideExistingWhenOff && commentsCount > 0 ? `
                    <button type="button" class="action-btn comment-read-btn" data-id="${escapeHtml(assId)}" data-title="${escapeHtml(assTitle)}" data-slot="${escapeHtml(commentSlot)}" title="Read ${slotDiscussionLabel.toLowerCase()} comments (posting disabled)">
                        <i class="fa-regular fa-comments"></i> View (${commentsCount})
                    </button>
                ` : ''}
            `;
        } else {
            commentControlsHtml = `
                <button type="button" class="action-btn comment-btn" data-id="${escapeHtml(assId)}" data-title="${escapeHtml(assTitle)}" data-slot="${escapeHtml(commentSlot)}" title="Open ${slotDiscussionLabel}" aria-label="${slotDiscussionLabel} (${commentsCount})">
                    <i class="fa-regular fa-comment"></i> Comment (${commentsCount})${pendingBadgeHtml}
                </button>
            `;
        }

        const prefix = isAnswer ? 'a' : 'q';
        const bodyHtml = buildPanelMediaHtml({
            safeUrl,
            displayName,
            assId,
            assNum,
            assTitle,
            slot,
            unitTag,
            chapterId,
            isPendingSolution,
            isAdmin
        });

        const panelSlotSubtitle = isAnswer ? 'Model Solution' : 'Question Paper';
        const slotFilePrefix = isAnswer ? 'Sol' : 'Q';
        const panelViews = Number.isFinite(Number(counts && counts.panelViews)) ? Number(counts.panelViews) : (Number(counts && counts.views) || 0);
        const panelDownloads = Number.isFinite(Number(counts && counts.panelDownloads)) ? Number(counts.panelDownloads) : (Number(counts && counts.downloads) || 0);

        return `
            <div class="qa-box ${isAnswer ? 'answer-box' : 'question-box'}${isPendingSolution ? ' pending-answer-box' : ''}" data-ass-id="${escapeHtml(assId)}" data-slot="${escapeHtml(slot)}">
                <div class="qa-top-bar">
                    <span class="tag-badge${isPendingSolution ? ' pending-tag' : ''}">${badgeText}</span>
                    <h3 class="file-title-bar">${escapeHtml(assTitle)} <span class="panel-slot-sub">&mdash; ${panelSlotSubtitle}</span></h3>
                </div>

                <div class="pdf-preview-box">
                    <div class="pdf-header-controls">
                        <div class="pdf-panel-file-info" title="${slotFilePrefix}: ${escapeHtml(displayName)}">
                            <i class="${headerIconClass}"></i>
                            <span class="pdf-panel-filename"><strong>${slotFilePrefix}:</strong> ${escapeHtml(displayName)}</span>
                        </div>
                        ${panelModeSwitcherHtml}
                    </div>
                    <div class="pdf-body-content${isInlineDesktop ? ' has-embedded-media' : ''}">
                        ${bodyHtml}
                    </div>
                </div>

                <div class="action-toolbar">
                    <div class="action-btn-group">
                        ${primaryDownloadBtnHtml}
                        <button type="button" class="action-btn share-btn" data-id="${escapeHtml(assId)}">
                            <i class="fa-solid fa-share-nodes"></i> Share
                        </button>
                        ${commentControlsHtml}
                        ${adminUpdateBtnHtml}
                    </div>
                    <div class="ass-meta-counters" aria-label="Views and downloads">
                        <span class="meta-counter-item" id="view-count-${prefix}-${escapeHtml(assId)}"><i class="fa-regular fa-eye"></i> ${panelViews} views</span>
                        <span class="meta-dot" aria-hidden="true">&bull;</span>
                        <span class="meta-counter-item" id="dl-count-${prefix}-${escapeHtml(assId)}"><i class="fa-solid fa-cloud-arrow-down"></i> ${panelDownloads} downloads</span>
                    </div>
                </div>
            </div>
        `;
    }

    function syncCardViewModeClasses(card, slot, mode) {
        if (!card) return;
        card.classList.remove('panel-expanded-question', 'panel-expanded-answer');
        card.querySelectorAll('.pdf-mode-btn[data-mode]').forEach(btn => {
            const btnSlot = btn.getAttribute('data-slot');
            if (btnSlot === slot) {
                btn.classList.toggle('active', btn.getAttribute('data-mode') === mode);
            } else {
                btn.classList.toggle('active', btn.getAttribute('data-mode') === 'normal');
            }
        });
        if (mode === 'fullsite') {
            card.classList.add(slot === 'answer' ? 'panel-expanded-answer' : 'panel-expanded-question');
        }
    }

    function setPanelViewMode(panelBox, card, slot, mode) {
        if (!panelBox || !card) return;
        if (mode === 'fullscreen') {
            syncCardViewModeClasses(card, slot, 'fullscreen');
            const fsEl = document.fullscreenElement || document.webkitFullscreenElement;
            if (fsEl && fsEl !== panelBox) {
                if (document.exitFullscreen) document.exitFullscreen().catch(() => {});
                else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
            }
            if (panelBox.requestFullscreen) {
                panelBox.requestFullscreen().catch(() => {
                    syncCardViewModeClasses(card, slot, 'fullsite');
                });
            } else if (panelBox.webkitRequestFullscreen) {
                panelBox.webkitRequestFullscreen();
            } else {
                syncCardViewModeClasses(card, slot, 'fullsite');
            }
            return;
        }

        const fsEl = document.fullscreenElement || document.webkitFullscreenElement;
        if (fsEl) {
            if (document.exitFullscreen) document.exitFullscreen().catch(() => {});
            else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
        }
        syncCardViewModeClasses(card, slot, mode);
    }

    const handleAssignmentsFullscreenChange = () => {
        if (!document.fullscreenElement && !document.webkitFullscreenElement) {
            document.querySelectorAll('.assignment-card .pdf-mode-btn[data-mode="fullscreen"].active').forEach(btn => {
                const card = btn.closest('.assignment-card');
                const slot = btn.getAttribute('data-slot') || 'question';
                syncCardViewModeClasses(card, slot, 'normal');
            });
        }
    };
    document.addEventListener('fullscreenchange', handleAssignmentsFullscreenChange);
    document.addEventListener('webkitfullscreenchange', handleAssignmentsFullscreenChange);

    let isInitialAssignmentsLoading = true;

    function renderAssignments(filterTerm = '') {
        if (!assignmentsContainer) return;

        syncPublicDisabledSections();
        if (isInitialAssignmentsLoading && getCombinedAssignments(subjectKey).length === 0 && !isAssignmentsDisabledForPublic()) {
            return;
        }
        assignmentsContainer.innerHTML = '';
        if (isAssignmentsDisabledForPublic()) {
            const homeHref = typeof NavigationManager !== 'undefined' ? NavigationManager.getHomeUrl() : '../';
            const notesHref = (typeof NavigationManager !== 'undefined' && currentSubject.id) ? NavigationManager.getNotesUrl(currentSubject.id) : homeHref;
            const hasNotes = !currentSubject.comingSoon && (!currentSubject.resources || currentSubject.resources.notes !== false);
            assignmentsContainer.innerHTML = `
                <div class="empty-assignments-box">
                    <i class="fa-solid fa-hourglass-half"></i>
                    <h3>Assignments Coming Soon — ${escapeHtml(currentSubject.title)}</h3>
                    <p>Assignments for this subject are currently marked Coming Soon by the admin. Check Study Notes or return to the subject directory.</p>
                    <div style="margin-top: 1.25rem; display: inline-flex; gap: 10px; flex-wrap: wrap; justify-content: center;">
                        <a href="${escapeHtml(homeHref)}" class="action-btn primary-btn" style="padding: 10px 18px; border-radius: 9999px; text-decoration: none;">
                            <i class="fa-solid fa-house"></i> <span class="back-btn-text">Back to Subjects</span>
                        </a>
                        ${hasNotes ? `
                            <a href="${escapeHtml(notesHref)}" class="action-btn" style="padding: 10px 16px; border-radius: 9999px; text-decoration: none;">
                                <i class="fa-solid fa-book-open"></i> Open Study Notes
                            </a>
                        ` : ''}
                    </div>
                </div>
            `;
            return;
        }

        const allAssignments = getCombinedAssignments(subjectKey);
        const term = filterTerm.toLowerCase().trim();

        // Filter by Chapter AND Search Query
        const filteredList = allAssignments.filter(item => {
            if (!item) return false;
            const matchesChapter = (activeChapterId === 'all') ||
                (item.chapterId === activeChapterId) ||
                (subjectChapters.find(ch => ch.id === activeChapterId && (item.unit === ch.unit || item.chapterTitle === ch.title)));

            const matchesSearch = !term ||
                (item.title || '').toLowerCase().includes(term) ||
                (item.questionFile || '').toLowerCase().includes(term) ||
                (item.answerFile || '').toLowerCase().includes(term) ||
                (item.chapterTitle && item.chapterTitle.toLowerCase().includes(term)) ||
                (item.unit && item.unit.toLowerCase().includes(term));

            return matchesChapter && matchesSearch;
        });

        if (filteredList.length === 0) {
            const activeChObj = subjectChapters.find(c => c.id === activeChapterId);
            const chLabel = activeChObj ? (activeChObj.name || activeChObj.title) : 'this section';

            assignmentsContainer.innerHTML = `
                <div class="empty-assignments-box">
                    <i class="fa-solid fa-file-circle-xmark"></i>
                    <h3>No assignments found for ${escapeHtml(chLabel)}</h3>
                    <p>${isAdminMode ? 'Upload Question & Solution PDF files for this chapter or manage subject units.' : 'No assignments have been uploaded for this chapter yet. Try selecting another chapter.'}</p>
                    ${isAdminMode ? `
                        <div style="margin-top: 1.25rem; display: inline-flex; gap: 10px; flex-wrap: wrap; justify-content: center;">
                            <button type="button" class="action-btn primary-btn" id="emptyAddAssignmentBtn" style="padding: 10px 18px; border-radius: 9999px;">
                                <i class="fa-solid fa-plus"></i> Add Assignment
                            </button>
                            <button type="button" class="action-btn" id="emptyManageUnitsBtn" style="padding: 10px 16px; border-radius: 9999px;">
                                <i class="fa-solid fa-folder-tree"></i> Manage Units
                            </button>
                        </div>
                    ` : ''}
                </div>
            `;
            const emptyAddBtn = document.getElementById('emptyAddAssignmentBtn');
            if (emptyAddBtn) emptyAddBtn.addEventListener('click', () => openUploadModalForAdd());
            const emptyUnitsBtn = document.getElementById('emptyManageUnitsBtn');
            if (emptyUnitsBtn) emptyUnitsBtn.addEventListener('click', () => openAssUnitManagerModal());
            return;
        }

        syncSettingsFromCatalogState();
        const activeTabEl = document.querySelector('.split-tab-bar .tab-btn.active[data-view]');
        const activeSplitView = activeTabEl ? activeTabEl.getAttribute('data-view') : 'both';

        filteredList.forEach((ass, assIdx) => {
            const counts = getStoredCounts(ass.id, ass.views, ass.downloads, ass);
            const allAssComments = getStoredComments(ass.id, ass.comments);
            const isHiddenOff = (!isAdminMode && commentsSettingsState.enabled === false && commentsSettingsState.hideExistingWhenOff);
            const questionComments = allAssComments.filter(c => c && normalizeCommentSlot(c.slot) === 'question');
            const solutionComments = allAssComments.filter(c => c && normalizeCommentSlot(c.slot) === 'solution');
            const qVisibleCount = isHiddenOff ? 0 : questionComments.filter(c => c.status !== 'pending').length;
            const sVisibleCount = isHiddenOff ? 0 : solutionComments.filter(c => c.status !== 'pending').length;
            const qPendingCount = questionComments.filter(c => c.status === 'pending').length;
            const sPendingCount = solutionComments.filter(c => c.status === 'pending').length;

            const viewSessionKey = `ass_metric_viewed_${ass.id}`;
            if (allowMetricViewTracking && !sessionStorage.getItem(viewSessionKey)) {
                sessionStorage.setItem(viewSessionKey, 'true');
                counts.views += 1;
                counts.questionViews = (Number(counts.questionViews) || 0) + 1;
                if (ass.answerFile || ass.answerDataUrl) {
                    counts.solutionViews = (Number(counts.solutionViews) || 0) + 1;
                }
                serverMetricsCache[ass.id] = { ...counts };
                saveStoredCounts(ass.id, counts);
                trackAssignmentMetric(ass.id, 'view', 'question');
                if (ass.answerFile || ass.answerDataUrl) {
                    trackAssignmentMetric(ass.id, 'view', 'answer');
                }
            }

            const qPanelCounts = {
                ...counts,
                panelViews: counts.questionViews,
                panelDownloads: counts.questionDownloads,
                pendingComments: qPendingCount
            };
            const sPanelCounts = {
                ...counts,
                panelViews: counts.solutionViews,
                panelDownloads: counts.solutionDownloads,
                pendingComments: sPendingCount
            };

            const card = document.createElement('div');
            card.id = ass.id;
            card.className = 'assignment-card';
            if (activeSplitView === 'questions') card.classList.add('view-questions');
            else if (activeSplitView === 'answers') card.classList.add('view-answers');
            card.setAttribute('data-id', ass.id);

            const matchedCh = subjectChapters.find(c => c.id === ass.chapterId);
            const unitTag = ass.unit || (matchedCh && (matchedCh.unit || matchedCh.title)) || 'Unit 1';
            const safeAssId = escapeHtml(ass.id);
            const safeAssNum = escapeHtml(ass.num || (assIdx + 1));
            const chapterIdVal = ass.chapterId || 'unit-1';

            const adminCardHeaderHtml = isAdminMode ? `
                <div class="ass-admin-card-bar">
                    <span class="ass-admin-card-label">
                        <i class="fa-solid fa-sliders"></i> Admin Controls &bull; Assignment ${safeAssNum}
                    </span>
                    <div class="ass-admin-card-btns">
                        <button type="button" class="ass-admin-mini-btn ass-move-up-btn" data-id="${safeAssId}" ${assIdx === 0 ? 'disabled' : ''} title="Move Assignment Up">
                            <i class="fa-solid fa-arrow-up"></i>
                        </button>
                        <button type="button" class="ass-admin-mini-btn ass-move-down-btn" data-id="${safeAssId}" ${assIdx === filteredList.length - 1 ? 'disabled' : ''} title="Move Assignment Down">
                            <i class="fa-solid fa-arrow-down"></i>
                        </button>
                        <button type="button" class="ass-admin-mini-btn ass-edit-btn" data-id="${safeAssId}" title="Edit Assignment / Replace PDFs">
                            <i class="fa-solid fa-pen-to-square"></i> Edit
                        </button>
                        <button type="button" class="ass-admin-mini-btn danger admin-delete-btn" data-id="${safeAssId}" title="Delete Assignment">
                            <i class="fa-solid fa-trash-can"></i> Delete
                        </button>
                    </div>
                </div>
            ` : '';

            const questionBoxHtml = buildAssignmentPanelHtml({
                assId: ass.id,
                assNum: ass.num || (assIdx + 1),
                unitTag,
                assTitle: ass.title,
                chapterId: chapterIdVal,
                slot: 'question',
                rawFile: ass.questionFile,
                rawUrl: ass.questionDataUrl,
                counts: qPanelCounts,
                commentsCount: qVisibleCount,
                isAdmin: isAdminMode
            });

            const answerBoxHtml = buildAssignmentPanelHtml({
                assId: ass.id,
                assNum: ass.num || (assIdx + 1),
                unitTag,
                assTitle: ass.title,
                chapterId: chapterIdVal,
                slot: 'answer',
                rawFile: ass.answerFile,
                rawUrl: ass.answerDataUrl,
                counts: sPanelCounts,
                commentsCount: sVisibleCount,
                isAdmin: isAdminMode
            });

            card.innerHTML = `
                ${adminCardHeaderHtml}
                <div class="qa-grid">
                    ${questionBoxHtml}
                    ${answerBoxHtml}
                </div>
            `;

            assignmentsContainer.appendChild(card);
        });

        attachActionListeners();
    }

    // ---------------------------------------------------------
    // 11. Segmented View Switcher Handling (Both / Questions / Answers)
    // ---------------------------------------------------------
    const tabButtons = document.querySelectorAll('.tab-btn');

    tabButtons.forEach(btn => {
        btn.addEventListener('click', () => {
            tabButtons.forEach(b => {
                b.classList.remove('active');
                b.setAttribute('aria-selected', 'false');
            });
            btn.classList.add('active');
            btn.setAttribute('aria-selected', 'true');

            const viewMode = btn.getAttribute('data-view');
            const cards = document.querySelectorAll('.assignment-card');

            cards.forEach(card => {
                card.classList.remove('view-questions', 'view-answers');
                if (viewMode === 'questions') {
                    card.classList.add('view-questions');
                } else if (viewMode === 'answers') {
                    card.classList.add('view-answers');
                }
            });
        });
    });

    // ---------------------------------------------------------
    // 12. Search & Filter Listeners
    // ---------------------------------------------------------
    const searchInput = document.getElementById('assignmentSearch');
    const assignmentSearchClearBtn = document.getElementById('assignmentSearchClearBtn');
    const assignmentSearchCounter = document.getElementById('assignmentSearchCounter');

    function performAssignmentSearch(rawQuery) {
        const query = rawQuery.toLowerCase().trim();
        if (assignmentSearchClearBtn) {
            assignmentSearchClearBtn.style.display = query.length > 0 ? 'flex' : 'none';
        }

        renderAssignments(query);

        if (assignmentSearchCounter) {
            const allAss = getCombinedAssignments(subjectKey);
            if (query.length > 0) {
                const count = assignmentsContainer ? assignmentsContainer.querySelectorAll('.assignment-card').length : 0;
                assignmentSearchCounter.style.display = 'inline-block';
                assignmentSearchCounter.innerHTML = `<i class="fa-solid fa-filter"></i> Showing <strong>${count}</strong> of <strong>${allAss.length}</strong> assignments for "<em>${escapeHtml(query)}</em>"`;
            } else {
                assignmentSearchCounter.style.display = 'none';
            }
        }
    }

    if (searchInput) {
        searchInput.addEventListener('input', (e) => performAssignmentSearch(e.target.value));

        document.addEventListener('keydown', (e) => {
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
                e.preventDefault();
                searchInput.focus();
                searchInput.select();
            } else if (e.key === 'Escape') {
                if (typeof uploadModalBackdrop !== 'undefined' && uploadModalBackdrop && uploadModalBackdrop.classList.contains('active')) {
                    closeUploadModal();
                } else if (typeof fullViewModal !== 'undefined' && fullViewModal && fullViewModal.classList.contains('active')) {
                    closeFullView();
                } else if (typeof commentModalBackdrop !== 'undefined' && commentModalBackdrop && commentModalBackdrop.classList.contains('active')) {
                    closeCommentDrawerHandler();
                } else if (document.querySelector('.assignment-card.panel-expanded-question, .assignment-card.panel-expanded-answer')) {
                    document.querySelectorAll('.assignment-card.panel-expanded-question, .assignment-card.panel-expanded-answer').forEach(card => {
                        syncCardViewModeClasses(card, 'question', 'normal');
                    });
                } else if (document.activeElement === searchInput) {
                    searchInput.value = '';
                    performAssignmentSearch('');
                    searchInput.blur();
                }
            }
        });
    }

    if (assignmentSearchClearBtn) {
        assignmentSearchClearBtn.addEventListener('click', () => {
            if (searchInput) {
                searchInput.value = '';
                performAssignmentSearch('');
                searchInput.focus();
            }
        });
    }

    // ---------------------------------------------------------
    // 13. Action Listeners (Download, Comment, Share, Full View)
    // ---------------------------------------------------------
    let activeCommentAssId = null;
    let activeCommentSlot = 'question';

    function attachActionListeners() {
        // Download Buttons (both Question and Solution downloads persist to server counters)
        document.querySelectorAll('.download-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                const assId = btn.getAttribute('data-id');
                const fileName = btn.getAttribute('data-file');
                const type = btn.getAttribute('data-type') || 'question';

                const allAss = getCombinedAssignments(subjectKey);
                let assObj = allAss.find(a => a && a.id === assId);
                if (!assObj && typeof window.getCatalogAssignments === 'function') {
                    assObj = (window.getCatalogAssignments(subjectKey || rawSubjectParam) || []).find(a => a && a.id === assId);
                }

                const rawMedia = type === 'question'
                    ? (assObj?.questionDataUrl || assObj?.question_data_url)
                    : (assObj?.answerDataUrl || assObj?.answer_data_url);
                const safeUrl = safeMediaUrl(rawMedia);
                if (assObj && safeUrl) {
                    const debounceKey = `${assId}:${type}`;
                    const now = Date.now();
                    const lastClick = downloadDebounceMap.get(debounceKey) || 0;
                    if (now - lastClick >= 500) {
                        downloadDebounceMap.set(debounceKey, now);
                        const counts = getStoredCounts(assId, assObj.views, assObj.downloads, assObj);
                        counts.downloads += 1;
                        if (type === 'answer' || type === 'solution') {
                            counts.solutionDownloads = (Number(counts.solutionDownloads) || 0) + 1;
                            assObj.solutionDownloads = counts.solutionDownloads;
                        } else {
                            counts.questionDownloads = (Number(counts.questionDownloads) || 0) + 1;
                            assObj.questionDownloads = counts.questionDownloads;
                        }
                        serverMetricsCache[assId] = { ...counts };
                        assObj.downloads = counts.downloads;
                        saveStoredCounts(assId, counts);
                        applyMetricCountsToDom(assId, counts);
                        trackAssignmentMetric(assId, 'download', type);
                    }

                    triggerSafeDownload(safeUrl, fileName || 'assignment.pdf');
                    showToast(`Downloading ${fileName}...`);
                    return;
                }

                showToast('No PDF uploaded for this assignment yet.', true);
            });
        });

        // 3-Mode PDF View Switcher (Normal / Full width / Full screen) per panel
        document.querySelectorAll('.pdf-mode-btn[data-mode]').forEach(btn => {
            btn.addEventListener('click', () => {
                const mode = btn.getAttribute('data-mode') || 'normal';
                const slot = btn.getAttribute('data-slot') || 'question';
                const panelBox = btn.closest('.qa-box');
                const card = btn.closest('.assignment-card');
                setPanelViewMode(panelBox, card, slot, mode);
            });
        });

        // Admin Edit Assignment Buttons
        document.querySelectorAll('.ass-edit-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                if (!requireAdmin('edit assignment')) return;
                const assId = btn.getAttribute('data-id');
                const assObj = getCombinedAssignments(subjectKey).find(a => a.id === assId);
                if (assObj) openUploadModalForEdit(assObj);
            });
        });

        // Admin Reorder Assignment Buttons
        const reorderAss = (assId, dir) => {
            if (!requireAdmin('reorder assignments')) return;
            const list = getCombinedAssignments(subjectKey);
            const idx = list.findIndex(a => a && a.id === assId);
            const swapIdx = idx + dir;
            if (idx < 0 || swapIdx < 0 || swapIdx >= list.length) return;
            const orderedIds = list.map(a => a.id);
            const [moved] = orderedIds.splice(idx, 1);
            orderedIds.splice(swapIdx, 0, moved);
            const ok = assignmentService.reorderAssignments(orderedIds);
            if (ok) {
                showToast('Assignments reordered in Draft.');
                renderAssignments(searchInput ? searchInput.value : '');
            }
        };

        document.querySelectorAll('.ass-move-up-btn').forEach(btn => {
            btn.addEventListener('click', () => reorderAss(btn.getAttribute('data-id'), -1));
        });
        document.querySelectorAll('.ass-move-down-btn').forEach(btn => {
            btn.addEventListener('click', () => reorderAss(btn.getAttribute('data-id'), 1));
        });

        // Admin Delete Buttons
        document.querySelectorAll('.admin-delete-btn').forEach(btn => {
            btn.addEventListener('click', async () => {
                if (!isAdminMode) {
                    if (document.getElementById('adminToggleBtn')) document.getElementById('adminToggleBtn').click();
                    return;
                }
                const assId = btn.getAttribute('data-id');
                if (await customConfirm('Are you sure you want to delete this assignment?')) {
                    deleteCustomAssignment(subjectKey, assId);
                }
            });
        });

        // Admin Upload / Update Question or Solution PDF Buttons (slot-aware)
        document.querySelectorAll('.admin-update-pdf-btn, .admin-upload-solution-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                if (!isAdminMode) return;
                const assId = btn.getAttribute('data-id');
                const targetChapterId = btn.getAttribute('data-chapter') || 'dsa-u1';
                const rawSlot = btn.getAttribute('data-slot') || (btn.closest('.question-box') ? 'question' : 'solution');
                const targetSlot = normalizeCommentSlot(rawSlot);
                const slotLabel = targetSlot === 'question' ? 'Question' : 'Solution';

                const hiddenInput = document.createElement('input');
                hiddenInput.type = 'file';
                hiddenInput.accept = '.pdf';
                hiddenInput.onchange = async (e) => {
                    const file = e.target.files[0];
                    if (!file) return;

                    try {
                        showToast(`Uploading ${slotLabel} PDF...`);
                        await assignmentService.updatePanelPdf(assId, targetChapterId, file, targetSlot);
                        renderAssignments(searchInput ? searchInput.value : '');
                        showToast(`${slotLabel} PDF saved in Draft — click Publish Draft to go live.`);
                    } catch (err) {
                        console.error(`Error updating ${slotLabel.toLowerCase()} PDF:`, err);
                        showToast(`Failed to upload ${slotLabel.toLowerCase()} PDF`, true);
                    }
                };
                hiddenInput.click();
            });
        });

        // Comment Buttons (per Question / Solution slot; includes read-only viewer button when comments OFF + existing readable)
        document.querySelectorAll('.comment-btn:not([disabled]), .comment-read-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                const assId = btn.getAttribute('data-id');
                const assTitle = btn.getAttribute('data-title') || '';
                const slot = normalizeCommentSlot(btn.getAttribute('data-slot'));
                activeCommentAssId = assId;
                activeCommentSlot = slot;
                openCommentDrawer(assId, assTitle, slot);
            });
        });

        // Share Buttons
        document.querySelectorAll('.share-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                const assId = btn.getAttribute('data-id');
                const shareUrl = `${window.location.origin}${window.location.pathname}?subject=${subjectKey}#${assId}`;

                if (navigator.clipboard) {
                    navigator.clipboard.writeText(shareUrl).then(() => {
                        showToast('Assignment link copied to clipboard!');
                    });
                } else {
                    showToast('Share Link: ' + shareUrl);
                }
            });
        });

        // Full View Preview Buttons
        document.querySelectorAll('.view-pdf-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                const fileName = btn.getAttribute('data-file');
                const assId = btn.getAttribute('data-id');
                const type = btn.getAttribute('data-type');

                const allAss = getCombinedAssignments(subjectKey);
                const assObj = allAss.find(a => a.id === assId);

                if (assObj && ((type === 'question' && assObj.questionDataUrl) || (type === 'answer' && assObj.answerDataUrl))) {
                    const dataUrl = type === 'question' ? assObj.questionDataUrl : assObj.answerDataUrl;
                    const safeDataUrl = safeMediaUrl(dataUrl);
                    const safeFile = escapeHtml(fileName);
                    const previewHtml = safeDataUrl ? `
                        <div class="full-view-pdf-wrapper">
                            <object data="${escapeHtml(safeDataUrl)}" type="application/pdf" width="100%" height="600px">
                                <div style="text-align:center; padding:2rem;">
                                    <p>PDF preview loaded. <a href="${escapeHtml(safeDataUrl)}" download="${safeFile}" class="download-action" style="padding:6px 14px; border-radius:6px; background:#2563eb; color:white; text-decoration:none;">Click here to download PDF</a></p>
                                </div>
                            </object>
                        </div>
                    ` : `<p>Invalid or unsafe document URL.</p>`;
                    openFullView(fileName, previewHtml, safeDataUrl);
                    return;
                }

                const previewBox = btn.closest('.pdf-preview-box');
                const bodyContent = previewBox ? previewBox.querySelector('.pdf-body-content') : null;
                const contentHtml = bodyContent ? `<div class="full-view-text-wrapper">${sanitizePreviewHtml(bodyContent.innerHTML)}</div>` : `<p>Viewing ${escapeHtml(fileName)}</p>`;
                openFullView(fileName, contentHtml);
            });
        });
    }

    // ---------------------------------------------------------
    // 14. Full PDF Preview Modal
    // ---------------------------------------------------------
    const fullViewModal = document.getElementById('fullViewModal');
    const fullViewFileName = document.getElementById('fullViewFileName');
    const fullViewContent = document.getElementById('fullViewContent');
    const fullViewDownloadBtn = document.getElementById('fullViewDownloadBtn');
    const closeFullViewModal = document.getElementById('closeFullViewModal');

    let activeFullViewFile = null;
    let activeFullViewDataUrl = null;

    function openFullView(filename, contentHtml, dataUrl = null) {
        if (!fullViewModal) return;
        activeFullViewFile = filename;
        activeFullViewDataUrl = dataUrl;
        if (fullViewFileName) fullViewFileName.textContent = filename;
        if (fullViewContent) fullViewContent.innerHTML = contentHtml;
        fullViewModal.removeAttribute('inert');
        fullViewModal.setAttribute('aria-hidden', 'false');
        fullViewModal.classList.add('active');
    }

    function closeFullView() {
        if (!fullViewModal) return;
        fullViewModal.classList.remove('active');
        fullViewModal.setAttribute('aria-hidden', 'true');
        fullViewModal.setAttribute('inert', '');
        activeFullViewFile = null;
        activeFullViewDataUrl = null;
    }

    if (closeFullViewModal) closeFullViewModal.addEventListener('click', closeFullView);
    if (fullViewModal) {
        fullViewModal.addEventListener('click', (e) => {
            if (e.target === fullViewModal) closeFullView();
        });
    }
    if (fullViewDownloadBtn) {
        fullViewDownloadBtn.addEventListener('click', () => {
            const safeUrl = safeMediaUrl(activeFullViewDataUrl);
            if (safeUrl) {
                const link = document.createElement('a');
                link.href = safeUrl;
                link.download = activeFullViewFile || 'assignment.pdf';
                document.body.appendChild(link);
                link.click();
                document.body.removeChild(link);
                showToast(`Downloading ${activeFullViewFile}...`);
            } else {
                showToast('No PDF available for download.', true);
            }
        });
    }

    function fileToDataUrl(file) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result);
            reader.onerror = reject;
            reader.readAsDataURL(file);
        });
    }

    function deleteCustomAssignment(sKey, assId) {
        try {
            assignmentService.deleteAssignment(assId);
            showToast('Assignment removed in Draft — click Publish Draft to go live.');
            renderChapterNav();
            renderAssignments(searchInput ? searchInput.value : '');
        } catch (e) {
            console.error('Error deleting assignment:', e);
            showToast('Error deleting assignment', true);
        }
    }

    // ---------------------------------------------------------
    // 15. Comment Drawer Logic
    // ---------------------------------------------------------
    const commentModalBackdrop = document.getElementById('commentModalBackdrop');
    const commentDrawerEl = document.getElementById('commentDrawer');
    const closeCommentDrawer = document.getElementById('closeCommentDrawer');
    const commentModalTitle = document.getElementById('commentModalTitle');
    const commentModalSubtitle = document.getElementById('commentModalSubtitle');
    const commentModalSlotIcon = document.getElementById('commentModalSlotIcon');
    const commentsList = document.getElementById('commentsList');
    const commentForm = document.getElementById('commentForm');

    async function openCommentDrawer(assId, title, slot = activeCommentSlot) {
        if (!commentModalBackdrop) return;
        const targetSlot = normalizeCommentSlot(slot);
        activeCommentAssId = assId;
        activeCommentSlot = targetSlot;

        const discussionHeading = targetSlot === 'solution' ? 'Solution Discussion' : 'Question Discussion';
        if (commentDrawerEl) commentDrawerEl.setAttribute('data-slot', targetSlot);
        if (commentModalTitle) commentModalTitle.textContent = discussionHeading;
        if (commentModalSubtitle) {
            commentModalSubtitle.textContent = title || '';
            commentModalSubtitle.style.display = title ? 'block' : 'none';
        }
        if (commentModalSlotIcon) {
            commentModalSlotIcon.className = targetSlot === 'solution'
                ? 'fa-solid fa-file-circle-check'
                : 'fa-solid fa-file-circle-question';
        }
        const commentTextInput = document.getElementById('commentTextInput');
        if (commentTextInput) {
            commentTextInput.placeholder = targetSlot === 'solution'
                ? 'Ask a doubt or leave a note on the Solution...'
                : 'Write a comment or ask a question about the Question sheet...';
        }

        syncDrawerSettingsUI();
        renderDrawerComments(assId, targetSlot);
        commentModalBackdrop.removeAttribute('inert');
        commentModalBackdrop.setAttribute('aria-hidden', 'false');
        commentModalBackdrop.classList.add('active');
        await syncServerAssignmentComments([], assId);
        if (activeCommentAssId === assId && activeCommentSlot === targetSlot) {
            syncDrawerSettingsUI();
            renderDrawerComments(assId, targetSlot);
            renderAssignments(searchInput ? searchInput.value : '');
        }
    }

    function syncDrawerSettingsUI() {
        syncSettingsFromCatalogState();
        const noticeId = 'commentDrawerStatusNotice';
        let noticeEl = document.getElementById(noticeId);
        const drawerBody = commentModalBackdrop ? commentModalBackdrop.querySelector('.drawer-body') : null;
        if (!noticeEl && drawerBody) {
            noticeEl = document.createElement('div');
            noticeEl.id = noticeId;
            noticeEl.className = 'comment-drawer-notice';
            drawerBody.insertBefore(noticeEl, drawerBody.firstChild);
        }

        const enabled = commentsSettingsState.enabled !== false;
        const slow = Number(commentsSettingsState.slowModeSeconds) || 0;
        const hold = Boolean(commentsSettingsState.holdForReview);

        if (noticeEl) {
            const notes = [];
            if (!enabled) {
                notes.push('<i class="fa-regular fa-comment-slash"></i> Comments are currently turned off by the admin.');
            } else {
                if (hold) notes.push('<i class="fa-solid fa-shield-halved"></i> Hold for review is ON: new comments appear after admin approval.');
                if (slow > 0) notes.push(`<i class="fa-regular fa-clock"></i> Slow mode active: ${slow}s wait between comments.`);
            }
            if (notes.length > 0) {
                noticeEl.innerHTML = notes.join('<br>');
                noticeEl.classList.toggle('is-disabled', !enabled);
                noticeEl.style.display = 'block';
            } else {
                noticeEl.style.display = 'none';
            }
        }

        if (commentForm) {
            const showForm = enabled || isAdminMode;
            commentForm.style.display = showForm ? 'block' : 'none';
            const drawerFooter = commentForm.closest('.drawer-footer');
            if (drawerFooter) drawerFooter.style.display = showForm ? 'block' : 'none';
        }
    }

    function closeCommentDrawerHandler() {
        if (!commentModalBackdrop) return;
        commentModalBackdrop.classList.remove('active');
        commentModalBackdrop.setAttribute('aria-hidden', 'true');
        commentModalBackdrop.setAttribute('inert', '');
        activeCommentAssId = null;
        activeCommentSlot = 'question';
    }

    if (closeCommentDrawer) closeCommentDrawer.addEventListener('click', closeCommentDrawerHandler);
    if (commentModalBackdrop) {
        commentModalBackdrop.addEventListener('click', (e) => {
            if (e.target === commentModalBackdrop) closeCommentDrawerHandler();
        });
    }

    async function handleCommentModeration(assId, commentId, action) {
        if (!requireAdmin(`${action} comment`)) return;
        try {
            const token = window.authService ? window.authService.getToken() : localStorage.getItem('enh_auth_token');
            const endpoint = action === 'approve' ? '/api/assignments/comment/approve' : '/api/assignments/comment/delete';
            const apiUrl = typeof window.getApiUrl === 'function' ? window.getApiUrl(endpoint) : endpoint;
            const res = await fetch(apiUrl, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': 'Bearer ' + (token || '')
                },
                body: JSON.stringify({ id: assId, commentId })
            });
            const json = await res.json().catch(() => null);
            if (!res.ok || !json || !json.success) {
                throw new Error((json && json.message) || `Moderation failed (HTTP ${res.status})`);
            }
            serverCommentsCache[assId] = Array.isArray(json.comments) ? json.comments : [];
            saveStoredComments(assId, serverCommentsCache[assId]);
            const assObj = getCombinedAssignments(subjectKey).find(a => a && a.id === assId);
            if (assObj) assObj.comments = serverCommentsCache[assId];
            renderDrawerComments(assId, activeCommentSlot);
            renderAssignments(searchInput ? searchInput.value : '');
            showToast(action === 'approve' ? 'Comment approved and published.' : 'Comment deleted.');
        } catch (err) {
            showToast(err.message || 'Failed to update comment.', true);
        }
    }

    function renderDrawerComments(assId, slot = activeCommentSlot) {
        if (!commentsList) return;
        commentsList.innerHTML = '';

        const targetSlot = normalizeCommentSlot(slot);
        syncSettingsFromCatalogState();
        const allAss = getCombinedAssignments(subjectKey);
        const assObj = allAss.find(a => a && a.id === assId);
        const defaultComments = assObj ? assObj.comments : [];
        const rawComments = getStoredComments(assId, defaultComments);

        const comments = rawComments.filter((c) => {
            if (!c) return false;
            if (normalizeCommentSlot(c.slot) !== targetSlot) return false;
            if (!isAdminMode && c.status === 'pending') return false;
            return true;
        });

        if (!isAdminMode && commentsSettingsState.enabled === false && commentsSettingsState.hideExistingWhenOff) {
            commentsList.innerHTML = `
                <div style="text-align:center; padding:2.5rem 1rem; color:#94a3b8;">
                    <i class="fa-regular fa-comment-slash" style="font-size:2.3rem; margin-bottom:0.75rem;"></i>
                    <p>Comments are currently hidden by admin settings.</p>
                </div>
            `;
            return;
        }

        if (comments.length === 0) {
            const slotLabel = targetSlot === 'solution' ? 'Solution' : 'Question';
            commentsList.innerHTML = `
                <div style="text-align:center; padding:2.5rem 1rem; color:#94a3b8;">
                    <i class="fa-regular fa-comments" style="font-size:2.5rem; margin-bottom:0.75rem; color:#cbd5e1;"></i>
                    <p>No comments in ${slotLabel} Discussion yet. Be the first to post!</p>
                </div>
            `;
            return;
        }

        comments.forEach(c => {
            const item = document.createElement('div');
            const isPending = c.status === 'pending';
            item.className = `comment-item${isPending ? ' is-pending' : ''}`;
            const modHtml = isAdminMode ? `
                <div class="comment-mod-actions">
                    ${isPending ? `
                        <button type="button" class="comment-mod-btn approve" data-ass-id="${escapeHtml(assId)}" data-comment-id="${escapeHtml(c.id || '')}" data-action="approve">
                            <i class="fa-solid fa-check"></i> Approve
                        </button>
                    ` : ''}
                    <button type="button" class="comment-mod-btn delete" data-ass-id="${escapeHtml(assId)}" data-comment-id="${escapeHtml(c.id || '')}" data-action="delete">
                        <i class="fa-solid fa-trash-can"></i> Delete
                    </button>
                </div>
            ` : '';
            item.innerHTML = `
                <div class="comment-author">
                    <span>
                        <i class="fa-solid fa-user-circle"></i> ${escapeHtml(c.name)}
                        ${isPending ? '<span class="comment-status-badge pending">Pending Review</span>' : ''}
                    </span>
                    <span class="comment-date">${escapeHtml(c.date)}</span>
                </div>
                <div class="comment-text">${escapeHtml(c.text)}</div>
                ${modHtml}
            `;
            commentsList.appendChild(item);
        });

        if (isAdminMode) {
            commentsList.querySelectorAll('.comment-mod-btn').forEach((btn) => {
                btn.addEventListener('click', () => {
                    const targetAssId = btn.getAttribute('data-ass-id');
                    const targetCmtId = btn.getAttribute('data-comment-id');
                    const action = btn.getAttribute('data-action');
                    handleCommentModeration(targetAssId, targetCmtId, action);
                });
            });
        }
    }

    if (commentForm) {
        commentForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            if (!activeCommentAssId) return;

            const postAssId = activeCommentAssId;
            const postSlot = normalizeCommentSlot(activeCommentSlot);

            const nameInput = document.getElementById('authorNameInput');
            const textInput = document.getElementById('commentTextInput');

            const name = nameInput ? nameInput.value.trim() : '';
            const text = textInput ? textInput.value.trim() : '';

            if (!text) return;

            const submitBtn = commentForm.querySelector('button[type="submit"]');
            if (submitBtn) submitBtn.disabled = true;

            try {
                const token = window.authService ? window.authService.getToken() : localStorage.getItem('enh_auth_token');
                const apiUrl = typeof window.getApiUrl === 'function' ? window.getApiUrl('/api/assignments/comment') : '/api/assignments/comment';
                const headers = {
                    'Content-Type': 'application/json',
                    'X-Client-Session': getAssClientSessionId()
                };
                if (token) headers['Authorization'] = 'Bearer ' + token;

                const res = await fetch(apiUrl, {
                    method: 'POST',
                    cache: 'no-store',
                    headers,
                    body: JSON.stringify({
                        id: postAssId,
                        name,
                        text,
                        slot: postSlot,
                        sessionId: getAssClientSessionId()
                    })
                });

                const json = await res.json().catch(() => null);
                if (!res.ok || !json || !json.success) {
                    const errMsg = (json && json.message) || `Comment post failed (HTTP ${res.status})`;
                    showToast(errMsg, true);
                    if (res.status === 403 && json && json.code === 'COMMENTS_DISABLED') {
                        commentsSettingsState.enabled = false;
                        syncDrawerSettingsUI();
                        renderAssignments(searchInput ? searchInput.value : '');
                    }
                    return;
                }

                if (json.settings && typeof json.settings === 'object') {
                    commentsSettingsState = { ...commentsSettingsState, ...json.settings };
                }

                const updatedComments = Array.isArray(json.comments) ? json.comments : [];
                serverCommentsCache[postAssId] = updatedComments;
                saveStoredComments(postAssId, updatedComments);

                const allAss = getCombinedAssignments(subjectKey);
                const assObj = allAss.find(a => a && a.id === postAssId);
                if (assObj) assObj.comments = updatedComments;

                if (activeCommentAssId === postAssId) {
                    renderDrawerComments(postAssId, activeCommentSlot);
                }
                renderAssignments(searchInput ? searchInput.value : '');

                if (textInput) textInput.value = '';
                showToast(json.message || 'Comment posted successfully!');
            } catch (err) {
                console.error('Error posting comment:', err);
                showToast(err.message || 'Network error while posting comment.', true);
            } finally {
                if (submitBtn) submitBtn.disabled = false;
            }
        });
    }

    // ---------------------------------------------------------
    // 16. Header Admin Upload Modal (Popup Alternative)
    // ---------------------------------------------------------
    const uploadModalBackdrop = document.getElementById('uploadModalBackdrop');
    const closeUploadModalBtn = document.getElementById('closeUploadModalBtn');
    const cancelUploadBtn = document.getElementById('cancelUploadBtn');
    const adminUploadForm = document.getElementById('adminUploadForm');
    const uploadQuestionPdfInput = document.getElementById('uploadQuestionPdf');
    const uploadAnswerPdfInput = document.getElementById('uploadAnswerPdf');
    const qPdfNameDisplay = document.getElementById('qPdfName');
    const aPdfNameDisplay = document.getElementById('aPdfName');

    const uploadModalTitleEl = document.getElementById('uploadModalTitle');
    const uploadEditingAssIdEl = document.getElementById('uploadEditingAssId');
    const qPdfCurrentHintEl = document.getElementById('qPdfCurrentHint');
    const uploadSubmitBtn = document.getElementById('uploadSubmitBtn');

    function openUploadModalForAdd() {
        if (!isAdminMode) {
            if (document.getElementById('adminToggleBtn')) document.getElementById('adminToggleBtn').click();
            return;
        }
        if (uploadEditingAssIdEl) uploadEditingAssIdEl.value = '';
        if (uploadModalTitleEl) uploadModalTitleEl.textContent = 'Upload New Assignment (Draft)';
        if (uploadSubmitBtn) uploadSubmitBtn.innerHTML = '<i class="fa-solid fa-floppy-disk"></i> Save to Draft';
        if (qPdfCurrentHintEl) {
            qPdfCurrentHintEl.style.display = 'none';
            qPdfCurrentHintEl.textContent = '';
        }
        if (adminUploadForm) adminUploadForm.reset();
        if (qPdfNameDisplay) qPdfNameDisplay.textContent = 'Choose Question PDF...';
        if (aPdfNameDisplay) aPdfNameDisplay.textContent = 'Choose Solution PDF (Optional)...';
        populateUploadSubjectSelect(subjectKey);
        updateUploadChapterDropdown(subjectKey);
        const chSel = document.getElementById('uploadChapterSelect');
        if (chSel && activeChapterId && activeChapterId !== 'all') {
            if (Array.from(chSel.options).some(o => o.value === activeChapterId)) {
                chSel.value = activeChapterId;
            }
        }
        if (uploadModalBackdrop) uploadModalBackdrop.classList.add('active');
    }

    function openUploadModalForEdit(assObj) {
        if (!requireAdmin('edit assignments')) return;
        if (!assObj) return;
        if (uploadEditingAssIdEl) uploadEditingAssIdEl.value = assObj.id || '';
        if (uploadModalTitleEl) uploadModalTitleEl.textContent = 'Edit Assignment (Admin)';
        if (uploadSubmitBtn) uploadSubmitBtn.innerHTML = '<i class="fa-solid fa-floppy-disk"></i> Save Changes';
        populateUploadSubjectSelect(subjectKey);
        updateUploadChapterDropdown(subjectKey);
        const chSel = document.getElementById('uploadChapterSelect');
        if (chSel && assObj.chapterId) chSel.value = assObj.chapterId;
        const numInput = document.getElementById('uploadAssNum');
        if (numInput) numInput.value = assObj.num || 1;
        const titleInput = document.getElementById('uploadAssTitle');
        if (titleInput) titleInput.value = assObj.title || '';
        const qNotesInput = document.getElementById('uploadQuestionNotes');
        if (qNotesInput) qNotesInput.value = '';
        const aNotesInput = document.getElementById('uploadAnswerNotes');
        if (aNotesInput) aNotesInput.value = '';
        if (qPdfNameDisplay) qPdfNameDisplay.textContent = assObj.questionFile ? `Current: ${assObj.questionFile}` : 'Choose New Question PDF (Optional)...';
        if (aPdfNameDisplay) aPdfNameDisplay.textContent = assObj.answerFile ? `Current: ${assObj.answerFile}` : 'Choose Solution PDF (Optional)...';
        if (qPdfCurrentHintEl) {
            qPdfCurrentHintEl.style.display = 'block';
            qPdfCurrentHintEl.textContent = 'Leave PDFs blank to keep existing files, or choose a new PDF to replace.';
        }
        if (uploadModalBackdrop) uploadModalBackdrop.classList.add('active');
    }

    if (openUploadModalBtn) {
        openUploadModalBtn.addEventListener('click', () => openUploadModalForAdd());
    }

    function closeUploadModal() {
        if (uploadModalBackdrop) uploadModalBackdrop.classList.remove('active');
        if (adminUploadForm) adminUploadForm.reset();
        if (uploadEditingAssIdEl) uploadEditingAssIdEl.value = '';
        if (qPdfCurrentHintEl) qPdfCurrentHintEl.style.display = 'none';
        if (qPdfNameDisplay) qPdfNameDisplay.textContent = 'Choose Question PDF...';
        if (aPdfNameDisplay) aPdfNameDisplay.textContent = 'Choose Solution PDF (Optional)...';
        if (window.supabaseRealtime && typeof window.supabaseRealtime.flushDeferredSync === 'function') {
            window.supabaseRealtime.flushDeferredSync().catch(() => {});
        }
    }

    if (closeUploadModalBtn) closeUploadModalBtn.addEventListener('click', closeUploadModal);
    if (cancelUploadBtn) cancelUploadBtn.addEventListener('click', closeUploadModal);
    if (uploadModalBackdrop) {
        uploadModalBackdrop.addEventListener('click', (e) => {
            if (e.target === uploadModalBackdrop) closeUploadModal();
        });
    }

    if (uploadQuestionPdfInput && qPdfNameDisplay) {
        uploadQuestionPdfInput.addEventListener('change', (e) => {
            if (e.target.files && e.target.files[0]) {
                const file = e.target.files[0];
                qPdfNameDisplay.textContent = '📄 ' + file.name;

                const titleInput = document.getElementById('uploadAssTitle');
                const numInput = document.getElementById('uploadAssNum');

                // Extract assignment number if present (e.g. "Assignment_1" -> 1)
                const numMatch = file.name.match(/(?:assignment|ass|a)[_\s-]*(\d+)/i) || file.name.match(/(\d+)/);
                if (numMatch && numInput && !numInput.value) {
                    numInput.value = parseInt(numMatch[1], 10);
                }

                if (titleInput && (!titleInput.value || titleInput.value.trim() === '')) {
                    // Clean filename into title (e.g., "Assignment_1_Matrices.pdf" -> "ASSIGNMENT 1: Matrices")
                    let cleanName = file.name.replace(/\.[^/.]+$/, '').replace(/[-_]/g, ' ').trim();
                    titleInput.value = cleanName;
                }
            }
        });
    }

    if (uploadAnswerPdfInput && aPdfNameDisplay) {
        uploadAnswerPdfInput.addEventListener('change', (e) => {
            if (e.target.files && e.target.files[0]) {
                aPdfNameDisplay.textContent = '📄 ' + e.target.files[0].name;
            }
        });
    }

    // Unit / Chapter Manager Modal Logic (Admin)
    const assUnitModalBackdrop = document.getElementById('assUnitModalBackdrop');
    const closeAssUnitModalBtn = document.getElementById('closeAssUnitModalBtn');
    const assUnitForm = document.getElementById('assUnitForm');
    const assEditingUnitIdEl = document.getElementById('assEditingUnitId');
    const assUnitLabelInput = document.getElementById('assUnitLabelInput');
    const assUnitTitleInput = document.getElementById('assUnitTitleInput');
    const cancelEditAssUnitBtn = document.getElementById('cancelEditAssUnitBtn');
    const assUnitsManagerList = document.getElementById('assUnitsManagerList');

    function resetAssUnitForm() {
        if (assEditingUnitIdEl) assEditingUnitIdEl.value = '';
        if (assUnitLabelInput) assUnitLabelInput.value = `Unit ${subjectChapters.length + 1}`;
        if (assUnitTitleInput) assUnitTitleInput.value = '';
        if (cancelEditAssUnitBtn) cancelEditAssUnitBtn.style.display = 'none';
    }

    function renderAssUnitsManagerList() {
        if (!assUnitsManagerList) return;
        if (!subjectChapters || subjectChapters.length === 0) {
            assUnitsManagerList.innerHTML = '<p style="color: var(--text-muted); font-size: 0.85rem; margin: 0;">No units added yet. Add Unit 1 above.</p>';
            return;
        }
        assUnitsManagerList.innerHTML = subjectChapters.map((ch, idx) => `
            <div class="ass-unit-manage-row">
                <div style="min-width:0; flex:1;">
                    <div style="font-weight:700; font-size:0.86rem; color:var(--text-dark); white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${escapeHtml(ch.title || ch.name || ch.unit)}</div>
                    <div style="font-size:0.75rem; color:var(--text-muted);">${escapeHtml(ch.unit || `Unit ${idx + 1}`)}</div>
                </div>
                <div style="display:flex; gap:4px; flex-shrink:0;">
                    <button type="button" class="ass-admin-mini-btn unit-mgr-up" data-idx="${idx}" ${idx === 0 ? 'disabled' : ''} title="Move Up"><i class="fa-solid fa-arrow-up"></i></button>
                    <button type="button" class="ass-admin-mini-btn unit-mgr-down" data-idx="${idx}" ${idx === subjectChapters.length - 1 ? 'disabled' : ''} title="Move Down"><i class="fa-solid fa-arrow-down"></i></button>
                    <button type="button" class="ass-admin-mini-btn unit-mgr-edit" data-idx="${idx}" title="Edit Unit"><i class="fa-solid fa-pen-to-square"></i></button>
                    <button type="button" class="ass-admin-mini-btn danger unit-mgr-del" data-idx="${idx}" title="Delete Unit"><i class="fa-solid fa-trash-can"></i></button>
                </div>
            </div>
        `).join('');

        assUnitsManagerList.querySelectorAll('.unit-mgr-edit').forEach(b => {
            b.addEventListener('click', () => {
                const ch = subjectChapters[Number(b.getAttribute('data-idx'))];
                if (!ch) return;
                if (assEditingUnitIdEl) assEditingUnitIdEl.value = ch.id || '';
                if (assUnitLabelInput) assUnitLabelInput.value = ch.unit || 'Unit 1';
                if (assUnitTitleInput) assUnitTitleInput.value = ch.name || ch.title || '';
                if (cancelEditAssUnitBtn) cancelEditAssUnitBtn.style.display = 'inline-flex';
            });
        });

        const moveUnit = (idx, dir) => {
            if (!requireAdmin('reorder units')) return;
            const swapIdx = idx + dir;
            if (swapIdx < 0 || swapIdx >= subjectChapters.length) return;
            const orderedIds = subjectChapters.map(c => c.id);
            const [moved] = orderedIds.splice(idx, 1);
            orderedIds.splice(swapIdx, 0, moved);
            if (window.catalogDraft && typeof window.catalogDraft.reorderChapters === 'function') {
                const res = window.catalogDraft.reorderChapters({
                    subjectId: subjectKey,
                    resourceType: 'notes',
                    orderedIds
                });
                if (res.ok) {
                    refreshAssignmentsFromCatalog().catch(() => {});
                    renderAssUnitsManagerList();
                    showToast('Units reordered in Draft.');
                }
            }
        };

        assUnitsManagerList.querySelectorAll('.unit-mgr-up').forEach(b => b.addEventListener('click', () => moveUnit(Number(b.getAttribute('data-idx')), -1)));
        assUnitsManagerList.querySelectorAll('.unit-mgr-down').forEach(b => b.addEventListener('click', () => moveUnit(Number(b.getAttribute('data-idx')), 1)));

        assUnitsManagerList.querySelectorAll('.unit-mgr-del').forEach(b => {
            b.addEventListener('click', async () => {
                if (!requireAdmin('delete unit')) return;
                const ch = subjectChapters[Number(b.getAttribute('data-idx'))];
                if (!ch) return;
                if (!(await customConfirm(`Delete unit "${ch.title || ch.name}"?`))) return;
                if (window.catalogDraft && typeof window.catalogDraft.deleteChapter === 'function') {
                    const res = window.catalogDraft.deleteChapter({
                        subjectId: subjectKey,
                        resourceType: 'notes',
                        chapterId: ch.id
                    });
                    if (res.ok) {
                        if (activeChapterId === ch.id) activeChapterId = 'all';
                        refreshAssignmentsFromCatalog().catch(() => {});
                        renderAssUnitsManagerList();
                        renderAdminUploadSection();
                        showToast('Unit removed in Draft.');
                    }
                }
            });
        });
    }

    function openAssUnitManagerModal() {
        if (!requireAdmin('manage units')) return;
        resetAssUnitForm();
        renderAssUnitsManagerList();
        if (assUnitModalBackdrop) assUnitModalBackdrop.classList.add('active');
    }

    function closeAssUnitModal() {
        if (assUnitModalBackdrop) assUnitModalBackdrop.classList.remove('active');
        resetAssUnitForm();
        if (window.supabaseRealtime && typeof window.supabaseRealtime.flushDeferredSync === 'function') {
            window.supabaseRealtime.flushDeferredSync().catch(() => {});
        }
    }

    if (closeAssUnitModalBtn) closeAssUnitModalBtn.addEventListener('click', closeAssUnitModal);
    if (cancelEditAssUnitBtn) cancelEditAssUnitBtn.addEventListener('click', resetAssUnitForm);
    if (assUnitModalBackdrop) {
        assUnitModalBackdrop.addEventListener('click', (e) => {
            if (e.target === assUnitModalBackdrop) closeAssUnitModal();
        });
    }
    if (assUnitForm) {
        assUnitForm.addEventListener('submit', (e) => {
            e.preventDefault();
            if (!requireAdmin('save unit')) return;
            const unitLabel = (assUnitLabelInput ? assUnitLabelInput.value : '').trim() || 'Unit 1';
            const unitName = (assUnitTitleInput ? assUnitTitleInput.value : '').trim();
            if (!unitName) {
                showToast('Please enter a chapter/unit name.', true);
                return;
            }
            const editingId = assEditingUnitIdEl ? assEditingUnitIdEl.value.trim() : '';
            const fullTitle = unitName.startsWith(unitLabel) ? unitName : `${unitLabel}: ${unitName}`;
            if (window.catalogDraft && typeof window.catalogDraft.saveChapter === 'function') {
                const res = window.catalogDraft.saveChapter({
                    subjectId: subjectKey,
                    resourceType: 'notes',
                    chapter: {
                        id: editingId || undefined,
                        unit: unitLabel,
                        name: unitName,
                        title: fullTitle
                    }
                });
                if (res.ok) {
                    resetAssUnitForm();
                    refreshAssignmentsFromCatalog().catch(() => {});
                    renderAssUnitsManagerList();
                    renderAdminUploadSection();
                    showToast(editingId ? 'Unit updated in Draft!' : 'Unit added in Draft!');
                } else {
                    showToast(res.message || 'Failed to save unit.', true);
                }
            }
        });
    }

    if (adminUploadForm) {
        adminUploadForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            if (!requireAdmin('upload assignments')) return;

            const editingAssId = uploadEditingAssIdEl ? uploadEditingAssIdEl.value.trim() : '';
            const targetSubjectKey = document.getElementById('uploadSubjectSelect').value;
            const targetChapterId = document.getElementById('uploadChapterSelect').value;
            const assNum = parseInt(document.getElementById('uploadAssNum').value, 10);
            const assTitle = document.getElementById('uploadAssTitle').value.trim();
            const qNotes = document.getElementById('uploadQuestionNotes').value.trim();
            const aNotes = document.getElementById('uploadAnswerNotes').value.trim();

            const qFile = uploadQuestionPdfInput ? uploadQuestionPdfInput.files[0] : null;
            const aFile = uploadAnswerPdfInput ? uploadAnswerPdfInput.files[0] : null;

            if (!editingAssId && !qFile) {
                showToast('Please select a Question PDF file!', true);
                return;
            }

            const submitBtn = adminUploadForm.querySelector('button[type="submit"]');
            const origHtml = submitBtn ? submitBtn.innerHTML : '';
            if (submitBtn) {
                submitBtn.disabled = true;
                submitBtn.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> ${editingAssId ? 'Saving...' : 'Publishing...'}`;
            }

            try {
                const matchedSub = typeof window.findCatalogSubject === 'function' ? window.findCatalogSubject(targetSubjectKey) : null;
                let targetChObj = matchedSub && Array.isArray(matchedSub.chapters)
                    ? matchedSub.chapters.find(c => c.id === targetChapterId)
                    : null;
                if (!targetChObj) {
                    targetChObj = subjectChapters.find(c => c.id === targetChapterId) || { unit: 'Unit 1', title: 'Unit 1' };
                }

                if (editingAssId) {
                    showToast('Saving assignment changes...');
                    await assignmentService.editAssignment({
                        assId: editingAssId,
                        targetSubjectKey: (matchedSub && matchedSub.id) || targetSubjectKey,
                        targetChapterId,
                        targetChObj,
                        assNum,
                        assTitle,
                        qFile,
                        aFile,
                        qNotes,
                        aNotes
                    });
                    closeUploadModal();
                    showToast('Assignment updated in Draft — click Publish Draft to go live.');
                } else {
                    showToast('Uploading assignment PDF files...');
                    await assignmentService.publishAssignment({
                        targetSubjectKey: (matchedSub && matchedSub.id) || targetSubjectKey,
                        targetChapterId,
                        targetChObj,
                        assNum,
                        assTitle,
                        qFile,
                        aFile,
                        qNotes,
                        aNotes
                    });
                    closeUploadModal();
                    showToast('Assignment saved in Draft — click Publish Draft to go live.');
                }

                if ((matchedSub && matchedSub.id === subjectKey) || targetSubjectKey === subjectKey) {
                    if (!editingAssId) activeChapterId = 'all';
                    await fetchAssignments();
                    renderChapterNav();
                    renderAssignments(searchInput ? searchInput.value : '');
                } else {
                    window.location.search = `?subject=${encodeURIComponent((matchedSub && matchedSub.id) || targetSubjectKey)}`;
                }
            } catch (err) {
                console.error(err);
                showToast(err.message || 'Error processing PDF file upload.', true);
            } finally {
                if (submitBtn) {
                    submitBtn.disabled = false;
                    if (origHtml) submitBtn.innerHTML = origHtml;
                }
            }
        });
    }

    // ---------------------------------------------------------
    // 17. Live Online Users Counter & Toast Helper
    // ---------------------------------------------------------
    const onlineUsersCountEl = document.getElementById('onlineUsersCount');
    if (onlineUsersCountEl) {
        let baseCount = parseInt(sessionStorage.getItem('online_users_count')) || Math.floor(Math.random() * 12) + 16;
        sessionStorage.setItem('online_users_count', baseCount);
        onlineUsersCountEl.textContent = baseCount;

        setInterval(() => {
            const delta = Math.floor(Math.random() * 3) - 1;
            baseCount = Math.max(12, Math.min(36, baseCount + delta));
            sessionStorage.setItem('online_users_count', baseCount);
            onlineUsersCountEl.textContent = baseCount;
        }, 5000);
    }

    let toastTimer = null;
    function showToast(message, isError = false) {
        const toast = document.getElementById('toast');
        const toastMessage = document.getElementById('toastMessage');
        if (!toast || !toastMessage || !message) return;

        const icon = toast.querySelector('i');
        if (icon) {
            icon.className = isError ? 'fa-solid fa-triangle-exclamation' : 'fa-solid fa-circle-check';
        }

        toastMessage.textContent = message;
        toast.style.background = isError ? '#ef4444' : '#0f172a';
        toast.style.display = 'flex';
        toast.classList.add('show');
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => {
            toast.classList.remove('show');
            setTimeout(() => {
                if (!toast.classList.contains('show')) toast.style.display = 'none';
            }, 300);
        }, 3200);
    }
    window.showToast = showToast;

    window.addEventListener('pageshow', () => {
        const t = document.getElementById('toast');
        if (t) { t.classList.remove('show'); t.style.display = 'none'; }
    });
    window.addEventListener('pagehide', () => {
        const t = document.getElementById('toast');
        if (t) { t.classList.remove('show'); t.style.display = 'none'; }
    });

    function customConfirm(message) {
        if (typeof window.customConfirm === 'function') {
            return window.customConfirm(message);
        }
        return Promise.resolve(confirm(message));
    }



function escapeHtml(str) {
    if (!str) return '';
    return String(str)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;");
}

function safeMediaUrl(url) {
    const val = String(url || '').trim();
    if (!val) return '';
    if (/^https?:\/\//i.test(val) || /^blob:/i.test(val)) return val;
    if (/^\/(?!\/)[^\s]+/.test(val)) return val;
    if (/^(assignments|notes|question_bank|uploads)\/[^\s]+/i.test(val)) {
        const supaBase = typeof window !== 'undefined' && window.APP_CONFIG && window.APP_CONFIG.SUPABASE_URL
            ? String(window.APP_CONFIG.SUPABASE_URL).replace(/\/+$/, '')
            : '';
        if (supaBase) {
            return `${supaBase}/storage/v1/object/public/academic-files/${val.replace(/^\/+/, '')}`;
        }
    }
    if (/^data:(application\/pdf|image\/(png|jpeg|jpg|webp));base64,/i.test(val)) return val;
    return '';
}

function sanitizePreviewHtml(html) {
    if (!html) return '';
    try {
        const doc = new DOMParser().parseFromString(String(html), 'text/html');
        doc.querySelectorAll('script, iframe, object, embed, svg, style, link, meta, base, form').forEach(el => el.remove());
        doc.querySelectorAll('*').forEach(el => {
            Array.from(el.attributes).forEach(attr => {
                const name = attr.name.toLowerCase();
                const val = String(attr.value || '').trim();
                if (name.startsWith('on') || name === 'srcdoc') {
                    el.removeAttribute(attr.name);
                } else if ((name === 'href' || name === 'src') && !safeMediaUrl(val)) {
                    el.removeAttribute(attr.name);
                }
            });
        });
        return doc.body ? doc.body.innerHTML : '';
    } catch {
        return escapeHtml(String(html));
    }
}

function renderAssignmentSubjectNotFound() {
    const homeHref = typeof NavigationManager !== 'undefined' ? NavigationManager.getHomeUrl() : '../login/index.html';
    if (subjectTitleEl) subjectTitleEl.textContent = 'Subject Not Found';
    if (subjectSubtitleEl) subjectSubtitleEl.textContent = 'Engineering Notes Hub';
    if (chapterNavSection) chapterNavSection.style.display = 'none';
    if (chapterNavPills) chapterNavPills.innerHTML = '';
    document.title = 'Subject Not Found | Engineering Notes Hub';

    const assignmentsListEl = document.getElementById('assignmentsList');
    if (assignmentsListEl) {
        assignmentsListEl.innerHTML = `
            <div class="no-assignments-card" style="text-align:center; padding:3rem 1.5rem;">
                <i class="fa-solid fa-circle-exclamation" style="font-size:3rem; color:#f59e0b; margin-bottom:1rem;"></i>
                <h3>Subject Not Found</h3>
                <p style="margin-bottom:1.5rem;">${rawSubjectParam ? `No subject matching "${escapeHtml(rawSubjectParam)}" was found.` : 'No subject was specified in the URL.'}</p>
                <a href="${escapeHtml(homeHref)}" class="action-btn" style="text-decoration:none; display:inline-flex; align-items:center; gap:8px; background:#2563eb; color:#fff; padding:10px 18px; border-radius:8px;">
                    <i class="fa-solid fa-house"></i> Back to Homepage
                </a>
            </div>
        `;
    }
}

// Initial Load & Realtime Sync (Instant local render + background cloud sync)
async function initAssignmentsPage() {
    if (!rawSubjectParam) {
        isInitialAssignmentsLoading = false;
        updateAdminUI();
        renderAssignmentSubjectNotFound();
        return;
    }

    const assignmentsListEl = document.getElementById('assignmentsList');
    const loadingHTML = (window.LoadingContentManager && typeof window.LoadingContentManager.getLoadingSpinnerHTML === 'function')
        ? window.LoadingContentManager.getLoadingSpinnerHTML('Loading latest assignments from Supabase...')
        : '<div style="text-align: center; padding: 40px; color: #64748b;"><i class="fa-solid fa-spinner fa-spin fa-2x"></i><p style="margin-top: 10px;">Loading latest assignments from Supabase...</p></div>';

    if (assignmentsListEl) {
        assignmentsListEl.innerHTML = loadingHTML;
    }

    const hasSyncedBefore = window.supabaseRealtime && typeof window.supabaseRealtime.hasSyncedCatalog === 'function'
        ? window.supabaseRealtime.hasSyncedCatalog()
        : false;

    if (hasSyncedBefore && !isSubjectNotFound && getCombinedAssignments(subjectKey).length > 0) {
        renderChapterNav();
        renderAssignments(searchInput ? searchInput.value : '');
    }

    if (window.supabaseRealtime && window.supabaseRealtime.pullLatest) {
        try {
            await window.supabaseRealtime.pullLatest(!hasSyncedBefore);
        } catch (e) {
            console.warn('Initial assignment storage pull:', e);
        }
    }

    if (typeof window.loadCustomSubjectsIntoData === 'function') {
        window.loadCustomSubjectsIntoData();
    }
    const resolvedAfterPull = resolveAssignmentSubject();
    if (!resolvedAfterPull) {
        isInitialAssignmentsLoading = false;
        isSubjectNotFound = true;
        renderAssignmentSubjectNotFound();
        renderAssignmentsBreadcrumb();
        return;
    }
    isSubjectNotFound = false;
    currentSubject = resolvedAfterPull;
    assignmentService.subjectKey = subjectKey;
    subjectChapters = currentSubject.chapters || [];
    if (subjectTitleEl) subjectTitleEl.textContent = currentSubject.title;
    if (subjectSubtitleEl) subjectSubtitleEl.textContent = currentSubject.subtitle;
    renderAssignmentsBreadcrumb();
    if (typeof NavigationManager !== 'undefined' && subjectKey) {
        NavigationManager.connectHeaderTabs(subjectKey, 'assignments');
    }
    document.title = `${currentSubject.title} - Assignments | Engineering Notes Hub`;

    try {
        await fetchAssignments();
    } catch (e) {
        console.warn('Background assignment fetch:', e);
    }

    isInitialAssignmentsLoading = false;
    allowMetricViewTracking = true;
    renderChapterNav();
    renderAssignments(searchInput ? searchInput.value : '');
    updateAdminUI();
}

initAssignmentsPage();

window.addEventListener('auth_state_changed', () => {
    isAdminMode = checkIsAdmin();
    updateAdminUI();
    fetchAssignments().then(() => {
        renderAssignments(searchInput ? searchInput.value : '');
        if (activeCommentAssId) {
            syncDrawerSettingsUI();
            renderDrawerComments(activeCommentAssId, activeCommentSlot);
        }
    }).catch(() => {});
});

async function refreshAssignmentsFromCatalog() {
    const refreshed = resolveAssignmentSubject();
    if (refreshed) {
        isSubjectNotFound = false;
        currentSubject = refreshed;
        assignmentService.subjectKey = subjectKey;
        subjectChapters = currentSubject.chapters || [];
        if (subjectTitleEl) subjectTitleEl.textContent = currentSubject.title;
        if (subjectSubtitleEl) subjectSubtitleEl.textContent = currentSubject.subtitle;
        renderAssignmentsBreadcrumb();
        if (typeof NavigationManager !== 'undefined' && subjectKey) {
            NavigationManager.connectHeaderTabs(subjectKey, 'assignments');
        }
        document.title = `${currentSubject.title} - Assignments | Engineering Notes Hub`;
    } else if (rawSubjectParam) {
        isSubjectNotFound = true;
        renderAssignmentSubjectNotFound();
        renderAssignmentsBreadcrumb();
        return;
    }
    populateUploadSubjectSelect(subjectKey);
    updateUploadChapterDropdown(subjectKey);
    await fetchAssignments();
    syncSettingsFromCatalogState();
    renderChapterNav();
    renderAssignments(searchInput ? searchInput.value : '');
    if (activeCommentAssId) {
        syncDrawerSettingsUI();
        renderDrawerComments(activeCommentAssId, activeCommentSlot);
    }
}

window.addEventListener('academicStateRefreshed', () => {
    refreshAssignmentsFromCatalog().catch(() => {});
});

if (window.supabaseRealtime) {
    window.supabaseRealtime.subscribe(() => {
        refreshAssignmentsFromCatalog().catch(() => {});
    });
}
});