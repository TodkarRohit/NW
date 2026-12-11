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
        const chapterSection = document.querySelector('.chapter-nav-section');
        const switcherSection = document.querySelector('.view-switcher-section');
        const colBanner = document.getElementById('columnHeaderBanner');
        if (searchRow) searchRow.style.display = blocked ? 'none' : '';
        if (chapterSection) chapterSection.style.display = blocked ? 'none' : '';
        if (switcherSection) switcherSection.style.display = blocked ? 'none' : '';
        if (colBanner) colBanner.style.display = blocked ? 'none' : '';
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
    const totalChaptersBadge = document.getElementById('totalChaptersBadge');

    function renderAssignmentsBreadcrumb() {
        if (!assignmentsBreadcrumb) return;
        const homeHref = typeof NavigationManager !== 'undefined' ? NavigationManager.getHomeUrl() : '../login/index.html';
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
    if (totalChaptersBadge) totalChaptersBadge.textContent = `${subjectChapters.length} Units`;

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
            const catalogItems = typeof window.getCatalogAssignments === 'function'
                ? window.getCatalogAssignments(this.subjectKey || rawSubjectParam)
                : [];
            const combinedMap = new Map();
            (Array.isArray(catalogItems) ? catalogItems : []).forEach(item => {
                if (item && item.id) combinedMap.set(item.id, item);
            });

            if (window.supabaseClient) {
                try {
                    const keysToQuery = this.getSubjectKeys();
                    if (keysToQuery.length > 0) {
                        const { data, error } = await window.supabaseClient
                            .from('assignments')
                            .select('*')
                            .in('subject_key', keysToQuery);

                        if (!error && Array.isArray(data)) {
                            data.forEach(row => {
                                if (!row || !row.id) return;
                                combinedMap.set(row.id, {
                                    id: row.id,
                                    chapterId: row.chapter_id,
                                    unit: row.unit,
                                    chapterTitle: row.chapter_title,
                                    num: row.num,
                                    title: row.title,
                                    questionFile: row.question_file,
                                    answerFile: row.answer_file,
                                    questionDataUrl: row.question_data_url,
                                    answerDataUrl: row.answer_data_url,
                                    views: row.views || 1,
                                    downloads: row.downloads || 0,
                                    isCustom: row.is_custom,
                                    comments: row.comments || [],
                                    questionPreview: row.question_preview,
                                    answerPreview: row.answer_preview
                                });
                            });
                        }
                    }
                } catch (e) {
                    console.warn('Supabase assignments table fetch notice:', e);
                }
            }

            this.dbAssignments = Array.from(combinedMap.values());
            return this.dbAssignments;
        }

        saveLocalCache() {
            // Catalog & Supabase backend hold authoritative assignment records
        }

        async publishAssignment(params) {
            if (!requireAdmin('publish assignments')) return null;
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
                chapterId: targetChapterId,
                unit: targetChObj ? (targetChObj.unit || 'Unit 1') : 'Unit 1',
                chapterTitle: targetChObj ? (targetChObj.name || targetChObj.title) : 'Unit 1',
                num: assNum,
                title: assTitle,
                questionFile: qFile.name,
                answerFile: safeAnswerFile,
                questionDataUrl: safeQuestionDataUrl,
                answerDataUrl: safeAnswerDataUrl,
                views: 1,
                downloads: 0,
                isCustom: true,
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

            try {
                const token = window.authService ? window.authService.getToken() : localStorage.getItem('enh_auth_token');
                const apiUrl = typeof window.getApiUrl === 'function' ? window.getApiUrl('/api/assignments/upsert') : '/api/assignments/upsert';
                const res = await fetch(apiUrl, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'Authorization': 'Bearer ' + (token || '')
                    },
                    body: JSON.stringify({
                        id: newAssId,
                        subject_key: targetSubjectKey,
                        chapter_id: targetChapterId,
                        unit: newAssignment.unit,
                        chapter_title: newAssignment.chapterTitle,
                        num: assNum,
                        title: assTitle,
                        question_file: qFile.name,
                        answer_file: safeAnswerFile,
                        question_data_url: safeQuestionDataUrl,
                        answer_data_url: safeAnswerDataUrl,
                        question_preview: newAssignment.questionPreview,
                        answer_preview: newAssignment.answerPreview,
                        views: 1,
                        downloads: 0,
                        is_custom: true,
                        comments: []
                    })
                });
                if (!res.ok) {
                    const errJson = await res.json().catch(() => ({ message: 'Failed to publish assignment' }));
                    const errMsg = errJson.message || `Publish failed with status ${res.status}`;
                    if (typeof showToast === 'function') showToast(errMsg, true);
                    else if (typeof window.showToast === 'function') window.showToast(errMsg, true);
                    throw new Error(errMsg);
                }
                const upsertJson = await res.json().catch(() => null);
                if (window.supabaseRealtime && typeof window.supabaseRealtime.broadcastUpdate === 'function') {
                    await window.supabaseRealtime.broadcastUpdate(upsertJson);
                }
            } catch (dbErr) {
                console.error('Database Insert Error:', dbErr);
                const errMsg = dbErr.message || 'Failed to publish assignment to backend';
                if (typeof showToast === 'function') showToast(errMsg, true);
                else if (typeof window.showToast === 'function') window.showToast(errMsg, true);
                throw dbErr;
            }

            this.dbAssignments.unshift(newAssignment);
            this.saveLocalCache();
            return newAssignment;
        }

        async updateSolution(assId, targetChapterId, aFile) {
            if (!requireAdmin('update assignment solution')) return;
            const targetItem = this.dbAssignments.find(a => a.id === assId);
            if (!targetItem) return;

            // DELETE OLD SOLUTION FILE FROM STORAGE TO FREE UP SPACE
            if (targetItem.answerDataUrl) {
                await StorageManager.removeFile(targetItem.answerDataUrl);
            }

            const aStoragePath = `assignments/${this.subjectKey}/${targetChapterId}/solutions/${Date.now()}_${aFile.name.replace(/[^a-zA-Z0-9.\-_]/g, '_')}`;
            const newUrl = await StorageManager.uploadWithFallback('academic-files', aStoragePath, aFile);

            const newPreview = `
                <div class="pdf-doc-view">
                    <div class="pdf-doc-title"><i class="fa-solid fa-file-pdf" style="color:#16a34a"></i> ${escapeHtml(aFile.name)}</div>
                    <p>Uploaded PDF Solution Document. Click Download below or Full View to inspect.</p>
                    <div class="pdf-doc-meta" style="margin-top:8px;">File size: ${formatFileSize(aFile.size)} • PDF Document</div>
                </div>
            `;

            try {
                const token = window.authService ? window.authService.getToken() : localStorage.getItem('enh_auth_token');
                const apiUrl = typeof window.getApiUrl === 'function' ? window.getApiUrl('/api/assignments/upsert') : '/api/assignments/upsert';
                const res = await fetch(apiUrl, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'Authorization': 'Bearer ' + (token || '')
                    },
                    body: JSON.stringify({
                        id: assId,
                        subject_key: this.subjectKey,
                        chapter_id: targetChapterId,
                        title: targetItem.title,
                        question_file: targetItem.questionFile,
                        question_data_url: targetItem.questionDataUrl,
                        answer_file: aFile.name,
                        answer_data_url: newUrl,
                        answer_preview: newPreview
                    })
                });

                if (!res.ok) {
                    const errJson = await res.json().catch(() => ({ message: 'Solution update failed' }));
                    const errMsg = errJson.message || `Solution update failed with status ${res.status}`;
                    console.warn('[updateAssignmentSolution] Backend returned HTTP ' + res.status + ':', errMsg);
                    if (typeof showToast === 'function') showToast(errMsg, true);
                    else if (typeof window.showToast === 'function') window.showToast(errMsg, true);
                    return;
                }
                const updJson = await res.json().catch(() => null);
                if (window.supabaseRealtime && typeof window.supabaseRealtime.broadcastUpdate === 'function') {
                    await window.supabaseRealtime.broadcastUpdate(updJson);
                }
            } catch (dbErr) {
                console.error('Database update solution error:', dbErr);
                const errMsg = dbErr.message || 'Database update solution error';
                if (typeof showToast === 'function') showToast(errMsg, true);
                else if (typeof window.showToast === 'function') window.showToast(errMsg, true);
                return;
            }

            targetItem.answerFile = aFile.name;
            targetItem.answerDataUrl = newUrl;
            targetItem.answerPreview = newPreview;
            this.saveLocalCache();
        }

        async deleteAssignment(assId) {
            if (!requireAdmin('delete assignments')) return;
            const targetAss = this.dbAssignments.find(a => a.id === assId);
            if (targetAss) {
                // DELETE BOTH QUESTION AND ANSWER FILES FROM STORAGE TO FREE UP SPACE
                if (targetAss.questionDataUrl) {
                    await StorageManager.removeFile(targetAss.questionDataUrl);
                }
                if (targetAss.answerDataUrl) {
                    await StorageManager.removeFile(targetAss.answerDataUrl);
                }
            }

            try {
                const token = window.authService ? window.authService.getToken() : localStorage.getItem('enh_auth_token');
                const apiUrl = typeof window.getApiUrl === 'function' ? window.getApiUrl('/api/assignments/delete') : '/api/assignments/delete';
                const res = await fetch(apiUrl, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'Authorization': 'Bearer ' + (token || '')
                    },
                    body: JSON.stringify({ id: assId })
                });
                if (!res.ok) {
                    const errJson = await res.json().catch(() => ({ message: 'Assignment deletion failed' }));
                    const errMsg = errJson.message || `Assignment deletion failed with status ${res.status}`;
                    console.warn('[deleteAssignment] Backend returned HTTP ' + res.status + ':', errMsg);
                    if (typeof showToast === 'function') showToast(errMsg, true);
                    else if (typeof window.showToast === 'function') window.showToast(errMsg, true);
                    return;
                }
                const delJson = await res.json().catch(() => null);
                if (window.supabaseRealtime && typeof window.supabaseRealtime.broadcastUpdate === 'function') {
                    await window.supabaseRealtime.broadcastUpdate(delJson);
                }
            } catch (e) {
                console.error('Database delete assignment error:', e);
                const errMsg = e.message || 'Database delete assignment error';
                if (typeof showToast === 'function') showToast(errMsg, true);
                else if (typeof window.showToast === 'function') window.showToast(errMsg, true);
                return;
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
                if (existing.questionDataUrl) {
                    await StorageManager.removeFile(existing.questionDataUrl);
                }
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
                if (existing.answerDataUrl) {
                    await StorageManager.removeFile(existing.answerDataUrl);
                }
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

            const token = window.authService ? window.authService.getToken() : localStorage.getItem('enh_auth_token');
            const apiUrl = typeof window.getApiUrl === 'function' ? window.getApiUrl('/api/assignments/upsert') : '/api/assignments/upsert';
            const res = await fetch(apiUrl, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': 'Bearer ' + (token || '')
                },
                body: JSON.stringify({
                    id: assId,
                    subject_key: targetSubjectKey,
                    chapter_id: targetChapterId,
                    unit: updatedUnit,
                    chapter_title: updatedChapterTitle,
                    num: assNum,
                    title: assTitle,
                    question_file: nextQFile,
                    answer_file: nextAFile,
                    question_data_url: nextQDataUrl,
                    answer_data_url: nextADataUrl,
                    question_preview: nextQPreview,
                    answer_preview: nextAPreview
                })
            });

            if (!res.ok) {
                const errJson = await res.json().catch(() => ({ message: 'Failed to update assignment' }));
                throw new Error(errJson.message || `Update failed with status ${res.status}`);
            }
            const upsertJson = await res.json().catch(() => null);
            if (window.supabaseRealtime && typeof window.supabaseRealtime.broadcastUpdate === 'function') {
                await window.supabaseRealtime.broadcastUpdate(upsertJson);
            }

            Object.assign(existing, {
                chapterId: targetChapterId,
                unit: updatedUnit,
                chapterTitle: updatedChapterTitle,
                num: assNum,
                title: assTitle,
                questionFile: nextQFile,
                answerFile: nextAFile,
                questionDataUrl: nextQDataUrl,
                answerDataUrl: nextADataUrl,
                questionPreview: nextQPreview,
                answerPreview: nextAPreview
            });
            return existing;
        }

        async reorderAssignments(orderedIds) {
            if (!requireAdmin('reorder assignments')) return false;
            if (window.supabaseRealtime && typeof window.supabaseRealtime.apiPost === 'function') {
                const res = await window.supabaseRealtime.apiPost('/api/assignments/reorder', {
                    subjectKey: this.subjectKey,
                    orderedIds
                });
                if (!res.ok) {
                    if (!res.conflict && typeof showToast === 'function') {
                        showToast(res.message || 'Failed to reorder assignments.', true);
                    }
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
    const chapterNavPills = document.getElementById('chapterNavPills');

    function renderChapterNav() {
        if (!chapterNavPills) return;
        chapterNavPills.innerHTML = '';

        const allAssignments = getCombinedAssignments(subjectKey);

        // 'All Chapters' Pill
        const allPill = document.createElement('button');
        allPill.type = 'button';
        allPill.className = `chapter-pill ${activeChapterId === 'all' ? 'active' : ''}`;
        allPill.innerHTML = `
            <i class="fa-solid fa-list-check"></i>
            <span class="chapter-pill-title">All Chapters</span>
            <span class="chapter-pill-badge">${allAssignments.length}</span>
        `;
        allPill.addEventListener('click', () => {
            activeChapterId = 'all';
            renderChapterNav();
            renderAssignments();
            updateUploadChapterDropdown();
        });
        chapterNavPills.appendChild(allPill);

        // Individual Chapter Pills
        subjectChapters.forEach((ch, idx) => {
            const count = allAssignments.filter(a => a && (a.chapterId === ch.id || a.unit === ch.unit || a.chapterTitle === ch.title)).length;
            const pill = document.createElement('button');
            pill.type = 'button';
            pill.className = `chapter-pill ${activeChapterId === ch.id ? 'active' : ''}`;

            const displayTitle = ch.title || (ch.name ? `${ch.unit || `Unit ${idx + 1}`}: ${ch.name}` : `Unit ${idx + 1}`);

            pill.innerHTML = `
                <i class="fa-solid fa-folder-open"></i>
                <span class="chapter-pill-title" title="${escapeHtml(ch.title)}">${escapeHtml(displayTitle)}</span>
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
        if (typeof NavigationManager !== 'undefined' && subjectKey) {
            NavigationManager.connectHeaderTabs(subjectKey, 'assignments');
        }

        renderAdminUploadSection();
        renderChapterNav();
        renderAssignments(searchInput ? searchInput.value : '');
        updateUploadChapterDropdown();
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
            visBtn.addEventListener('click', async () => {
                if (!requireAdmin('change assignment visibility')) return;
                if (!window.supabaseRealtime || typeof window.supabaseRealtime.apiPost !== 'function') {
                    showToast('Catalog sync service unavailable.', true);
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
                visBtn.disabled = true;
                try {
                    const res = await window.supabaseRealtime.apiPost('/api/catalog/subjects', payload);
                    if (res.ok) {
                        showToast(nextEnable
                            ? 'Assignments published live! Public users can now open Assignments.'
                            : 'Assignments set to Coming Soon for public users (Admin access stays active).');
                        await refreshAssignmentsFromCatalog();
                        renderAdminUploadSection();
                    } else if (!res.conflict) {
                        showToast(res.message || 'Failed to update visibility.', true);
                    }
                } finally {
                    visBtn.disabled = false;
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

                    showToast('Assignment published successfully under ' + (targetChObj ? targetChObj.unit || 'chapter' : 'chapter') + '!');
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
    // 9. Persistent Counts & Comments Helper
    // ---------------------------------------------------------
    function getStoredCounts(assId, defaultViews, defaultDownloads) {
        const stored = localStorage.getItem(`counts_${assId}`);
        if (stored) {
            return JSON.parse(stored);
        }
        return { views: defaultViews || 1, downloads: defaultDownloads || 0 };
    }

    function saveStoredCounts(assId, counts) {
        safeLocalStorageSetItem(`counts_${assId}`, JSON.stringify(counts));
    }

    function getStoredComments(assId, defaultComments) {
        const stored = localStorage.getItem(`comments_${assId}`);
        if (stored) {
            return JSON.parse(stored);
        }
        return defaultComments || [];
    }

    function saveStoredComments(assId, comments) {
        safeLocalStorageSetItem(`comments_${assId}`, JSON.stringify(comments));
    }

    // ---------------------------------------------------------
    // 10. Render Assignments List
    // ---------------------------------------------------------
    const assignmentsContainer = document.getElementById('assignmentsList');

    function renderAssignments(filterTerm = '') {
        if (!assignmentsContainer) return;
        assignmentsContainer.innerHTML = '';

        syncPublicDisabledSections();
        if (isAssignmentsDisabledForPublic()) {
            const homeHref = typeof NavigationManager !== 'undefined' ? NavigationManager.getHomeUrl() : '../login/index.html';
            const notesHref = (typeof NavigationManager !== 'undefined' && currentSubject.id) ? NavigationManager.getNotesUrl(currentSubject.id) : homeHref;
            const hasNotes = !currentSubject.comingSoon && (!currentSubject.resources || currentSubject.resources.notes !== false);
            assignmentsContainer.innerHTML = `
                <div class="empty-assignments-box">
                    <i class="fa-solid fa-hourglass-half"></i>
                    <h3>Assignments Coming Soon — ${escapeHtml(currentSubject.title)}</h3>
                    <p>Assignments for this subject are currently marked Coming Soon by the admin. Check Study Notes or return to the subject directory.</p>
                    <div style="margin-top: 1.25rem; display: inline-flex; gap: 10px; flex-wrap: wrap; justify-content: center;">
                        <a href="${escapeHtml(homeHref)}" class="action-btn primary-btn" style="padding: 10px 18px; border-radius: 9999px; text-decoration: none;">
                            <i class="fa-solid fa-arrow-left"></i> Back to Subjects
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

        filteredList.forEach((ass, assIdx) => {
            const counts = getStoredCounts(ass.id, ass.views, ass.downloads);
            const comments = getStoredComments(ass.id, ass.comments);

            if (!sessionStorage.getItem(`viewed_${ass.id}`)) {
                counts.views += 1;
                saveStoredCounts(ass.id, counts);
                sessionStorage.setItem(`viewed_${ass.id}`, 'true');
            }

            const card = document.createElement('div');
            card.id = ass.id;
            card.className = 'assignment-card';
            card.setAttribute('data-id', ass.id);

            const matchedCh = subjectChapters.find(c => c.id === ass.chapterId);
            const unitTag = ass.unit || (matchedCh && (matchedCh.unit || matchedCh.title)) || 'Unit 1';
            const safeAssId = escapeHtml(ass.id);
            const safeUnitTag = escapeHtml(unitTag);
            const safeAssNum = escapeHtml(ass.num || (assIdx + 1));
            const safeChapterId = escapeHtml(ass.chapterId || 'unit-1');

            const adminDeleteBtnHtml = isAdminMode ? `
                <button class="action-btn admin-delete-btn" data-id="${safeAssId}" title="Delete Assignment (Admin)">
                    <i class="fa-solid fa-trash-can"></i> Delete
                </button>
            ` : '';

            const hasAnswer = !!(ass.answerFile || ass.answerDataUrl);

            const answerBoxHtml = hasAnswer ? `
                <div class="qa-box answer-box">
                    <div class="qa-top-bar">
                        <span class="tag-badge">ASSIGNMENT ${safeAssNum} • ${safeUnitTag} ANSWER</span>
                        <div class="file-title-bar" title="${escapeHtml(ass.title)}">${escapeHtml(ass.title)}</div>
                    </div>

                    <!-- PDF Preview Box -->
                    <div class="pdf-preview-box">
                        <div class="pdf-header-controls">
                            <span><i class="fa-solid fa-file-pdf" style="color:#4ade80"></i> Solution Document Preview</span>
                            <div class="pdf-controls-group">
                                <button class="pdf-control-btn view-pdf-btn" data-file="${escapeHtml(ass.answerFile)}" data-id="${safeAssId}" data-type="answer">
                                    <i class="fa-solid fa-expand"></i> Full View
                                </button>
                            </div>
                        </div>
                        <div class="pdf-body-content">
                            ${sanitizePreviewHtml(ass.answerPreview) || '<p>Solution Available</p>'}
                        </div>
                    </div>

                    <!-- File Name Indicator -->
                    <div class="file-name-bar">
                        <i class="fa-solid fa-file-pdf" style="color:#16a34a"></i> <span>${escapeHtml(ass.answerFile)}</span>
                    </div>

                    <!-- Action Toolbar -->
                    <div class="action-toolbar">
                        <button class="action-btn download-btn" data-id="${safeAssId}" data-file="${escapeHtml(ass.answerFile)}" data-type="answer">
                            <i class="fa-solid fa-download"></i> Download
                        </button>
                        <button class="action-btn comment-btn" data-id="${safeAssId}" data-title="${escapeHtml(ass.title)}">
                            <i class="fa-solid fa-comment-dots"></i> Comment (${comments.length})
                        </button>
                        ${isAdminMode ? `
                            <button class="action-btn admin-upload-solution-btn" data-id="${safeAssId}" data-chapter="${safeChapterId}" style="background:rgba(16,185,129,0.15); color:#10b981; border:1px solid rgba(16,185,129,0.3);">
                                <i class="fa-solid fa-pen-to-square"></i> Update Solution
                            </button>
                        ` : ''}
                        ${adminDeleteBtnHtml}
                        <div class="count-badge">
                            <span><i class="fa-solid fa-eye" style="color:#16a34a"></i> ${counts.views} views</span>
                            <span>•</span>
                            <span id="dl-count-a-${safeAssId}"><i class="fa-solid fa-cloud-arrow-down" style="color:#16a34a"></i> ${counts.downloads} downloads</span>
                        </div>
                    </div>
                </div>
            ` : `
                <div class="qa-box answer-box pending-answer-box">
                    <div class="qa-top-bar">
                        <span class="tag-badge pending-tag" style="background:rgba(245,158,11,0.2); color:#f59e0b; border:1px solid rgba(245,158,11,0.4);">
                            <i class="fa-solid fa-clock"></i> SOLUTION PENDING
                        </span>
                        <div class="file-title-bar" title="${escapeHtml(ass.title)}">${escapeHtml(ass.title)}</div>
                    </div>

                    <!-- PDF Preview Box -->
                    <div class="pdf-preview-box">
                        <div class="pdf-header-controls">
                            <span><i class="fa-solid fa-clock" style="color:#f59e0b"></i> Solution Pending</span>
                        </div>
                        <div class="pdf-body-content">
                            <div class="pdf-doc-view" style="text-align:center; padding:1.75rem 1rem;">
                                <i class="fa-solid fa-hourglass-half" style="font-size:2.2rem; color:#f59e0b; margin-bottom:0.6rem;"></i>
                                <div class="pdf-doc-title" style="color: var(--text-dark); font-weight:600; font-size:1.05rem;">Solution Document Coming Soon</div>
                                <p style="font-size:0.85rem; color: var(--text-muted); margin-top:6px;">Question PDF is available. Faculty/Admin will upload the solution PDF here soon.</p>
                            </div>
                        </div>
                    </div>

                    <!-- File Name Indicator -->
                    <div class="file-name-bar" style="color:#94a3b8; font-style:italic;">
                        <i class="fa-solid fa-file-circle-xmark" style="color:#f59e0b"></i> <span>No solution PDF attached yet</span>
                    </div>

                    <!-- Action Toolbar -->
                    <div class="action-toolbar">
                        ${isAdminMode ? `
                            <button class="action-btn admin-upload-solution-btn" data-id="${safeAssId}" data-chapter="${safeChapterId}" style="background:#16a34a; color:#ffffff; font-weight:600;">
                                <i class="fa-solid fa-cloud-arrow-up"></i> Upload Solution PDF
                            </button>
                        ` : `
                            <button class="action-btn" disabled style="opacity:0.5; cursor:not-allowed;">
                                <i class="fa-solid fa-clock"></i> Solution Pending
                            </button>
                        `}
                        <button class="action-btn comment-btn" data-id="${safeAssId}" data-title="${escapeHtml(ass.title)}">
                            <i class="fa-solid fa-comment-dots"></i> Comment (${comments.length})
                        </button>
                        ${adminDeleteBtnHtml}
                    </div>
                </div>
            `;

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

            card.innerHTML = `
                ${adminCardHeaderHtml}
                <div class="qa-grid">
                    <!-- LEFT BOX: QUESTION BOX -->
                    <div class="qa-box question-box">
                        <div class="qa-top-bar">
                            <span class="tag-badge">ASSIGNMENT ${safeAssNum} • ${safeUnitTag} QUESTION</span>
                            <div class="file-title-bar" title="${escapeHtml(ass.title)}">${escapeHtml(ass.title)}</div>
                        </div>

                        <!-- PDF Preview Box -->
                        <div class="pdf-preview-box">
                            <div class="pdf-header-controls">
                                <span><i class="fa-solid fa-file-pdf" style="color:#38bdf8"></i> Question Document Preview</span>
                                <div class="pdf-controls-group">
                                    <button class="pdf-control-btn view-pdf-btn" data-file="${escapeHtml(ass.questionFile)}" data-id="${safeAssId}" data-type="question">
                                        <i class="fa-solid fa-expand"></i> Full View
                                    </button>
                                </div>
                            </div>
                            <div class="pdf-body-content">
                                ${sanitizePreviewHtml(ass.questionPreview)}
                            </div>
                        </div>

                        <!-- File Name Indicator -->
                        <div class="file-name-bar">
                            <i class="fa-solid fa-file-pdf" style="color:#0284c7"></i> <span>${escapeHtml(ass.questionFile)}</span>
                        </div>

                        <!-- Action Toolbar -->
                        <div class="action-toolbar">
                            <button class="action-btn download-btn" data-id="${safeAssId}" data-file="${escapeHtml(ass.questionFile)}" data-type="question">
                                <i class="fa-solid fa-download"></i> Download
                            </button>
                            <button class="action-btn comment-btn" data-id="${safeAssId}" data-title="${escapeHtml(ass.title)}">
                                <i class="fa-solid fa-comment-dots"></i> Comment (${comments.length})
                            </button>
                            <button class="action-btn share-btn" data-id="${safeAssId}">
                                <i class="fa-solid fa-share-nodes"></i> Share
                            </button>
                            ${adminDeleteBtnHtml}
                            <div class="count-badge">
                                <span><i class="fa-solid fa-eye" style="color:#0284c7"></i> ${counts.views} views</span>
                                <span>•</span>
                                <span id="dl-count-q-${safeAssId}"><i class="fa-solid fa-cloud-arrow-down" style="color:#2563eb"></i> ${counts.downloads} downloads</span>
                            </div>
                        </div>
                    </div>

                    <!-- RIGHT BOX: ANSWER BOX -->
                    ${answerBoxHtml}
                </div>
            `;

            assignmentsContainer.appendChild(card);
        });

        attachActionListeners();
    }

    // ---------------------------------------------------------
    // 11. Tab Switcher Handling (Both / Questions / Answers)
    // ---------------------------------------------------------
    const tabButtons = document.querySelectorAll('.tab-btn');
    const columnHeaderBanner = document.getElementById('columnHeaderBanner');

    tabButtons.forEach(btn => {
        btn.addEventListener('click', () => {
            tabButtons.forEach(b => b.classList.remove('active'));
            btn.classList.add('active');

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

            if (columnHeaderBanner) {
                if (viewMode === 'questions') {
                    columnHeaderBanner.style.display = 'block';
                    columnHeaderBanner.innerHTML = '<div class="col-banner question-banner"><i class="fa-solid fa-file-circle-question"></i> Questions View</div>';
                } else if (viewMode === 'answers') {
                    columnHeaderBanner.style.display = 'block';
                    columnHeaderBanner.innerHTML = '<div class="col-banner answer-banner"><i class="fa-solid fa-file-circle-check"></i> Answers View</div>';
                } else {
                    columnHeaderBanner.style.display = 'grid';
                    columnHeaderBanner.innerHTML = `
                        <div class="col-banner question-banner"><i class="fa-solid fa-file-circle-question"></i> Questions</div>
                        <div class="banner-chevron"><i class="fa-solid fa-angle-right"></i></div>
                        <div class="col-banner answer-banner"><i class="fa-solid fa-file-circle-check"></i> Answers</div>
                    `;
                }
            }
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

    function attachActionListeners() {
        // Download Buttons
        document.querySelectorAll('.download-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                const assId = btn.getAttribute('data-id');
                const fileName = btn.getAttribute('data-file');
                const type = btn.getAttribute('data-type');

                const allAss = getCombinedAssignments(subjectKey);
                const assObj = allAss.find(a => a.id === assId);

                const safeUrl = safeMediaUrl(type === 'question' ? assObj?.questionDataUrl : assObj?.answerDataUrl);
                if (assObj && safeUrl) {
                    const counts = getStoredCounts(assId, assObj.views, assObj.downloads);
                    counts.downloads += 1;
                    saveStoredCounts(assId, counts);

                    const qBadge = document.getElementById(`dl-count-q-${assId}`);
                    const aBadge = document.getElementById(`dl-count-a-${assId}`);
                    if (qBadge) qBadge.innerHTML = `<i class="fa-solid fa-cloud-arrow-down" style="color:#2563eb"></i> ${counts.downloads} downloads`;
                    if (aBadge) aBadge.innerHTML = `<i class="fa-solid fa-cloud-arrow-down" style="color:#16a34a"></i> ${counts.downloads} downloads`;

                    const link = document.createElement('a');
                    link.href = safeUrl;
                    link.download = fileName || 'assignment.pdf';
                    document.body.appendChild(link);
                    link.click();
                    document.body.removeChild(link);
                    showToast(`Downloading ${fileName}...`);
                    return;
                }

                showToast('No PDF uploaded for this assignment yet.', true);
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
        const reorderAss = async (assId, dir) => {
            if (!requireAdmin('reorder assignments')) return;
            const list = getCombinedAssignments(subjectKey);
            const idx = list.findIndex(a => a && a.id === assId);
            const swapIdx = idx + dir;
            if (idx < 0 || swapIdx < 0 || swapIdx >= list.length) return;
            const orderedIds = list.map(a => a.id);
            const [moved] = orderedIds.splice(idx, 1);
            orderedIds.splice(swapIdx, 0, moved);
            const ok = await assignmentService.reorderAssignments(orderedIds);
            if (ok) {
                showToast('Assignments reordered.');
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

        // Admin Upload / Update Solution PDF Buttons
        document.querySelectorAll('.admin-upload-solution-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                if (!isAdminMode) return;
                const assId = btn.getAttribute('data-id');
                const targetChapterId = btn.getAttribute('data-chapter') || 'dsa-u1';

                const hiddenInput = document.createElement('input');
                hiddenInput.type = 'file';
                hiddenInput.accept = '.pdf';
                hiddenInput.onchange = async (e) => {
                    const file = e.target.files[0];
                    if (!file) return;

                    try {
                        showToast('Uploading solution PDF...');
                        await assignmentService.updateSolution(assId, targetChapterId, file);
                        renderAssignments(searchInput ? searchInput.value : '');
                        showToast('Solution PDF uploaded & attached successfully!');
                    } catch (err) {
                        console.error('Error updating solution:', err);
                        showToast('Failed to upload solution PDF', true);
                    }
                };
                hiddenInput.click();
            });
        });

        // Comment Buttons
        document.querySelectorAll('.comment-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                const assId = btn.getAttribute('data-id');
                const assTitle = btn.getAttribute('data-title');
                activeCommentAssId = assId;
                openCommentDrawer(assId, assTitle);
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

    async function deleteCustomAssignment(sKey, assId) {
        try {
            await assignmentService.deleteAssignment(assId);
            showToast('Assignment and storage files deleted successfully.');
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
    const closeCommentDrawer = document.getElementById('closeCommentDrawer');
    const commentModalTitle = document.getElementById('commentModalTitle');
    const commentsList = document.getElementById('commentsList');
    const commentForm = document.getElementById('commentForm');

    function openCommentDrawer(assId, title) {
        if (!commentModalBackdrop) return;
        if (commentModalTitle) commentModalTitle.textContent = `Discussion: ${title}`;
        renderDrawerComments(assId);
        commentModalBackdrop.removeAttribute('inert');
        commentModalBackdrop.setAttribute('aria-hidden', 'false');
        commentModalBackdrop.classList.add('active');
    }

    function closeCommentDrawerHandler() {
        if (!commentModalBackdrop) return;
        commentModalBackdrop.classList.remove('active');
        commentModalBackdrop.setAttribute('aria-hidden', 'true');
        commentModalBackdrop.setAttribute('inert', '');
        activeCommentAssId = null;
    }

    if (closeCommentDrawer) closeCommentDrawer.addEventListener('click', closeCommentDrawerHandler);
    if (commentModalBackdrop) {
        commentModalBackdrop.addEventListener('click', (e) => {
            if (e.target === commentModalBackdrop) closeCommentDrawerHandler();
        });
    }

    function renderDrawerComments(assId) {
        if (!commentsList) return;
        commentsList.innerHTML = '';

        const allAss = getCombinedAssignments(subjectKey);
        const assObj = allAss.find(a => a.id === assId);
        const defaultComments = assObj ? assObj.comments : [];
        const comments = getStoredComments(assId, defaultComments);

        if (comments.length === 0) {
            commentsList.innerHTML = `
                <div style="text-align:center; padding:2.5rem 1rem; color:#94a3b8;">
                    <i class="fa-regular fa-comments" style="font-size:2.5rem; margin-bottom:0.75rem; color:#cbd5e1;"></i>
                    <p>No comments yet. Be the first to leave a solution query or note!</p>
                </div>
            `;
            return;
        }

        comments.forEach(c => {
            const item = document.createElement('div');
            item.className = 'comment-item';
            item.innerHTML = `
                <div class="comment-author">
                    <span><i class="fa-solid fa-user-circle"></i> ${escapeHtml(c.name)}</span>
                    <span class="comment-date">${escapeHtml(c.date)}</span>
                </div>
                <div class="comment-text">${escapeHtml(c.text)}</div>
            `;
            commentsList.appendChild(item);
        });
    }

    if (commentForm) {
        commentForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            if (!activeCommentAssId) return;

            const nameInput = document.getElementById('authorNameInput');
            const textInput = document.getElementById('commentTextInput');

            const name = nameInput.value.trim() || 'Anonymous Student';
            const text = textInput.value.trim();

            if (!text) return;

            const submitBtn = commentForm.querySelector('button[type="submit"]');
            if (submitBtn) submitBtn.disabled = true;

            try {
                const allAss = getCombinedAssignments(subjectKey);
                const assObj = allAss.find(a => a.id === activeCommentAssId);
                const defaultComments = assObj ? (assObj.comments || []) : [];
                const comments = getStoredComments(activeCommentAssId, defaultComments);

                comments.push({
                    name: name,
                    text: text,
                    date: 'Just now'
                });

                if (assObj && assObj.isCustom) {
                    assObj.comments = comments;
                    try {
                        const token = window.authService ? window.authService.getToken() : localStorage.getItem('enh_auth_token');
                        const apiUrl = typeof window.getApiUrl === 'function' ? window.getApiUrl('/api/assignments/upsert') : '/api/assignments/upsert';
                        const res = await fetch(apiUrl, {
                            method: 'POST',
                            headers: {
                                'Content-Type': 'application/json',
                                'Authorization': 'Bearer ' + (token || '')
                            },
                            body: JSON.stringify({
                                id: activeCommentAssId,
                                comments: comments
                            })
                        });
                        if (!res.ok) {
                            const errJson = await res.json().catch(() => ({ message: 'Comment sync failed' }));
                            const errMsg = errJson.message || `Comment sync failed with status ${res.status}`;
                            console.warn('[Comment Sync] Backend returned HTTP ' + res.status + ':', errMsg);
                            showToast(errMsg, true);
                        }
                    } catch (err) {
                        console.error('Error updating comments in Supabase:', err);
                        showToast(err.message || 'Error syncing comment with backend', true);
                    }
                } else {
                    saveStoredComments(activeCommentAssId, comments);
                }

                renderDrawerComments(activeCommentAssId);
                renderAssignments(searchInput ? searchInput.value : '');

                textInput.value = '';
                showToast('Comment posted successfully!');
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
        if (uploadModalTitleEl) uploadModalTitleEl.textContent = 'Upload New Assignment (Admin)';
        if (uploadSubmitBtn) uploadSubmitBtn.innerHTML = '<i class="fa-solid fa-cloud-arrow-up"></i> Save &amp; Publish Assignment';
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

        const moveUnit = async (idx, dir) => {
            if (!requireAdmin('reorder units')) return;
            const swapIdx = idx + dir;
            if (swapIdx < 0 || swapIdx >= subjectChapters.length) return;
            const orderedIds = subjectChapters.map(c => c.id);
            const [moved] = orderedIds.splice(idx, 1);
            orderedIds.splice(swapIdx, 0, moved);
            if (window.supabaseRealtime && typeof window.supabaseRealtime.apiPost === 'function') {
                const res = await window.supabaseRealtime.apiPost('/api/catalog/chapters/reorder', {
                    subjectId: subjectKey,
                    resourceType: 'notes',
                    orderedIds
                });
                if (res.ok) {
                    await refreshAssignmentsFromCatalog();
                    renderAssUnitsManagerList();
                    showToast('Units reordered.');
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
                if (window.supabaseRealtime && typeof window.supabaseRealtime.apiPost === 'function') {
                    const res = await window.supabaseRealtime.apiPost('/api/catalog/chapters/delete', {
                        subjectId: subjectKey,
                        resourceType: 'notes',
                        chapterId: ch.id
                    });
                    if (res.ok) {
                        if (activeChapterId === ch.id) activeChapterId = 'all';
                        await refreshAssignmentsFromCatalog();
                        renderAssUnitsManagerList();
                        renderAdminUploadSection();
                        showToast('Unit deleted.');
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
    }

    if (closeAssUnitModalBtn) closeAssUnitModalBtn.addEventListener('click', closeAssUnitModal);
    if (cancelEditAssUnitBtn) cancelEditAssUnitBtn.addEventListener('click', resetAssUnitForm);
    if (assUnitModalBackdrop) {
        assUnitModalBackdrop.addEventListener('click', (e) => {
            if (e.target === assUnitModalBackdrop) closeAssUnitModal();
        });
    }
    if (assUnitForm) {
        assUnitForm.addEventListener('submit', async (e) => {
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
            if (window.supabaseRealtime && typeof window.supabaseRealtime.apiPost === 'function') {
                const res = await window.supabaseRealtime.apiPost('/api/catalog/chapters', {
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
                    await refreshAssignmentsFromCatalog();
                    renderAssUnitsManagerList();
                    renderAdminUploadSection();
                    showToast(editingId ? 'Unit updated!' : 'Unit added!');
                } else if (!res.conflict) {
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
                    showToast('Assignment Updated Successfully!');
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
                    showToast('Assignment Published Successfully!');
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
    if (totalChaptersBadge) totalChaptersBadge.textContent = '0 Units';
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
    updateAdminUI();
    if (!rawSubjectParam) {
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

    if (hasSyncedBefore && !isSubjectNotFound) {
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
    if (totalChaptersBadge) totalChaptersBadge.textContent = `${subjectChapters.length} Units`;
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

    renderChapterNav();
    renderAssignments(searchInput ? searchInput.value : '');
    updateAdminUI();
}

initAssignmentsPage();

window.addEventListener('auth_state_changed', () => {
    isAdminMode = checkIsAdmin();
    updateAdminUI();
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
        if (totalChaptersBadge) totalChaptersBadge.textContent = `${subjectChapters.length} Units`;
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
    renderChapterNav();
    renderAssignments(searchInput ? searchInput.value : '');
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