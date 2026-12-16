// Engineering Notes Hub - Resource Viewer & Upload Management Script

document.addEventListener('DOMContentLoaded', () => {
    function formatFileSize(bytes) {
        const size = Number(bytes) || 0;
        if (size < 1024) return `${size} B`;
        const kb = size / 1024;
        if (kb < 1024) return `${kb.toFixed(1)} KB`;
        return `${(kb / 1024).toFixed(2)} MB`;
    }

    function getDisplayFileName(rawName, rawUrl) {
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
        return candidate || 'document.pdf';
    }

    function formatUnitDisplayTitle(rawTitle) {
        return String(rawTitle || '')
            .trim()
            .replace(/^((?:Unit|Chapter|Module|Mod)\s*\d+)\s*:\s*/i, '$1: ')
            .replace(/\s+:\s*$/, '')
            .replace(/\s+:\s+/g, ': ');
    }

    function dedupeFileList(files) {
        const seen = new Set();
        const result = [];
        (Array.isArray(files) ? files : []).forEach((f) => {
            if (!f || typeof f !== 'object') return;
            const rawUrl = String(f.url || f.data || '').split('?')[0].trim().toLowerCase();
            const cleanName = getDisplayFileName(f.name, f.url || f.data).toLowerCase();
            const key = `${cleanName}|${rawUrl}`;
            if (seen.has(key) || (cleanName && seen.has(`name:${cleanName}`))) return;
            seen.add(key);
            if (cleanName) seen.add(`name:${cleanName}`);
            result.push(f);
        });
        return result;
    }

    function isMobilePdfFallbackBrowser() {
        const ua = (navigator && navigator.userAgent) || '';
        const isMobileUA = /Android|iPhone|iPad|iPod|Mobile/i.test(ua);
        const isSmallCoarse = window.innerWidth <= 768 && window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
        return isMobileUA || isSmallCoarse;
    }
    class ThemeManager {
        static init() {
            const themeToggleBtn = document.getElementById('themeToggleBtn');
            const savedTheme = localStorage.getItem('theme') || 'light';
            ThemeManager.applyTheme(savedTheme, themeToggleBtn);

            document.body.addEventListener('click', (e) => {
                if (e.target.closest('#themeToggleBtn')) {
                    const currentTheme = document.body.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
                    ThemeManager.applyTheme(currentTheme === 'dark' ? 'light' : 'dark', themeToggleBtn);
                }
            });
        }

        static applyTheme(theme, btn) {
            if (theme === 'dark') {
                document.body.setAttribute('data-theme', 'dark');
                document.documentElement.setAttribute('data-theme', 'dark');
                localStorage.setItem('theme', 'dark');
                if (btn) {
                    btn.innerHTML = '<i class="fa-solid fa-sun" style="color:#facc15"></i> <span class="theme-btn-text">Light Mode</span>';
                }
            } else {
                document.body.removeAttribute('data-theme');
                document.documentElement.removeAttribute('data-theme');
                localStorage.setItem('theme', 'light');
                if (btn) {
                    btn.innerHTML = '<i class="fa-solid fa-moon" style="color:#38bdf8"></i> <span class="theme-btn-text">Dark Mode</span>';
                }
            }
        }
    }

    ThemeManager.init();

    // 1. Parse URL Parameters
    const urlParams = new URLSearchParams(window.location.search);
    const rawSubjectParam = (urlParams.get('subject') || '').trim();
    const hasTypeParam = urlParams.has('type');
    const rawResType = (urlParams.get('type') || 'notes').trim().toLowerCase();
    const VALID_TYPES = new Set(['notes', 'qb', 'question_bank', 'assignments', 'assignment']);
    const isInvalidType = hasTypeParam && !VALID_TYPES.has(rawResType);

    let subjectKey = rawSubjectParam;
    const resourceType = (rawResType === 'qb' || rawResType === 'question_bank') ? 'qb' : (rawResType === 'assignments' || rawResType === 'assignment' ? 'assignments' : 'notes');
    const isQB = resourceType === 'qb';
    const isAss = resourceType === 'assignments';

    if (isAss && !isInvalidType && rawSubjectParam) {
        window.location.replace(`../assignments/assignments.html?subject=${encodeURIComponent(rawSubjectParam)}`);
        return;
    }

    // Helper function to check if logged in user is Admin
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
            else alert(msg);
            return false;
        }
        return true;
    }

    function escapeHTML(str) {
        if (!str) return '';
        return String(str).replace(/[&<>'"]/g,
            tag => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[tag] || tag)
        );
    }

    function safeMediaUrl(url) {
        const val = String(url || '').trim();
        if (!val) return '';
        if (/^https?:\/\//i.test(val) || /^blob:/i.test(val)) return val;
        if (/^data:(application\/pdf|image\/(png|jpeg|jpg|webp));base64,/i.test(val)) return val;
        return '';
    }

    // Set data-resource on body for scoped theme styling (notes vs qb vs assignments)
    document.body.setAttribute('data-resource', resourceType);

    function resolveSubjectFromData(keyInput) {
        if (!keyInput) return { key: '', data: null };
        if (typeof window.findCatalogSubject === 'function') {
            const match = window.findCatalogSubject(keyInput);
            if (match) return { key: match.id || match.slug || String(keyInput).trim(), data: match };
        }
        const k = String(keyInput).trim();
        if (typeof subjectsData !== 'undefined' && subjectsData[k]) return { key: k, data: subjectsData[k] };
        return { key: k, data: null };
    }

    let resolved = resolveSubjectFromData(subjectKey);
    if (resolved.key) subjectKey = resolved.key;
    let subjectData = resolved.data;
    let isSubjectNotFound = !rawSubjectParam || !subjectData;

    if (!subjectData) {
        subjectData = {
            id: subjectKey || '',
            title: isInvalidType ? 'Invalid Resource Type' : 'Subject Not Found',
            semester: '',
            chapters: [],
            questionBanks: [],
            assignments: []
        };
    }

    // 3. DOM Elements
    const subjectHeading = document.getElementById('subjectHeading');
    const resourceTypeBadge = document.getElementById('resourceTypeBadge');
    const viewerBreadcrumb = document.getElementById('viewerBreadcrumb');
    const sidebarSectionTitle = document.getElementById('sidebarSectionTitle');
    const chapterCount = document.getElementById('chapterCount');
    const chapterList = document.getElementById('chapterList');
    const notesDocument = document.getElementById('notesDocument');
    const currentChapterName = document.getElementById('currentChapterName');
    const itemUploadStatus = document.getElementById('itemUploadStatus');
    const statusText = document.getElementById('statusText');
    const chapterSearchInput = document.getElementById('chapterSearchInput');

    const fileUploadInput = document.getElementById('fileUploadInput');

    const prevChapterBtn = document.getElementById('prevChapterBtn');
    const nextChapterBtn = document.getElementById('nextChapterBtn');
    const prevChapterTitle = document.getElementById('prevChapterTitle');
    const nextChapterTitle = document.getElementById('nextChapterTitle');

    const printBtn = document.getElementById('printBtn');
    const mobileSidebarToggle = document.getElementById('mobileSidebarToggle');
    const sidebarPanel = document.getElementById('sidebarPanel');
    const sidebarBackdrop = document.getElementById('sidebarBackdrop');

    // Quick Switcher Links via NavigationManager OOP Class
    if (typeof NavigationManager !== 'undefined') {
        NavigationManager.connectHeaderTabs(subjectKey, resourceType === 'qb' ? 'qb' : (resourceType === 'assignments' ? 'assignments' : 'notes'));
    }


    // 4. Update Header Meta
    let typeLabel = "Study Notes";
    let itemSingular = "Chapter";
    let itemPlural = "Chapters";

    if (isQB) {
        typeLabel = "Question Banks";
        itemSingular = "QB";
        itemPlural = "QB";
    } else if (isAss) {
        typeLabel = "Assignments";
        itemSingular = "Assignment";
        itemPlural = "Assignments";
    }

    function getItemsFromSubject(subj) {
        if (!subj) return [];
        const list = isQB ? (subj.questionBanks || []) : (isAss ? (subj.assignments || []) : (subj.chapters || []));
        return Array.isArray(list) ? JSON.parse(JSON.stringify(list)) : [];
    }

    function renderViewerBreadcrumb() {
        if (!viewerBreadcrumb || !subjectData) return;
        const homeHref = typeof NavigationManager !== 'undefined' ? NavigationManager.getHomeUrl() : '../';
        if (isSubjectNotFound || isInvalidType) {
            viewerBreadcrumb.innerHTML = `<a href="${escapeHTML(homeHref)}">Home</a> <span>/</span> <span>Unavailable</span>`;
            return;
        }
        const semLabel = subjectData.semester ? `<span>${escapeHTML(subjectData.semester)}</span> <span>/</span>` : '';
        viewerBreadcrumb.innerHTML = `
            <a href="${escapeHTML(homeHref)}">Home</a> <span>/</span>
            ${semLabel}
            <span>${escapeHTML(subjectData.title)}</span> <span>/</span>
            <strong>${escapeHTML(typeLabel)}</strong>
        `;
    }

    subjectHeading.textContent = subjectData.title;
    resourceTypeBadge.textContent = typeLabel;
    sidebarSectionTitle.textContent = isQB ? "Question Banks" : (isAss ? "Assignments List" : "Chapter List");
    renderViewerBreadcrumb();

    document.title = `${subjectData.title} - ${typeLabel} | Engineering Notes Hub`;

    const items = getItemsFromSubject(subjectData);

    chapterCount.textContent = `${items.length} ${items.length === 1 ? itemSingular : itemPlural}`;

    let activeIndex = 0;
    let currentQBView = 'questions'; // 'questions' or 'answers'/'solutions'

    function getItemDocFile(itemIndex, viewType = null) {
        if (!items || !items[itemIndex]) return null;
        const targetView = viewType || (isQB ? currentQBView : 'notes');
        if (typeof window.getChapterDocFile === 'function') {
            return window.getChapterDocFile(subjectData, resourceType, itemIndex, targetView);
        }
        return null;
    }

    // 5. Render Sidebar Items List (staggered entrance runs strictly once on initial load)
    let hasPlayedChapterEntrance = false;
    function renderItemList(filterText = '') {
        chapterList.innerHTML = '';
        const shouldStaggerOnce = !hasPlayedChapterEntrance && items.length > 0;
        chapterList.classList.toggle('is-entering', shouldStaggerOnce);
        if (shouldStaggerOnce) {
            hasPlayedChapterEntrance = true;
        }
        const searchLower = (filterText || '').toLowerCase();

        chapterCount.textContent = `${items.length} ${items.length === 1 ? itemSingular : itemPlural}`;

        items.forEach((item, index) => {
            if (!item) return;
            const displayTitle = formatUnitDisplayTitle(item.title || item.name || `Unit ${index + 1}`);
            const displayName = formatUnitDisplayTitle(item.name || item.title || '');
            const matches = displayTitle.toLowerCase().includes(searchLower) || displayName.toLowerCase().includes(searchLower);

            if (matches) {
                const isAdminMode = checkIsAdmin();
                const isPublicComingSoon = Boolean(item.comingSoon || subjectData.comingSoon);
                const isBlockedComingSoon = !isAdminMode && isPublicComingSoon;
                let uploadedFiles = [];
                if (isQB || isAss) {
                    const qFile = getItemDocFile(index, 'questions');
                    const aFile = getItemDocFile(index, isAss ? 'solutions' : 'answers');
                    if (qFile) uploadedFiles.push(qFile);
                    if (aFile) uploadedFiles.push(aFile);
                } else {
                    const nFile = getItemDocFile(index, 'notes');
                    if (nFile) uploadedFiles.push(nFile);
                }
                uploadedFiles = dedupeFileList(uploadedFiles);
                const hasDoc = !isBlockedComingSoon && uploadedFiles.length > 0;
                const statusBadgeHtml = hasDoc
                    ? (isAdminMode && isPublicComingSoon
                        ? `<span style="font-size: 0.68rem; background: rgba(245, 158, 11, 0.16); color: #d97706; padding: 2px 6px; border-radius: 4px; font-weight: 700; white-space: nowrap;">Soon &bull; PDF</span>`
                        : `<span style="font-size: 0.7rem; background: #dcfce7; color: #15803d; padding: 2px 6px; border-radius: 4px; font-weight: 700; white-space: nowrap;">PDF</span>`)
                    : `<span style="font-size: 0.68rem; background: rgba(148, 163, 184, 0.18); color: #64748b; padding: 2px 6px; border-radius: 4px; font-weight: 600; white-space: nowrap;">Coming soon</span>`;

                const itemBtn = document.createElement('li');
                itemBtn.style.setProperty('--stagger', String(Math.min(index, 6)));
                itemBtn.style.display = 'flex';
                itemBtn.style.flexDirection = 'column';
                itemBtn.style.gap = '0';

                const btnInner = document.createElement('button');
                btnInner.className = `chapter-item ${index === activeIndex ? 'active' : ''}`;
                btnInner.setAttribute('type', 'button');
                btnInner.style.width = '100%';

                btnInner.innerHTML = `
                    <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 0.5rem; width: 100%;">
                        <span class="chapter-item-title" style="flex:1; text-align:left;">${escapeHTML(displayTitle)}</span>
                        <div class="unit-admin-controls" style="display:flex; align-items:center; gap:3px; flex-shrink:0; flex-wrap:wrap; justify-content:flex-end;">
                            ${statusBadgeHtml}
                            ${isAdminMode ? `
                                <button type="button" class="reorder-btn move-unit-up-btn" data-index="${index}" ${index === 0 ? 'disabled' : ''} title="Move Unit Up" style="width:22px;height:22px;"><i class="fa-solid fa-arrow-up"></i></button>
                                <button type="button" class="reorder-btn move-unit-down-btn" data-index="${index}" ${index === items.length - 1 ? 'disabled' : ''} title="Move Unit Down" style="width:22px;height:22px;"><i class="fa-solid fa-arrow-down"></i></button>
                                <button type="button" class="edit-unit-btn" data-index="${index}" style="background:transparent; border:none; color:#0ea5e9; cursor:pointer; padding:2px;" title="Edit Unit"><i class="fa-solid fa-pen-to-square"></i></button>
                                <button type="button" class="delete-unit-btn" data-index="${index}" style="background:transparent; border:none; color:#ef4444; cursor:pointer; padding:2px;" title="Delete Unit"><i class="fa-solid fa-trash"></i></button>
                            ` : ''}
                        </div>
                    </div>
                `;

                const reorderUnit = (dir) => {
                    if (!requireAdmin('reorder units')) return;
                    const swapIdx = index + dir;
                    if (swapIdx < 0 || swapIdx >= items.length) return;
                    const nextOrderIds = items.map(it => it.id);
                    const [moved] = nextOrderIds.splice(index, 1);
                    nextOrderIds.splice(swapIdx, 0, moved);
                    if (window.catalogDraft && typeof window.catalogDraft.reorderChapters === 'function') {
                        const res = window.catalogDraft.reorderChapters({
                            subjectId: subjectKey,
                            resourceType: isQB ? 'qb' : 'notes',
                            orderedIds: nextOrderIds
                        });
                        if (res.ok) {
                            refreshDataAndUI();
                            showToast('Unit order updated in Draft.');
                        } else {
                            showToast(res.message || 'Failed to reorder units.', true);
                        }
                    }
                };

                const moveUpBtn = btnInner.querySelector('.move-unit-up-btn');
                if (moveUpBtn) {
                    moveUpBtn.addEventListener('click', (e) => {
                        e.stopPropagation();
                        reorderUnit(-1);
                    });
                }

                const moveDownBtn = btnInner.querySelector('.move-unit-down-btn');
                if (moveDownBtn) {
                    moveDownBtn.addEventListener('click', (e) => {
                        e.stopPropagation();
                        reorderUnit(1);
                    });
                }

                // Edit event listener
                const editBtn = btnInner.querySelector('.edit-unit-btn');
                if (editBtn) {
                    editBtn.addEventListener('click', (e) => {
                        e.stopPropagation();
                        openUnitModal(index);
                    });
                }

                // Delete event listener
                const deleteBtn = btnInner.querySelector('.delete-unit-btn');
                if (deleteBtn) {
                    deleteBtn.addEventListener('click', async (e) => {
                        e.stopPropagation();
                        if (!requireAdmin('delete unit')) return;
                        if (await customConfirm(`Are you sure you want to delete "${item.title || item.name}"?`)) {
                            if (window.catalogDraft && typeof window.catalogDraft.deleteChapter === 'function') {
                                const res = window.catalogDraft.deleteChapter({
                                    subjectId: subjectKey,
                                    resourceType: isQB ? 'qb' : 'notes',
                                    chapterId: item.id
                                });
                                if (res.ok) {
                                    if (activeIndex >= items.length - 1) activeIndex = Math.max(0, items.length - 2);
                                    refreshDataAndUI();
                                    showToast('Chapter removed in Draft — click Publish Draft to go live.');
                                } else {
                                    showToast(res.message || 'Failed to delete chapter.', true);
                                }
                            }
                        }
                    });
                }

                itemBtn.appendChild(btnInner);

                if (index === activeIndex && hasDoc) {
                    const dropdown = document.createElement('div');
                    dropdown.style.padding = '10px 12px';
                    dropdown.style.background = 'var(--bg-page)';
                    dropdown.style.border = '1px solid var(--border-color)';
                    dropdown.style.borderTop = 'none';
                    dropdown.style.borderBottomLeftRadius = '10px';
                    dropdown.style.borderBottomRightRadius = '10px';
                    dropdown.style.fontSize = '0.85rem';
                    dropdown.style.display = 'flex';
                    dropdown.style.flexDirection = 'column';
                    dropdown.style.gap = '8px';

                    // Adjust button radius so it merges with dropdown
                    btnInner.style.borderBottomLeftRadius = '0';
                    btnInner.style.borderBottomRightRadius = '0';
                    btnInner.style.borderBottom = '1px solid transparent';

                    dropdown.innerHTML = uploadedFiles.map(f => {
                        const displayFile = getDisplayFileName(f.name, f.url || f.data);
                        return `
                        <div style="display: flex; align-items: center; gap: 8px; color: var(--text-muted);">
                            <i class="fa-regular fa-file-pdf" style="color: #ef4444; font-size: 1.1rem; flex-shrink: 0;"></i>
                            <span style="overflow-wrap: break-word; word-break: normal; min-width: 0; flex: 1;" title="${escapeHTML(displayFile)}">${escapeHTML(displayFile)}</span>
                        </div>
                    `;
                    }).join('');

                    itemBtn.appendChild(dropdown);
                }

                itemBtn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    activeIndex = index;
                    renderItemList(chapterSearchInput.value);
                    loadItemContent(activeIndex);

                    // Auto-close mobile drawer on chapter selection and reset toggle button text
                    if (window.innerWidth <= 900 && sidebarPanel) {
                        sidebarPanel.classList.remove('open');
                        sidebarPanel.classList.remove('collapsed');
                        if (sidebarBackdrop) sidebarBackdrop.classList.remove('active');
                        const toggleTextEl = document.getElementById('toggleSidebarText');
                        const toggleIconEl = document.getElementById('toggleSidebarIcon');
                        if (toggleTextEl) toggleTextEl.textContent = 'Chapters';
                        if (toggleIconEl) toggleIconEl.className = 'fa-solid fa-bars';
                    }
                });

                chapterList.appendChild(itemBtn);
            }
        });

        if (chapterList.children.length === 0) {
            chapterList.innerHTML = `<div style="padding: 1.5rem 1rem; color: #94a3b8; font-size: 0.9rem; text-align: center;">No matching ${itemPlural.toLowerCase()} found</div>`;
        }
    }

    // Sidebar Filter Search Listener & Keyboard Shortcut
    const chapterSearchClearBtn = document.getElementById('chapterSearchClearBtn');

    function performChapterSearch(query) {
        const text = query.toLowerCase().trim();
        if (chapterSearchClearBtn) {
            chapterSearchClearBtn.style.display = text.length > 0 ? 'flex' : 'none';
        }
        renderItemList(text);
    }

    if (chapterSearchInput) {
        chapterSearchInput.addEventListener('input', (e) => performChapterSearch(e.target.value));

        document.addEventListener('keydown', (e) => {
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
                e.preventDefault();
                chapterSearchInput.focus();
                chapterSearchInput.select();
            } else if (e.key === 'Escape') {
                if (typeof qbUploadModalBackdrop !== 'undefined' && qbUploadModalBackdrop && qbUploadModalBackdrop.classList.contains('active')) {
                    closeQbUploadModal();
                } else if (typeof unitModalBackdrop !== 'undefined' && unitModalBackdrop && unitModalBackdrop.classList.contains('active')) {
                    closeUnitModal();
                } else if (document.activeElement === chapterSearchInput) {
                    chapterSearchInput.value = '';
                    performChapterSearch('');
                    chapterSearchInput.blur();
                }
            }
        });
    }

    if (chapterSearchClearBtn) {
        chapterSearchClearBtn.addEventListener('click', () => {
            if (chapterSearchInput) {
                chapterSearchInput.value = '';
                performChapterSearch('');
                chapterSearchInput.focus();
            }
        });
    }

    function loadItemContent(index) {
        if (!items || items.length === 0) {
            currentChapterName.textContent = "No Unit Selected";
            if (itemUploadStatus) itemUploadStatus.className = "status-indicator";
            if (statusText) statusText.textContent = "No Content Available";
            notesDocument.innerHTML = `
                <div style="padding: 4rem 2rem; text-align: center; color: var(--text-muted);">
                    <i class="fa-solid fa-folder-open" style="font-size: 3.5rem; color: #cbd5e1; margin-bottom: 1rem;"></i>
                    <h3 style="margin-bottom: 0.5rem; color: var(--text-dark);">No Units Currently Available</h3>
                    <p style="margin-bottom: 1.5rem;">There are no units or materials created for this subject yet.</p>
                    ${checkIsAdmin() ? `
                        <button type="button" class="upload-modal-btn" id="emptyAddUnitBtn" style="margin: 0 auto; display: inline-flex; align-items: center; gap: 8px;">
                            <i class="fa-solid fa-plus"></i> Add First Unit
                        </button>
                    ` : ''}
                </div>
            `;
            const emptyAddBtn = document.getElementById('emptyAddUnitBtn');
            if (emptyAddBtn) emptyAddBtn.addEventListener('click', () => openUnitModal());
            updateDownloadBtnUI();
            updatePagination(0);
            return;
        }

        const isAdminView = checkIsAdmin();
        if (!items[index]) index = 0;
        if (!isAdminView && (items[index].comingSoon || subjectData.comingSoon)) {
            const firstOpenIdx = items.findIndex(it => it && !it.comingSoon);
            if (firstOpenIdx >= 0 && !subjectData.comingSoon) index = firstOpenIdx;
        }
        activeIndex = index;
        try {
            sessionStorage.setItem(`active_index_${subjectKey}_${resourceType}`, index);
        } catch (e) { }

        const currentItem = items[index];
        const formattedTitle = formatUnitDisplayTitle(currentItem.title || currentItem.name || `Unit ${index + 1}`);
        currentChapterName.textContent = formattedTitle;

        // Question Bank / Assignment Sub-Tab Bar HTML
        let qbTabBarHTML = '';
        if (isQB || isAss) {
            const isAnswerActive = currentQBView === 'answers' || currentQBView === 'solutions';
            qbTabBarHTML = `
                <div class="qb-switcher-container">
                    <div class="qb-tab-bar">
                        <button type="button" class="qb-tab-btn question-tab ${!isAnswerActive ? 'active' : ''}" id="qbQuestionTabBtn">
                            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                                <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
                                <circle cx="12" cy="13" r="1"></circle>
                                <path d="M12 17h.01"></path>
                            </svg>
                            <span>QUESTIONS</span>
                        </button>
                        <div class="qb-tab-chevron">
                            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                                <polyline points="9 18 15 12 9 6"></polyline>
                            </svg>
                        </div>
                        <button type="button" class="qb-tab-btn answer-tab ${isAnswerActive ? 'active' : ''}" id="qbAnswerTabBtn">
                            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                                <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path>
                                <polyline points="22 4 12 14.01 9 11.01"></polyline>
                            </svg>
                            <span>${isAss ? 'SOLUTIONS' : 'ANSWERS'}</span>
                        </button>
                    </div>
                </div>
            `;
        }

        // Check if an uploaded document exists for current view in DB catalog (Admin always sees/manages coming-soon docs)
        const isAdminMode = checkIsAdmin();
        const isPublicComingSoon = Boolean(currentItem.comingSoon || subjectData.comingSoon);
        const isBlockedComingSoon = !isAdminMode && isPublicComingSoon;
        const docData = isBlockedComingSoon ? null : getItemDocFile(index, isQB ? currentQBView : 'notes');

        if (docData && !isBlockedComingSoon) {
            itemUploadStatus.className = "status-indicator uploaded";
            statusText.textContent = isPublicComingSoon
                ? `Coming Soon (Admin Preview — ${isQB ? (currentQBView === 'questions' ? 'Question' : 'Answer') : 'Document'} Attached)`
                : (isQB ? `${currentQBView === 'questions' ? 'Question' : 'Answer'} PDF Attached` : "Document Attached");

            const safeDocSrc = safeMediaUrl(docData.url || docData.data);
            const rawDisplayDocName = getDisplayFileName(docData.name, safeDocSrc);
            const safeDocName = escapeHTML(rawDisplayDocName);
            const safeDocDate = escapeHTML(docData.date || '');
            const safeDocSize = escapeHTML(formatFileSize(docData.size));
            const safeItemTitle = escapeHTML(formattedTitle);
            const safeItemLabel = escapeHTML(formatUnitDisplayTitle(currentItem.name || formattedTitle));
            const safeSubjTitle = escapeHTML(subjectData.title);
            const safeSubjSem = escapeHTML(subjectData.semester);
            const safeTypeLabel = escapeHTML(typeLabel);
            const isPdfFile = Boolean(safeDocSrc && (!docData.mime || docData.mime === 'application/pdf' || docData.type === 'application/pdf'));
            const useMobilePdfCard = isPdfFile && isMobilePdfFallbackBrowser();

            notesDocument.innerHTML = `
                ${qbTabBarHTML}

                <div class="structure-header">
                    <h2>${safeItemTitle} ${isQB ? `(${currentQBView === 'questions' ? 'Question Paper' : 'Answer Key & Solutions'})` : ''}</h2>
                    <p>${safeSubjTitle} &bull; ${safeTypeLabel}</p>
                </div>

                <div class="uploaded-document-card">
                    <div class="doc-preview-body">
                        ${safeDocSrc && String(docData.mime || docData.type || '').startsWith('image/') ? `
                            <img src="${escapeHTML(safeDocSrc)}" alt="Document Preview" style="max-width: 100%; max-height: 480px; object-fit: contain; border-radius: 6px;">
                        ` : useMobilePdfCard ? `
                            <div class="mobile-pdf-fallback-card">
                                <div class="mobile-pdf-badge"><i class="fa-solid fa-file-pdf"></i> PDF Document Ready</div>
                                <div class="mobile-pdf-filename">${safeDocName}</div>
                                <div class="mobile-pdf-meta">${safeDocSize}${safeDocDate ? ` &bull; ${safeDocDate}` : ''}</div>
                                <div class="mobile-pdf-actions">
                                    <a href="${escapeHTML(safeDocSrc)}" target="_blank" rel="noopener noreferrer" class="upload-action-pill mobile-pdf-open-btn">
                                        <i class="fa-solid fa-arrow-up-right-from-square"></i> Open PDF
                                    </a>
                                </div>
                            </div>
                        ` : isPdfFile ? `
                            <iframe src="${escapeHTML(safeDocSrc)}" loading="lazy" title="PDF Preview"></iframe>
                        ` : safeDocSrc ? `
                            <div style="text-align: center; padding: 2rem; color: #475569;">
                                <p style="font-size: 1.1rem; font-weight: 600; margin-bottom: 0.5rem;">📄 ${safeDocName}</p>
                                <p style="font-size: 0.85rem; color: #64748b; margin-bottom: 1.25rem;">File is ready for viewing and download.</p>
                                <a href="${escapeHTML(safeDocSrc)}" download="${safeDocName}" class="upload-action-pill" style="text-decoration: none; display: inline-block;">📥 Download Attached File</a>
                            </div>
                        ` : `
                            <div style="text-align: center; padding: 2rem; color: #ef4444;">Invalid or unsafe document URL.</div>
                        `}
                    </div>

                    <div class="uploaded-doc-header">
                        <div class="doc-info">
                            <div class="doc-file-icon">📄</div>
                            <div>
                                <div class="doc-name">${safeDocName}</div>
                                <div class="doc-meta">${safeDocDate ? `Uploaded on ${safeDocDate} &bull; ` : ''}${safeDocSize}</div>
                            </div>
                        </div>
                        <div style="display: flex; align-items: center; gap: 0.75rem; flex-wrap: wrap;">
                            <div class="doc-actions">
                                ${isAdminMode ? `
                                    <button class="doc-action-btn" id="reUploadBtn">Replace ${isQB ? (currentQBView === 'questions' ? 'Question' : 'Answer') : ''} File</button>
                                    <button class="doc-action-btn delete-btn" id="deleteDocBtn">Remove</button>
                                ` : ''}
                            </div>
                        </div>
                    </div>
                </div>
            `;

            const reUploadBtn = document.getElementById('reUploadBtn');
            if (reUploadBtn) {
                reUploadBtn.addEventListener('click', () => fileUploadInput.click());
            }
            const deleteFileBtn = document.getElementById('deleteDocBtn');
            if (deleteFileBtn && currentItem) {
                deleteFileBtn.onclick = async () => {
                    if (!requireAdmin('delete files')) return;
                    if (!(await customConfirm(`Remove uploaded ${isQB ? currentQBView : ''} file for ${currentItem.title}?`))) return;

                    if (window.catalogDraft && typeof window.catalogDraft.removeChapterFile === 'function') {
                        const removeRes = window.catalogDraft.removeChapterFile({
                            subjectId: subjectKey,
                            resourceType: isQB ? 'qb' : 'notes',
                            chapterId: currentItem.id,
                            view: isQB ? currentQBView : 'notes'
                        });
                        if (!removeRes.ok) {
                            showToast(removeRes.message || 'Failed to remove file reference.', true);
                            return;
                        }
                    }

                    refreshDataAndUI();
                    showToast('File removed in Draft — click Publish Draft to apply live.');
                };
            }

        } else if (isQB) {
            // Built-in Question Bank Empty View
            itemUploadStatus.className = "status-indicator";
            statusText.textContent = currentQBView === 'questions' ? "Coming soon — No Question Paper PDF yet" : "Coming soon — No Answer Key PDF yet";

            const isAdminMode = checkIsAdmin();

            const safeItemTitle = escapeHTML(formatUnitDisplayTitle(currentItem.title));
            const safeSubjTitle = escapeHTML(subjectData.title);
            const safeSubjSem = escapeHTML(subjectData.semester);

            const paperViewHTML = `
                <div class="qb-paper-view ${currentQBView === 'questions' ? 'question-paper' : 'answer-paper'}">
                    <div class="paper-header">
                        <div class="paper-badge ${currentQBView === 'questions' ? 'question-badge' : 'answer-badge'}">
                            ${currentQBView === 'questions' ? 'QUESTION PAPER' : 'MODEL SOLUTIONS & ANSWER KEY'}
                        </div>
                        <h3>${safeItemTitle}</h3>
                        <p class="paper-sub">${safeSubjTitle} &bull; ${safeSubjSem}</p>
                    </div>
                    <div class="paper-section viewer-coming-soon-box" style="text-align: center; padding: 2.5rem 1rem;">
                        <div style="font-size: 2.5rem; color: var(--text-muted); margin-bottom: 0.75rem;">📄</div>
                        <h4 class="viewer-state-heading" style="margin-bottom: 0.5rem; color: var(--text-dark);">Coming Soon — No ${currentQBView === 'questions' ? 'Question Paper' : 'Answer Key'} PDF Yet</h4>
                        <p style="color: var(--text-muted); font-size: 0.9rem; max-width: 450px; margin: 0 auto 1.5rem;">
                            ${isAdminMode ? `Upload your ${currentQBView === 'questions' ? 'Question Paper' : 'Model Answer'} PDF file for ${safeItemTitle} to display it here.` : `No ${currentQBView === 'questions' ? 'Question Paper' : 'Model Answer'} PDF has been uploaded for this unit yet.`}
                        </p>
                        ${isAdminMode ? `
                        <button type="button" class="upload-action-pill" id="stripUploadBtn" style="display: inline-flex; gap: 0.5rem; align-items: center;">
                            <i class="fa-solid fa-cloud-arrow-up"></i> Upload ${currentQBView === 'questions' ? 'Question' : 'Answer'} PDF
                        </button>
                        ` : ''}
                    </div>
                </div>
            `;

            notesDocument.innerHTML = `
                ${qbTabBarHTML}
                ${paperViewHTML}
            `;

            const stripBtn = document.getElementById('stripUploadBtn');
            if (stripBtn) stripBtn.addEventListener('click', () => openQbUploadModal(currentQBView));

        } else {
            // Clean Coming Soon Structure for Study Notes
            itemUploadStatus.className = "status-indicator";
            statusText.textContent = "Coming soon — No PDF yet";
            const isAdminMode = checkIsAdmin();

            const safeItemTitle = escapeHTML(formatUnitDisplayTitle(currentItem.title));
            const safeSubjTitle = escapeHTML(subjectData.title);
            const safeTypeLabel = escapeHTML(typeLabel);

            notesDocument.innerHTML = `
                <div class="structure-header">
                    <h2>${safeItemTitle}</h2>
                    <p>${safeSubjTitle} &bull; ${safeTypeLabel}</p>
                </div>
                ${isAdminMode ? `
                <!-- Interactive Upload Dropzone Structure -->
                <div class="upload-dropzone" id="dropzoneBox">
                    <div class="upload-icon">
                        <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
                            <polyline points="17 8 12 3 7 8"></polyline>
                            <line x1="12" y1="3" x2="12" y2="15"></line>
                        </svg>
                    </div>
                    <h3>Upload ${safeTypeLabel} PDF</h3>
                    <p>Click here or drag & drop your PDF document for <strong>${safeItemTitle}</strong>.</p>
                    <div class="upload-action-pill">Choose PDF File</div>
                </div>
                ` : `
                <div class="upload-dropzone" style="background: var(--bg-surface); border-style: dashed; padding: 25px; text-align: center;">
                    <div style="font-size: 2.5rem; color: var(--text-muted); margin-bottom: 0.75rem;">📚</div>
                    <h3 style="color: var(--text-main); margin-bottom: 0.5rem;">Coming Soon — No PDF Uploaded Yet</h3>
                    <p style="color: var(--text-muted);">No ${safeTypeLabel.toLowerCase()} PDF has been uploaded for this chapter yet.</p>
                </div>
                `}
            `;

            // Dropzone Click & Drag Events
            const dropzoneBox = document.getElementById('dropzoneBox');
            if (dropzoneBox) {
                dropzoneBox.addEventListener('click', () => fileUploadInput.click());

                dropzoneBox.addEventListener('dragover', (e) => {
                    e.preventDefault();
                    dropzoneBox.classList.add('dragover');
                });

                dropzoneBox.addEventListener('dragleave', () => {
                    dropzoneBox.classList.remove('dragover');
                });

                dropzoneBox.addEventListener('drop', (e) => {
                    e.preventDefault();
                    dropzoneBox.classList.remove('dragover');
                    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
                        handleFileSelection(e.dataTransfer.files[0]);
                    }
                });
            }
        }

        // Attach event listeners for QB / Assignment Questions vs Answers/Solutions tab buttons if present
        if (isQB || isAss) {
            const qbQuestionTabBtn = document.getElementById('qbQuestionTabBtn');
            const qbAnswerTabBtn = document.getElementById('qbAnswerTabBtn');

            if (qbQuestionTabBtn) {
                qbQuestionTabBtn.addEventListener('click', () => {
                    currentQBView = 'questions';
                    loadItemContent(index);
                });
            }
            if (qbAnswerTabBtn) {
                qbAnswerTabBtn.addEventListener('click', () => {
                    currentQBView = isAss ? 'solutions' : 'answers';
                    loadItemContent(index);
                });
            }
        }

        // Update Download Button Label
        updateDownloadBtnUI();

        // Scroll to top
        const previewPanel = document.getElementById('previewPanel');
        previewPanel.scrollTo({ top: 0, behavior: 'smooth' });

        // Update Pagination
        updatePagination(index);
    }

    // 7. Question Bank Upload Modal & File Selection
    const qbUploadModalBackdrop = document.getElementById('qbUploadModalBackdrop');
    const closeQbModalBtn = document.getElementById('closeQbModalBtn');
    const cancelQbModalBtn = document.getElementById('cancelQbModalBtn');
    const qbUploadForm = document.getElementById('qbUploadForm');
    const qbModalItemSelect = document.getElementById('qbModalItemSelect');
    const qbModalFileInput = document.getElementById('qbModalFileInput');
    const qbModalFileNameDisplay = document.getElementById('qbModalFileNameDisplay');
    const uploadFileBtn = document.getElementById('uploadFileBtn');
    const uploadBtnText = document.getElementById('uploadBtnText');

    function updateUploadBtnUI() {
        const isAdminMode = checkIsAdmin();

        const addUnitBtn = document.getElementById('addUnitBtn');
        if (addUnitBtn) {
            addUnitBtn.style.display = isAdminMode ? 'inline-block' : 'none';
        }

        const publishBtn = document.getElementById('publishBtn');
        if (publishBtn) {
            publishBtn.style.display = isAdminMode ? 'flex' : 'none';
        }

        const uploadFileBtn = document.getElementById('uploadFileBtn');
        if (uploadFileBtn) {
            uploadFileBtn.style.display = isAdminMode ? 'inline-flex' : 'none';
        }

        if (uploadBtnText) {
            if (isQB) {
                uploadBtnText.textContent = "Upload QB PDF";
            } else if (isAss) {
                uploadBtnText.textContent = "Upload Assignment PDF";
            } else {
                uploadBtnText.textContent = "Upload Notes PDF";
            }
        }
    }

    function openQbUploadModal(defaultType = 'questions') {
        if (!qbUploadModalBackdrop) return;

        if (qbUploadForm) {
            qbUploadForm.reset();
        }

        // Populate unit / chapter select options
        if (qbModalItemSelect) {
            qbModalItemSelect.innerHTML = items.map((item, idx) => `
                <option value="${idx}" ${idx === activeIndex ? 'selected' : ''}>
                    ${escapeHTML(formatUnitDisplayTitle(item.title))}
                </option>
            `).join('');
            qbModalItemSelect.value = activeIndex;
        }

        // Set radio button for document type
        const radios = document.querySelectorAll('input[name="qbUploadDocType"]');
        radios.forEach(r => {
            r.checked = (r.value === defaultType);
        });

        if (qbModalFileNameDisplay) {
            qbModalFileNameDisplay.textContent = "Drag & drop PDF here or click to browse";
        }

        qbUploadModalBackdrop.classList.add('active');
    }

    function closeQbUploadModal() {
        if (!qbUploadModalBackdrop) return;
        qbUploadModalBackdrop.classList.remove('active');
        if (window.supabaseRealtime && typeof window.supabaseRealtime.flushDeferredSync === 'function') {
            window.supabaseRealtime.flushDeferredSync().catch(() => {});
        }
    }

    if (closeQbModalBtn) closeQbModalBtn.addEventListener('click', closeQbUploadModal);
    if (cancelQbModalBtn) cancelQbModalBtn.addEventListener('click', closeQbUploadModal);
    if (qbUploadModalBackdrop) {
        qbUploadModalBackdrop.addEventListener('click', (e) => {
            if (e.target === qbUploadModalBackdrop) closeQbUploadModal();
        });
    }

    if (uploadFileBtn) {
        uploadFileBtn.addEventListener('click', () => {
            if (!requireAdmin('upload files')) {
                return;
            }
            if (isQB) {
                openQbUploadModal(currentQBView);
            } else {
                fileUploadInput.click();
            }
        });
    }

    if (qbModalFileInput && qbModalFileNameDisplay) {
        qbModalFileInput.addEventListener('change', (e) => {
            if (e.target.files && e.target.files[0]) {
                qbModalFileNameDisplay.textContent = '📄 ' + e.target.files[0].name;
            }
        });
    }

    if (qbUploadForm) {
        qbUploadForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            if (!requireAdmin('upload files')) return;
            const targetIndex = parseInt(qbModalItemSelect.value, 10);
            const selectedDocType = document.querySelector('input[name="qbUploadDocType"]:checked')?.value || 'questions';
            const file = qbModalFileInput.files[0];

            if (!file) {
                alert("Please select a PDF file to upload.");
                return;
            }

            const submitBtn = qbUploadForm.querySelector('button[type="submit"]');
            const origHtml = submitBtn ? submitBtn.innerHTML : '';
            if (submitBtn) {
                submitBtn.disabled = true;
                submitBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Uploading to Cloud...';
            }

            try {
                showToast(`Uploading "${file.name}" to cloud storage...`);
                const unitId = items[targetIndex] ? items[targetIndex].id : `unit_${targetIndex}`;
                const subFolder = isQB ? `question_bank/${subjectKey}/${unitId}/${selectedDocType}` : `notes/${subjectKey}/${unitId}`;
                const fileName = `${subFolder}/${Date.now()}_${file.name.replace(/[^a-zA-Z0-9.\-_]/g, '_')}`;

                const formData = new FormData();
                formData.append('path', fileName);
                formData.append('file', file);
                const token = window.authService ? window.authService.getToken() : localStorage.getItem('enh_auth_token');
                const apiUrl = typeof window.getApiUrl === 'function' ? window.getApiUrl('/api/assignments/upload') : '/api/assignments/upload';

                const uploadRes = await fetch(apiUrl, {
                    method: 'POST',
                    headers: { 'Authorization': 'Bearer ' + (token || '') },
                    body: formData
                });

                if (!uploadRes.ok) {
                    const uploadErrJson = await uploadRes.json().catch(() => null);
                    const errMsg = (uploadErrJson && uploadErrJson.message) ? uploadErrJson.message : `Upload failed (HTTP ${uploadRes.status})`;
                    throw new Error(errMsg);
                }

                const uploadResData = await uploadRes.json();
                const publicUrl = uploadResData.publicUrl || '';

                const docData = {
                    name: file.name,
                    size: file.size,
                    mime: file.type || 'application/pdf',
                    date: new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }),
                    url: publicUrl
                };

                if (window.catalogDraft && typeof window.catalogDraft.attachChapterFile === 'function') {
                    const attachRes = window.catalogDraft.attachChapterFile({
                        subjectId: subjectKey,
                        resourceType: isQB ? 'qb' : 'notes',
                        chapterId: items[targetIndex] ? items[targetIndex].id : '',
                        view: selectedDocType,
                        fileDoc: docData
                    });
                    if (!attachRes.ok) {
                        showToast(attachRes.message || 'Failed to attach uploaded file to draft.', true);
                        return;
                    }
                }

                closeQbUploadModal();
                activeIndex = targetIndex;
                currentQBView = selectedDocType;
                refreshDataAndUI();

                const targetTitle = items[targetIndex] ? items[targetIndex].title : (isQB ? 'Question Bank' : 'Unit Notes');
                showToast(`${selectedDocType === 'questions' ? 'Question Paper' : 'Model Answer'} PDF saved in Draft for ${targetTitle} — click Publish Draft to go live.`);
            } catch (err) {
                console.error(err);
                showToast('Upload failed: ' + (err.message || 'Please check connection and retry.'), true);
            } finally {
                if (submitBtn) {
                    submitBtn.disabled = false;
                    submitBtn.innerHTML = origHtml;
                }
            }
        });
    }

    function detectCategoryFromFileName(fileName) {
        const name = String(fileName || '').toLowerCase();
        if (name.includes('assignment') || name.includes('ass_') || name.includes('sol_')) {
            return 'assignments';
        }
        if (name.includes('question') || name.includes('qb') || name.includes('bank') || name.includes('paper') || name.includes('exam')) {
            return 'qb';
        }
        if (name.includes('note') || name.includes('study') || name.includes('unit') || name.includes('ch')) {
            return 'notes';
        }
        return null;
    }

    async function handleFileSelection(file) {
        if (!file) return;
        if (!requireAdmin('upload files')) return;

        try {
            const detectedCat = detectCategoryFromFileName(file.name);
            const catLabel = detectedCat ? (detectedCat === 'qb' ? 'Question Bank' : (detectedCat === 'assignments' ? 'Assignments' : 'Study Notes')) : (isQB ? 'Question Bank' : 'Study Notes');
            showToast(`Categorizing & Uploading "${file.name}" to ${catLabel}...`);

            // Upload to Unit-wise Supabase Storage Folder
            const targetSubFolder = detectedCat === 'assignments' ? 'assignments' : (detectedCat === 'qb' ? 'question_bank' : (detectedCat === 'notes' ? 'notes' : (isQB ? 'question_bank' : 'notes')));
            const unitId = items[activeIndex] ? items[activeIndex].id : `unit_${activeIndex}`;
            const currentView = isQB ? currentQBView : 'notes';
            const subFolder = `${targetSubFolder}/${subjectKey}/${unitId}/${currentView}`;
            const fileName = `${subFolder}/${Date.now()}_${file.name.replace(/[^a-zA-Z0-9.\-_]/g, '_')}`;

            const formData = new FormData();
            formData.append('path', fileName);
            formData.append('file', file);
            const token = window.authService ? window.authService.getToken() : localStorage.getItem('enh_auth_token');
            const apiUrl = typeof window.getApiUrl === 'function' ? window.getApiUrl('/api/assignments/upload') : '/api/assignments/upload';

            const uploadRes = await fetch(apiUrl, {
                method: 'POST',
                headers: {
                    'Authorization': 'Bearer ' + (token || '')
                },
                body: formData
            });

            if (!uploadRes.ok) {
                const uploadErrJson = await uploadRes.json().catch(() => null);
                const errMsg = (uploadErrJson && uploadErrJson.message) ? uploadErrJson.message : `Upload failed (HTTP ${uploadRes.status})`;
                throw new Error(errMsg);
            }

            const uploadResData = await uploadRes.json();
            const publicUrl = uploadResData.publicUrl || '';

            const docData = {
                name: file.name,
                size: file.size,
                mime: file.type || 'application/pdf',
                date: new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }),
                url: publicUrl
            };

            if (window.catalogDraft && typeof window.catalogDraft.attachChapterFile === 'function') {
                const attachRes = window.catalogDraft.attachChapterFile({
                    subjectId: subjectKey,
                    resourceType: isQB ? 'qb' : 'notes',
                    chapterId: items[activeIndex] ? items[activeIndex].id : '',
                    view: isQB ? currentQBView : 'notes',
                    fileDoc: docData
                });
                if (!attachRes.ok) {
                    showToast(attachRes.message || 'Failed to attach uploaded file to draft.', true);
                    return;
                }
            }

            refreshDataAndUI();
            showToast(`File "${file.name}" attached to Draft (${catLabel}) — click Publish Draft to go live.`);
        } catch (err) {
            console.error(err);
            showToast('Error uploading file to cloud storage: ' + (err.message || 'Retry when online.'), true);
        }
    }

    // File Input Change Listener
    fileUploadInput.addEventListener('change', (e) => {
        if (e.target.files && e.target.files[0]) {
            handleFileSelection(e.target.files[0]);
        }
        fileUploadInput.value = '';
    });

    // Download Active File Handler
    const downloadFileBtn = document.getElementById('downloadFileBtn');
    const downloadBtnText = document.getElementById('downloadBtnText');

    function updateDownloadBtnUI() {
        const currentItem = items && items[activeIndex];
        const isAdminMode = checkIsAdmin();
        const isBlockedComingSoon = !isAdminMode && Boolean(!currentItem || currentItem.comingSoon || subjectData.comingSoon);
        const docFile = (!currentItem || isBlockedComingSoon) ? null : getItemDocFile(activeIndex, isQB ? currentQBView : 'notes');
        const hasPdf = Boolean(!isSubjectNotFound && !isInvalidType && docFile && (docFile.url || docFile.data));

        if (downloadBtnText) {
            if (isQB) {
                downloadBtnText.textContent = currentQBView === 'questions' ? "Download Question PDF" : "Download Answer PDF";
            } else if (isAss) {
                downloadBtnText.textContent = "Download Assignment PDF";
            } else {
                downloadBtnText.textContent = "Download Notes PDF";
            }
        }
        if (downloadFileBtn) {
            downloadFileBtn.disabled = !hasPdf;
            downloadFileBtn.style.opacity = '';
            downloadFileBtn.style.cursor = hasPdf ? 'pointer' : 'not-allowed';
            downloadFileBtn.title = hasPdf ? 'Download active PDF file' : 'Coming soon — No PDF available yet';
        }
        if (printBtn) {
            printBtn.disabled = !hasPdf;
            printBtn.style.opacity = '';
            printBtn.style.cursor = hasPdf ? 'pointer' : 'not-allowed';
            printBtn.title = hasPdf ? 'Print this document' : 'No PDF available to print';
        }
        document.querySelectorAll('#metaPdfModeSwitcher .pdf-mode-btn, #floatingPdfModeSwitcher .pdf-mode-btn[data-mode]').forEach((btn) => {
            const isNormal = btn.dataset.mode === 'normal';
            btn.disabled = !hasPdf && !isNormal;
            btn.title = !hasPdf && !isNormal ? 'View modes disabled until a PDF is available' : (btn.getAttribute('title') || '');
        });
        if (!hasPdf && activePdfMode !== 'normal') {
            setPdfViewMode('normal');
        }
        updateUploadBtnUI();
    }

    function handleDownloadActiveFile() {
        const currentItem = items[activeIndex];
        const isAdminMode = checkIsAdmin();
        if (!currentItem || isSubjectNotFound || isInvalidType || (!isAdminMode && (currentItem.comingSoon || subjectData.comingSoon))) return;

        const docData = getItemDocFile(activeIndex, isQB ? currentQBView : 'notes');

        if (!docData) {
            showToast('No PDF uploaded for this unit yet.', true);
            return;
        }

        const safeHref = safeMediaUrl(docData.url || docData.data);
        if (!safeHref) {
            showToast('Document URL is invalid or unavailable.', true);
            return;
        }
        const a = document.createElement('a');
        a.href = safeHref;
        a.download = docData.name || 'document.pdf';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        showToast(`Downloading ${docData.name || 'PDF'}...`);
    }

    if (downloadFileBtn) {
        downloadFileBtn.addEventListener('click', handleDownloadActiveFile);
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
        toast.classList.add('show');
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => {
            toast.classList.remove('show');
        }, 3200);
    }
    window.showToast = showToast;

    window.addEventListener('pageshow', () => {
        const t = document.getElementById('toast');
        if (t) t.classList.remove('show');
    });
    window.addEventListener('pagehide', () => {
        const t = document.getElementById('toast');
        if (t) t.classList.remove('show');
    });

    function customConfirm(message) {
        if (typeof window.customConfirm === 'function') {
            return window.customConfirm(message);
        }
        return Promise.resolve(confirm(message));
    }

    function isItemAccessible(idx) {
        if (!items || !items[idx]) return false;
        if (checkIsAdmin()) return true;
        return !items[idx].comingSoon && !(subjectData && subjectData.comingSoon);
    }

    function findAdjacentAccessibleIndex(fromIdx, step) {
        if (!items || items.length === 0) return -1;
        let cur = fromIdx + step;
        while (cur >= 0 && cur < items.length) {
            if (isItemAccessible(cur)) return cur;
            cur += step;
        }
        return -1;
    }

    // 8. Pagination (Prev / Next Item — skips Coming Soon units for non-admins)
    function updatePagination(index) {
        const prevIdx = findAdjacentAccessibleIndex(index, -1);
        const nextIdx = findAdjacentAccessibleIndex(index, 1);

        if (prevIdx >= 0 && items[prevIdx]) {
            prevChapterBtn.disabled = false;
            prevChapterTitle.textContent = formatUnitDisplayTitle(items[prevIdx].title);
        } else {
            prevChapterBtn.disabled = true;
            prevChapterTitle.textContent = 'None';
        }

        if (nextIdx >= 0 && items[nextIdx]) {
            nextChapterBtn.disabled = false;
            nextChapterTitle.textContent = formatUnitDisplayTitle(items[nextIdx].title);
        } else {
            nextChapterBtn.disabled = true;
            nextChapterTitle.textContent = items && items.length === 0 ? 'No Units' : 'End of List';
        }
    }

    prevChapterBtn.addEventListener('click', () => {
        const prevIdx = findAdjacentAccessibleIndex(activeIndex, -1);
        if (prevIdx >= 0) {
            activeIndex = prevIdx;
            renderItemList(chapterSearchInput.value);
            loadItemContent(activeIndex);
        }
    });

    nextChapterBtn.addEventListener('click', () => {
        const nextIdx = findAdjacentAccessibleIndex(activeIndex, 1);
        if (nextIdx >= 0) {
            activeIndex = nextIdx;
            renderItemList(chapterSearchInput.value);
            loadItemContent(activeIndex);
        }
    });

    // 9. Chapter Search / Filter
    chapterSearchInput.addEventListener('input', (e) => {
        renderItemList(e.target.value);
    });

    // 10. Print Control (prints ONLY the active PDF/document, never surrounding website UI)
    let activePrintBlobUrl = null;

    function triggerHiddenBlobPrint(blobUrl) {
        return new Promise((resolve, reject) => {
            const oldFrame = document.getElementById('pdfPrintFrame');
            if (oldFrame && oldFrame.parentNode) {
                oldFrame.parentNode.removeChild(oldFrame);
            }
            if (activePrintBlobUrl && activePrintBlobUrl !== blobUrl) {
                try { URL.revokeObjectURL(activePrintBlobUrl); } catch (e) {}
            }
            activePrintBlobUrl = blobUrl;

            const printFrame = document.createElement('iframe');
            printFrame.id = 'pdfPrintFrame';
            printFrame.setAttribute('aria-hidden', 'true');
            printFrame.title = 'PDF Print Frame';
            printFrame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;opacity:0;pointer-events:none;';

            let settled = false;
            const timeoutId = setTimeout(() => {
                if (!settled) {
                    settled = true;
                    reject(new Error('Timed out loading PDF print frame'));
                }
            }, 10000);

            printFrame.addEventListener('load', () => {
                clearTimeout(timeoutId);
                setTimeout(() => {
                    if (settled) return;
                    settled = true;
                    try {
                        if (printFrame.contentWindow) {
                            printFrame.contentWindow.focus();
                            printFrame.contentWindow.print();
                            resolve(true);
                            return;
                        }
                    } catch (err) {
                        reject(err);
                        return;
                    }
                    reject(new Error('Print frame window unavailable'));
                }, 180);
            });

            printFrame.src = blobUrl;
            document.body.appendChild(printFrame);
        });
    }

    async function printActiveDocument(docData) {
        const safeHref = safeMediaUrl(docData && (docData.url || docData.data));
        if (!safeHref) {
            showToast('Document URL is invalid or unavailable for printing.', true);
            return;
        }

        const mime = String(docData.mime || docData.type || '').toLowerCase();
        const isImage = mime.startsWith('image/') || Boolean(notesDocument && notesDocument.querySelector('.doc-preview-body img'));
        if (isImage) {
            window.print();
            return;
        }

        // 1. Try direct print if embedded PDF iframe is same-origin
        const previewIframe = notesDocument ? notesDocument.querySelector('.doc-preview-body iframe') : null;
        let isSameOrigin = safeHref.startsWith('blob:') || safeHref.startsWith('data:');
        if (!isSameOrigin) {
            try {
                isSameOrigin = new URL(safeHref, window.location.href).origin === window.location.origin;
            } catch (e) {}
        }

        if (isSameOrigin && previewIframe && previewIframe.contentWindow) {
            try {
                previewIframe.contentWindow.focus();
                previewIframe.contentWindow.print();
                return;
            } catch (e) {}
        }

        // 2. Fetch cross-origin PDF (e.g. Supabase Storage) into same-origin Blob iframe so Chrome prints raw PDF pages only
        if (printBtn) printBtn.disabled = true;
        showToast('Preparing PDF for print...');
        try {
            const res = await fetch(safeHref, { mode: 'cors' });
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            const rawBlob = await res.blob();
            const pdfBlob = new Blob([rawBlob], { type: 'application/pdf' });
            const blobUrl = URL.createObjectURL(pdfBlob);
            await triggerHiddenBlobPrint(blobUrl);
        } catch (err) {
            // 3. Fallback: open standalone raw PDF or use print stylesheet hiding all page UI
            const popup = window.open(safeHref, '_blank', 'noopener');
            if (!popup) {
                window.print();
            } else {
                showToast('Opened raw PDF in a new tab — press Ctrl+P to print.');
            }
        } finally {
            if (printBtn) printBtn.disabled = false;
        }
    }

    printBtn.addEventListener('click', () => {
        const currentItem = items && items[activeIndex];
        const isAdminMode = checkIsAdmin();
        const docData = (currentItem && (isAdminMode || (!currentItem.comingSoon && !subjectData.comingSoon)))
            ? getItemDocFile(activeIndex, isQB ? currentQBView : 'notes')
            : null;
        if (!docData) {
            showToast('No PDF available to print.', true);
            return;
        }
        printActiveDocument(docData);
    });

    // 11. Mobile Drawer Navigation
    if (mobileSidebarToggle) {
        mobileSidebarToggle.addEventListener('click', () => {
            sidebarPanel.classList.toggle('open');
            sidebarBackdrop.classList.toggle('active');
        });
    }

    if (sidebarBackdrop) {
        sidebarBackdrop.addEventListener('click', () => {
            sidebarPanel.classList.remove('open');
            sidebarBackdrop.classList.remove('active');
        });
    }

    // 8. Add/Edit Unit/Topic functionality for Admins
    const addUnitBtn = document.getElementById('addUnitBtn');
    if (addUnitBtn) {
        addUnitBtn.addEventListener('click', () => {
            if (!checkIsAdmin()) {
                if (document.getElementById('adminToggleBtn')) {
                    document.getElementById('adminToggleBtn').click();
                } else {
                    alert('Please login as Admin to add new units.');
                }
                return;
            }
            openUnitModal(null);
        });
    }

    const unitModalBackdrop = document.getElementById('unitModalBackdrop');
    const closeUnitModalBtn = document.getElementById('closeUnitModalBtn');
    const cancelUnitModalBtn = document.getElementById('cancelUnitModalBtn');
    const unitForm = document.getElementById('unitForm');

    function openUnitModal(index = null) {
        if (!unitModalBackdrop) return;
        const isEdit = index !== null;
        const titleEl = document.getElementById('unitModalTitle');
        const indexEl = document.getElementById('unitModalIndex');
        const titleInput = document.getElementById('unitModalTitleInput');
        const nameInput = document.getElementById('unitModalNameInput');
        const comingSoonCheckbox = document.getElementById('unitComingSoonCheckbox');

        if (titleEl) titleEl.textContent = isEdit ? 'Edit Unit' : 'Add New Unit';
        if (indexEl) indexEl.value = isEdit ? index : '';
        if (isEdit && items[index]) {
            if (titleInput) titleInput.value = items[index].title || '';
            if (nameInput) nameInput.value = items[index].name || '';
            if (comingSoonCheckbox) comingSoonCheckbox.checked = Boolean(items[index].comingSoon);
        } else {
            if (titleInput) titleInput.value = '';
            if (nameInput) nameInput.value = '';
            if (comingSoonCheckbox) comingSoonCheckbox.checked = false;
        }
        unitModalBackdrop.classList.add('active');
        unitModalBackdrop.style.display = 'flex';
    }

    function closeUnitModal() {
        if (unitModalBackdrop) {
            unitModalBackdrop.classList.remove('active');
            unitModalBackdrop.style.display = 'none';
        }
        if (window.supabaseRealtime && typeof window.supabaseRealtime.flushDeferredSync === 'function') {
            window.supabaseRealtime.flushDeferredSync().catch(() => {});
        }
    }

    if (closeUnitModalBtn) closeUnitModalBtn.addEventListener('click', closeUnitModal);
    if (cancelUnitModalBtn) cancelUnitModalBtn.addEventListener('click', closeUnitModal);
    if (unitModalBackdrop) {
        unitModalBackdrop.addEventListener('click', (e) => {
            if (e.target === unitModalBackdrop) closeUnitModal();
        });
    }

    if (unitForm) {
        unitForm.addEventListener('submit', (e) => {
            e.preventDefault();
            if (!requireAdmin('save unit')) return;
            const titleInput = document.getElementById('unitModalTitleInput');
            const nameInput = document.getElementById('unitModalNameInput');
            const comingSoonCheckbox = document.getElementById('unitComingSoonCheckbox');
            const indexEl = document.getElementById('unitModalIndex');

            const title = titleInput ? titleInput.value.trim() : '';
            const name = nameInput ? nameInput.value.trim() : '';
            const comingSoon = comingSoonCheckbox ? comingSoonCheckbox.checked : false;
            const indexVal = indexEl ? indexEl.value : '';
            if (!title) return;

            const submitBtn = unitForm.querySelector('button[type="submit"]');
            if (submitBtn) submitBtn.disabled = true;

            try {
                const existingItem = indexVal !== '' ? items[parseInt(indexVal, 10)] : null;
                const chapterPayload = {
                    id: existingItem ? existingItem.id : `${subjectKey}-${isQB ? 'qb' : 'u'}${items.length + 1}-${Date.now()}`,
                    title,
                    unit: existingItem ? existingItem.unit : `Unit ${items.length + 1}`,
                    name,
                    comingSoon,
                    order: existingItem ? existingItem.order : items.length
                };

                if (window.catalogDraft && typeof window.catalogDraft.saveChapter === 'function') {
                    const res = window.catalogDraft.saveChapter({
                        subjectId: subjectKey,
                        resourceType: isQB ? 'qb' : 'notes',
                        chapter: chapterPayload
                    });
                    if (!res.ok) {
                        showToast(res.message || 'Failed to save chapter.', true);
                        return;
                    }
                }

                if (indexVal === '') activeIndex = items.length;
                closeUnitModal();
                refreshDataAndUI();
                showToast(`${existingItem ? `${itemSingular} updated` : `New ${itemSingular} added`} in Draft — click Publish Draft to go live.`);
            } finally {
                if (submitBtn) submitBtn.disabled = false;
            }
        });
    }

    const publishBtn = document.getElementById('publishBtn');
    if (publishBtn) {
        publishBtn.addEventListener('click', async () => {
            if (!requireAdmin('publish changes')) return;

            publishBtn.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i><span>Publishing...</span>`;
            publishBtn.disabled = true;

            try {
                let success = false;
                if (window.supabaseRealtime && typeof window.supabaseRealtime.pushAndBroadcast === 'function') {
                    success = await window.supabaseRealtime.pushAndBroadcast();
                }
                if (success === true) {
                    localStorage.setItem('hasUnpublishedChanges', 'false');
                    if (typeof window.updateUnpublishedBanner === 'function') {
                        window.updateUnpublishedBanner();
                    }
                    refreshDataAndUI();
                    if (typeof showToast === 'function') {
                        showToast('Changes published live to all users!');
                    }
                } else {
                    const lastErr = window.supabaseRealtime && typeof window.supabaseRealtime.getLastPublishError === 'function'
                        ? window.supabaseRealtime.getLastPublishError()
                        : null;
                    if (lastErr && lastErr.reloaded) {
                        refreshDataAndUI();
                    }
                    showToast((lastErr && lastErr.message) || 'Publish failed: Draft kept safely locally — retry anytime.', true);
                }
            } catch (err) {
                console.error(err);
                showToast('Failed to publish changes: ' + (err.message || err), true);
            } finally {
                publishBtn.innerHTML = `<i class="fa-solid fa-earth-americas"></i><span>Publish</span>`;
                publishBtn.disabled = false;
                if (typeof window.updateUnpublishedBanner === 'function') {
                    window.updateUnpublishedBanner();
                }
            }
        });
    }

    function renderInvalidRequestState() {
        const homeHref = typeof NavigationManager !== 'undefined' ? NavigationManager.getHomeUrl() : '../';
        const reasonTitle = isInvalidType ? 'Invalid Resource Type' : 'Subject Not Found';
        const reasonText = isInvalidType
            ? `The requested resource type "${escapeHTML(rawResType)}" is not valid.`
            : (rawSubjectParam
                ? `No subject matching "${escapeHTML(rawSubjectParam)}" was found.`
                : 'No subject was specified in the URL.');

        if (subjectHeading) subjectHeading.textContent = reasonTitle;
        if (resourceTypeBadge) resourceTypeBadge.textContent = 'Not Found';
        if (currentChapterName) currentChapterName.textContent = reasonTitle;
        if (chapterCount) chapterCount.textContent = '0 Items';
        if (chapterList) chapterList.innerHTML = '';
        if (statusText) statusText.textContent = 'Unavailable';
        if (downloadFileBtn) downloadFileBtn.style.display = 'none';
        if (printBtn) printBtn.style.display = 'none';
        document.title = `${reasonTitle} | Engineering Notes Hub`;

        if (notesDocument) {
            notesDocument.innerHTML = `
                <div style="padding: 4rem 2rem; text-align: center; color: var(--text-muted);">
                    <i class="fa-solid fa-circle-exclamation" style="font-size: 3.5rem; color: #f59e0b; margin-bottom: 1rem;"></i>
                    <h2 style="margin-bottom: 0.75rem; color: var(--text-dark);">${reasonTitle}</h2>
                    <p style="margin-bottom: 1.75rem; max-width: 460px; margin-left: auto; margin-right: auto;">${reasonText}</p>
                    <a href="${escapeHTML(homeHref)}" class="upload-action-pill" style="text-decoration: none; display: inline-flex; align-items: center; gap: 8px;">
                        <i class="fa-solid fa-house"></i> Back to Homepage
                    </a>
                </div>
            `;
        }
    }

    // Initial Load & Synchronous UI Render (strictly DB catalog v2)
    function refreshDataAndUI() {
        if (isInvalidType || !rawSubjectParam) {
            renderInvalidRequestState();
            return;
        }

        const refreshedResolved = resolveSubjectFromData(rawSubjectParam);
        if (!refreshedResolved.data) {
            isSubjectNotFound = true;
            renderInvalidRequestState();
            return;
        }
        isSubjectNotFound = false;
        subjectKey = refreshedResolved.key;
        subjectData = refreshedResolved.data;
        if (subjectHeading && subjectData) {
            subjectHeading.textContent = subjectData.title;
            document.title = `${subjectData.title} - ${typeLabel} | Engineering Notes Hub`;
        }
        renderViewerBreadcrumb();
        if (typeof NavigationManager !== 'undefined') {
            NavigationManager.connectHeaderTabs(subjectKey, resourceType === 'qb' ? 'qb' : (resourceType === 'assignments' ? 'assignments' : 'notes'));
        }

        items.length = 0;
        items.push(...getItemsFromSubject(subjectData));
        chapterCount.textContent = `${items.length} ${items.length === 1 ? itemSingular : itemPlural}`;

        let initialIndex = activeIndex || 0;
        if (!items[initialIndex]) {
            initialIndex = 0;
        }

        updateUploadBtnUI();
        renderItemList(chapterSearchInput ? chapterSearchInput.value : '');
        loadItemContent(initialIndex);
    }

    let activePdfMode = 'normal';

    function setPdfViewMode(mode) {
        const currentItem = items && items[activeIndex];
        const isAdminMode = checkIsAdmin();
        const isBlockedComingSoon = !isAdminMode && Boolean(!currentItem || currentItem.comingSoon || (subjectData && subjectData.comingSoon));
        const docFile = (!currentItem || isBlockedComingSoon) ? null : getItemDocFile(activeIndex, isQB ? currentQBView : 'notes');
        const hasPdf = Boolean(!isSubjectNotFound && !isInvalidType && docFile && (docFile.url || docFile.data));
        if (!hasPdf && mode !== 'normal') {
            mode = 'normal';
        }
        activePdfMode = mode;
        const body = document.body;
        const docCard = document.querySelector('.uploaded-document-card') || document.getElementById('notesDocument');

        body.classList.remove('full-site-mode');

        if (mode === 'normal') {
            if (document.fullscreenElement || document.webkitFullscreenElement) {
                if (document.exitFullscreen) document.exitFullscreen().catch(() => { });
                else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
            }
        } else if (mode === 'fullsite') {
            if (document.fullscreenElement || document.webkitFullscreenElement) {
                if (document.exitFullscreen) document.exitFullscreen().catch(() => { });
                else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
            }
            body.classList.add('full-site-mode');
        } else if (mode === 'fullscreen') {
            if (docCard) {
                if (docCard.requestFullscreen) {
                    docCard.requestFullscreen().catch(() => { });
                } else if (docCard.webkitRequestFullscreen) {
                    docCard.webkitRequestFullscreen();
                } else if (docCard.msRequestFullscreen) {
                    docCard.msRequestFullscreen();
                }
            }
        }

        document.querySelectorAll('.pdf-mode-btn').forEach(btn => {
            if (btn.dataset.mode === mode) {
                btn.classList.add('active');
            } else {
                btn.classList.remove('active');
            }
        });

        try { localStorage.setItem('pdfViewMode', mode); } catch (e) { }
    }

    function initPdfViewModeSwitcher() {
        const floatingBack = document.getElementById('floatingBackToHome');
        if (floatingBack && typeof NavigationManager !== 'undefined') {
            floatingBack.href = NavigationManager.getHomeUrl();
        }

        document.addEventListener('click', (e) => {
            const btn = e.target.closest('.pdf-mode-btn[data-mode]');
            if (btn && btn.dataset.mode) {
                setPdfViewMode(btn.dataset.mode);
            }
        });

        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && activePdfMode === 'fullsite') {
                setPdfViewMode('normal');
            }
        });

        const handleFullscreenChange = () => {
            if (!document.fullscreenElement && !document.webkitFullscreenElement) {
                if (activePdfMode === 'fullscreen') {
                    setPdfViewMode('normal');
                }
            }
        };

        document.addEventListener('fullscreenchange', handleFullscreenChange);
        document.addEventListener('webkitfullscreenchange', handleFullscreenChange);

        const savedMode = localStorage.getItem('pdfViewMode');
        if (savedMode && ['normal', 'fullsite', 'fullscreen'].includes(savedMode)) {
            if (savedMode !== 'fullscreen') {
                setPdfViewMode(savedMode);
            }
        }
    }

    function initSidebarToggle() {
        const sidebarPanel = document.getElementById('sidebarPanel');
        const sidebarBackdrop = document.getElementById('sidebarBackdrop');
        const mobileSidebarToggle = document.getElementById('mobileSidebarToggle');
        const toggleSidebarDesktopBtn = document.getElementById('toggleSidebarDesktopBtn');
        const toggleSidebarCollapseBtn = document.getElementById('toggleSidebarCollapseBtn');
        const closeMobileSidebarBtn = document.getElementById('closeMobileSidebarBtn');
        const toggleSidebarText = document.getElementById('toggleSidebarText');
        const toggleSidebarIcon = document.getElementById('toggleSidebarIcon');

        function updateSidebarToggleLabel(isHidden) {
            const isMobile = window.innerWidth <= 900;
            if (toggleSidebarText) {
                toggleSidebarText.textContent = isHidden
                    ? (isMobile ? 'Chapters' : 'Show Sidebar')
                    : (isMobile ? 'Hide Chapters' : 'Hide Sidebar');
            }
            if (toggleSidebarIcon) {
                toggleSidebarIcon.className = isHidden ? 'fa-solid fa-bars' : 'fa-solid fa-bars-staggered';
            }
        }

        function closeMobileDrawer() {
            if (!sidebarPanel) return;
            sidebarPanel.classList.remove('open');
            sidebarPanel.classList.remove('collapsed');
            if (sidebarBackdrop) sidebarBackdrop.classList.remove('active');
            updateSidebarToggleLabel(true);
        }

        function toggleSidebar(e) {
            if (e) e.stopPropagation();
            if (!sidebarPanel) return;

            if (window.innerWidth <= 900) {
                const isOpen = sidebarPanel.classList.toggle('open');
                sidebarPanel.classList.remove('collapsed');
                if (sidebarBackdrop) sidebarBackdrop.classList.toggle('active', isOpen);
                updateSidebarToggleLabel(!isOpen);
            } else {
                const isCollapsed = sidebarPanel.classList.toggle('collapsed');
                localStorage.setItem('sidebarCollapsed', isCollapsed ? 'true' : 'false');
                updateSidebarToggleLabel(isCollapsed);
            }
        }

        if (mobileSidebarToggle) {
            mobileSidebarToggle.addEventListener('click', toggleSidebar);
        }
        if (toggleSidebarDesktopBtn) {
            toggleSidebarDesktopBtn.addEventListener('click', toggleSidebar);
        }
        if (toggleSidebarCollapseBtn) {
            toggleSidebarCollapseBtn.addEventListener('click', toggleSidebar);
        }
        if (closeMobileSidebarBtn) {
            closeMobileSidebarBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                closeMobileDrawer();
            });
        }

        document.addEventListener('click', (e) => {
            if (window.innerWidth <= 900 && sidebarPanel && sidebarPanel.classList.contains('open')) {
                if (!sidebarPanel.contains(e.target) && (!mobileSidebarToggle || !mobileSidebarToggle.contains(e.target)) && (!toggleSidebarDesktopBtn || !toggleSidebarDesktopBtn.contains(e.target))) {
                    closeMobileDrawer();
                }
            }
        });

        window.addEventListener('resize', () => {
            if (window.innerWidth <= 900) {
                if (sidebarPanel && !sidebarPanel.classList.contains('open')) {
                    closeMobileDrawer();
                }
            } else if (sidebarBackdrop) {
                sidebarBackdrop.classList.remove('active');
                if (sidebarPanel) sidebarPanel.classList.remove('open');
                updateSidebarToggleLabel(sidebarPanel ? sidebarPanel.classList.contains('collapsed') : false);
            }
        });

        if (window.innerWidth <= 900) {
            closeMobileDrawer();
        } else if (localStorage.getItem('sidebarCollapsed') === 'true' && sidebarPanel) {
            sidebarPanel.classList.add('collapsed');
            updateSidebarToggleLabel(true);
        }

        window.addEventListener('academicStateRefreshed', () => {
            refreshDataAndUI();
        });
    }


    async function init() {
        initSidebarToggle();
        initPdfViewModeSwitcher();

        const itemListEl = document.getElementById('chapterList') || document.getElementById('notesDocument');
        const loadingHTML = (window.LoadingContentManager && typeof window.LoadingContentManager.getLoadingSpinnerHTML === 'function')
            ? window.LoadingContentManager.getLoadingSpinnerHTML('Loading latest notes from Supabase...')
            : '<div style="text-align: center; padding: 40px; color: #64748b;"><i class="fa-solid fa-spinner fa-spin fa-2x"></i><p style="margin-top: 10px;">Loading latest notes from Supabase...</p></div>';

        if (itemListEl) {
            itemListEl.innerHTML = loadingHTML;
        }

        const hasSyncedBefore = window.supabaseRealtime && typeof window.supabaseRealtime.hasSyncedCatalog === 'function'
            ? window.supabaseRealtime.hasSyncedCatalog()
            : false;

        if (hasSyncedBefore) {
            refreshDataAndUI();
        }

        if (window.supabaseRealtime && window.supabaseRealtime.pullLatest) {
            try {
                await window.supabaseRealtime.pullLatest(!hasSyncedBefore);
            } catch (e) {
                console.warn('Initial cloud pull:', e);
            }
        }

        refreshDataAndUI();

        if (window.supabaseRealtime) {
            window.supabaseRealtime.subscribe(() => {
                refreshDataAndUI();
            });
        }
    }

    window.addEventListener('auth_state_changed', () => {
        updateUploadBtnUI();
        if (typeof NavigationManager !== 'undefined' && subjectKey) {
            NavigationManager.connectHeaderTabs(subjectKey, isQB ? 'qb' : 'notes');
        }
        renderItemList(chapterSearchInput ? chapterSearchInput.value : '');
        if (items && items.length > 0 && typeof loadItemContent === 'function') {
            loadItemContent(activeIndex);
        }
        updateDownloadBtnUI();
    });

    init();
});
