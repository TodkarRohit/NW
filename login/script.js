// Engineering Notes Hub - Home Page & Subject Management Script

document.addEventListener('DOMContentLoaded', async () => {
    const searchInput = document.getElementById('searchInput');
    const searchClearBtn = document.getElementById('searchClearBtn');
    const searchCounter = document.getElementById('searchCounter');
    const subjectsContainer = document.getElementById('subjectsContainer');
    const branchUnavailableMessage = document.getElementById('branchUnavailableMessage');
    const noResultsMessage = document.getElementById('noResultsMessage');
    const addSubjectBtn = document.getElementById('addSubjectBtn');

    // Sidebar & Branch/Semester Filter Elements
    const homeBranchList = document.getElementById('homeBranchList');
    const homeSemesterList = document.getElementById('homeSemesterList');
    const semesterFilterSelect = document.getElementById('semesterFilterSelect');
    const semesterSectionToggle = document.getElementById('semesterSectionToggle');
    const branchSectionToggle = document.getElementById('branchSectionToggle');

    function initCollapsibleSidebarSection(toggleBtn, listEl) {
        if (!toggleBtn || !listEl) return;
        listEl.classList.remove('is-section-collapsed');
        toggleBtn.setAttribute('aria-expanded', 'true');
        toggleBtn.addEventListener('click', () => {
            const isCollapsed = listEl.classList.toggle('is-section-collapsed');
            toggleBtn.setAttribute('aria-expanded', isCollapsed ? 'false' : 'true');
        });
    }
    initCollapsibleSidebarSection(semesterSectionToggle, homeSemesterList);
    initCollapsibleSidebarSection(branchSectionToggle, homeBranchList);
    const addBranchBtn = document.getElementById('addBranchBtn');
    const branchModalBackdrop = document.getElementById('branchModalBackdrop');
    const closeBranchModalBtn = document.getElementById('closeBranchModalBtn');
    const cancelBranchModalBtn = document.getElementById('cancelBranchModalBtn');
    const branchForm = document.getElementById('branchForm');
    const branchModalTitle = document.getElementById('branchModalTitle');
    const branchModalEditCode = document.getElementById('branchModalEditCode');
    const branchCodeInput = document.getElementById('branchCodeInput');
    const branchNameInput = document.getElementById('branchNameInput');

    // Admin Empty Branch Box Elements
    const adminAddBranchSubjectBox = document.getElementById('adminAddBranchSubjectBox');
    const emptyBranchAddSubjectBtn = document.getElementById('emptyBranchAddSubjectBtn');
    const emptyBranchName = document.getElementById('emptyBranchName');

    // Subject Modal Elements
    const subjectModalBackdrop = document.getElementById('subjectModalBackdrop');
    const closeSubjectModalBtn = document.getElementById('closeSubjectModalBtn');
    const cancelSubjectModalBtn = document.getElementById('cancelSubjectModalBtn');
    const subjectForm = document.getElementById('subjectForm');
    const subjectModalTitle = document.getElementById('subjectModalTitle');
    const subjectModalEditId = document.getElementById('subjectModalEditId');
    const subjectTitleInput = document.getElementById('subjectTitleInput');
    const subjectCodeInput = document.getElementById('subjectCodeInput');
    const subjectSemSelect = document.getElementById('subjectSemSelect');
    const subjectAliasesInput = document.getElementById('subjectAliasesInput');
    const subjectComingSoonCheckbox = document.getElementById('subjectComingSoonCheckbox');
    const branchCheckboxesContainer = document.getElementById('subjectBranchesGrid');

    // Resource Modules & Custom Links Elements
    const resNotesCheckbox = document.getElementById('resNotesCheckbox');
    const resQbCheckbox = document.getElementById('resQbCheckbox');
    const resAssCheckbox = document.getElementById('resAssCheckbox');
    const addCustomLinkBtn = document.getElementById('addCustomLinkBtn');
    const customLinksContainer = document.getElementById('customLinksContainer');

    // General Confirm Modal
    const confirmModalBackdrop = document.getElementById('confirmModalBackdrop');
    const confirmModalMessage = document.getElementById('confirmModalMessage');
    const confirmOkBtn = document.getElementById('confirmOkBtn');
    const confirmCancelBtn = document.getElementById('confirmCancelBtn');

    // Subject Delete Options Modal
    const subjectDeleteOptionsModal = document.getElementById('subjectDeleteOptionsModal');
    const subjectDeleteModalSubtext = document.getElementById('subjectDeleteModalSubtext');
    const deleteActiveBranchName = document.getElementById('deleteActiveBranchName');
    const deleteCurrentBranchOnlyBtn = document.getElementById('deleteCurrentBranchOnlyBtn');
    const deleteGlobalSubjectBtn = document.getElementById('deleteGlobalSubjectBtn');
    const cancelDeleteOptionsBtn = document.getElementById('cancelDeleteOptionsBtn');

    function customConfirm(message) {
        if (typeof window.customConfirm === 'function') {
            return window.customConfirm(message);
        }
        return Promise.resolve(confirm(message));
    }

    const publishStateBtn = document.getElementById('publishStateBtn');
    const openAdminSettingsBtn = document.getElementById('openAdminSettingsBtn');
    const manageSemestersBtn = document.getElementById('manageSemestersBtn');
    const semesterModalBackdrop = document.getElementById('semesterModalBackdrop');
    const closeSemesterModalBtn = document.getElementById('closeSemesterModalBtn');
    const semesterAddForm = document.getElementById('semesterAddForm');
    const newSemesterNameInput = document.getElementById('newSemesterNameInput');
    const semestersListContainer = document.getElementById('semestersListContainer');

    function checkAdminState() {
        const isAdmin = typeof window.checkIsAdmin === 'function' ? window.checkIsAdmin() : false;

        if (openAdminSettingsBtn) openAdminSettingsBtn.style.display = isAdmin ? 'inline-flex' : 'none';
        if (addSubjectBtn) addSubjectBtn.style.display = isAdmin ? 'inline-flex' : 'none';
        if (manageSemestersBtn) manageSemestersBtn.style.display = isAdmin ? 'inline-flex' : 'none';
        if (addBranchBtn) addBranchBtn.style.display = isAdmin ? 'inline-flex' : 'none';
        if (publishStateBtn) publishStateBtn.style.display = isAdmin ? 'inline-flex' : 'none';

        return isAdmin;
    }

    if (publishStateBtn) {
        publishStateBtn.addEventListener('click', async () => {
            if (!requireAdmin('publish changes')) return;
            publishStateBtn.disabled = true;
            const originalHTML = publishStateBtn.innerHTML;
            publishStateBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> <span>Publishing...</span>';
            showToast('Publishing draft changes live to server...');

            try {
                if (!window.supabaseRealtime || typeof window.supabaseRealtime.pushAndBroadcast !== 'function') {
                    throw new Error('Supabase sync service is unavailable.');
                }
                const success = await window.supabaseRealtime.pushAndBroadcast();
                if (success === true) {
                    localStorage.setItem('hasUnpublishedChanges', 'false');
                    if (typeof window.updateUnpublishedBanner === 'function') {
                        window.updateUnpublishedBanner();
                    }
                    showToast('Published all changes live to all devices!');
                    if (typeof renderBranchesSidebar === 'function') renderBranchesSidebar();
                    if (typeof renderSemestersFilter === 'function') renderSemestersFilter();
                    if (typeof renderSubjectsGrid === 'function') {
                        renderSubjectsGrid(searchInput ? searchInput.value : '');
                    }
                } else {
                    const lastErr = typeof window.supabaseRealtime.getLastPublishError === 'function'
                        ? window.supabaseRealtime.getLastPublishError()
                        : null;
                    if (typeof window.updateUnpublishedBanner === 'function') {
                        window.updateUnpublishedBanner();
                    }
                    if (lastErr && lastErr.reloaded) {
                        showToast(lastErr.message || 'Reloaded latest server catalog.');
                        renderBranchesSidebar();
                        renderSemestersFilter();
                        renderSubjectsGrid(searchInput ? searchInput.value : '');
                    } else {
                        showToast((lastErr && lastErr.message) || 'Publish failed: Draft kept safely locally — click Publish to retry.', true);
                    }
                }
            } catch (err) {
                console.error('Publish error:', err);
                showToast('Failed to publish changes: ' + (err.message || 'Draft kept locally — click Publish to retry.'), true);
            } finally {
                publishStateBtn.disabled = false;
                publishStateBtn.innerHTML = originalHTML;
                if (typeof window.updateUnpublishedBanner === 'function') {
                    window.updateUnpublishedBanner();
                }
            }
        });
    }

    class BranchManager {
        getActiveBranch() {
            const activeItem = homeBranchList
                ? homeBranchList.querySelector('.branch-item[data-branch].active')
                : document.querySelector('#homeBranchList .branch-item[data-branch].active');
            return (activeItem && activeItem.dataset.branch) || localStorage.getItem('user_branch') || 'ALL';
        }

        renderSidebar() {
            if (!homeBranchList) return;

            const isAdmin = checkAdminState();
            const availableBranches = typeof window.getAvailableBranches === 'function'
                ? window.getAvailableBranches()
                : [];

            const allBranchOption = { code: 'ALL', name: 'All Branches', isAll: true };
            const nonAllBranches = availableBranches.filter(b => b && b.code !== 'ALL');
            const sidebarBranches = [allBranchOption, ...nonAllBranches];

            let activeBranch = localStorage.getItem('user_branch');
            if (!activeBranch || !sidebarBranches.some(b => b.code === activeBranch)) {
                activeBranch = 'ALL';
                localStorage.setItem('user_branch', activeBranch);
            }

            homeBranchList.innerHTML = sidebarBranches.map((b) => {
                const safeCode = escapeHTML(b.code);
                const bIdx = nonAllBranches.findIndex(nb => nb.code === b.code);
                return `
                <li style="position: relative; display: flex; align-items: center; justify-content: space-between;">
                    <a href="#" class="branch-item ${b.code === activeBranch ? 'active' : ''}" data-branch="${safeCode}" style="flex: 1;">
                        ${escapeHTML(b.name)}
                    </a>
                    ${isAdmin && !b.isAll ? `
                        <div class="branch-admin-actions" style="display: flex; align-items: center; gap: 3px; padding-right: 4px;">
                            ${bIdx > 0 ? `<button type="button" class="reorder-btn move-branch-up-btn" data-code="${safeCode}" title="Move Up"><i class="fa-solid fa-arrow-up"></i></button>` : ''}
                            ${bIdx < nonAllBranches.length - 1 ? `<button type="button" class="reorder-btn move-branch-down-btn" data-code="${safeCode}" title="Move Down"><i class="fa-solid fa-arrow-down"></i></button>` : ''}
                            <button type="button" class="edit-branch-btn" data-code="${safeCode}" style="background: transparent; border: none; color: #0ea5e9; cursor: pointer; padding: 3px;" title="Edit Branch">
                                <i class="fa-solid fa-pen-to-square"></i>
                            </button>
                            <button type="button" class="delete-branch-btn" data-code="${safeCode}" style="background: transparent; border: none; color: #ef4444; cursor: pointer; padding: 3px;" title="Delete Branch">
                                <i class="fa-solid fa-trash"></i>
                            </button>
                        </div>
                    ` : ''}
                </li>
            `;
            }).join('');

            homeBranchList.querySelectorAll('.branch-item[data-branch]').forEach(item => {
                item.addEventListener('click', (e) => {
                    e.preventDefault();
                    homeBranchList.querySelectorAll('.branch-item[data-branch]').forEach(b => b.classList.remove('active'));
                    item.classList.add('active');
                    const branchName = item.dataset.branch;

                    showToast(`Switched to ${item.textContent.trim()} Branch`);
                    localStorage.setItem('user_branch', branchName);
                    renderSemestersFilter();
                    renderSubjectsGrid(searchInput ? searchInput.value : '');
                });
            });

            if (isAdmin) {
                const reorderBranch = (code, dir) => {
                    const idx = nonAllBranches.findIndex(b => b.code === code);
                    const target = idx + dir;
                    if (idx < 0 || target < 0 || target >= nonAllBranches.length) return;
                    const codes = nonAllBranches.map(b => b.code);
                    [codes[idx], codes[target]] = [codes[target], codes[idx]];
                    const res = window.catalogDraft.reorderBranches(codes);
                    if (res.ok) {
                        this.renderSidebar();
                        renderSemestersFilter();
                        renderSubjectsGrid(searchInput ? searchInput.value : '');
                        showToast('Branch order updated (Draft — click Publish Draft to go live).');
                    } else {
                        showToast(res.message || 'Failed to reorder branch.', true);
                    }
                };

                document.querySelectorAll('.move-branch-up-btn').forEach(btn => {
                    btn.addEventListener('click', (e) => { e.stopPropagation(); reorderBranch(btn.dataset.code, -1); });
                });
                document.querySelectorAll('.move-branch-down-btn').forEach(btn => {
                    btn.addEventListener('click', (e) => { e.stopPropagation(); reorderBranch(btn.dataset.code, 1); });
                });

                document.querySelectorAll('.edit-branch-btn').forEach(btn => {
                    btn.addEventListener('click', (e) => {
                        e.stopPropagation();
                        branchService.openModal(btn.dataset.code);
                    });
                });

                document.querySelectorAll('.delete-branch-btn').forEach(btn => {
                    btn.addEventListener('click', async (e) => {
                        e.stopPropagation();
                        const bCode = btn.dataset.code;
                        const bObj = availableBranches.find(b => b.code === bCode);
                        const bName = bObj ? bObj.name : bCode;

                        if (await customConfirm(`Are you sure you want to delete branch "${bName}"?`)) {
                            await branchService.deleteBranch(bCode, bName);
                        }
                    });
                });
            }
        }

        openModal(editCode = null) {
            if (!branchModalBackdrop) return;

            branchModalEditCode.value = editCode || '';
            const availableBranches = typeof window.getAvailableBranches === 'function' ? window.getAvailableBranches() : [];

            if (editCode) {
                const bObj = availableBranches.find(b => b.code === editCode);
                branchModalTitle.textContent = 'Edit Branch';
                branchCodeInput.value = editCode;
                branchCodeInput.disabled = true;
                branchNameInput.value = bObj ? bObj.name : editCode;
            } else {
                branchModalTitle.textContent = 'Add New Branch';
                branchForm.reset();
                branchCodeInput.disabled = false;
            }

            branchModalBackdrop.style.display = 'flex';
        }

        closeModal() {
            if (branchModalBackdrop) branchModalBackdrop.style.display = 'none';
            if (window.supabaseRealtime && typeof window.supabaseRealtime.flushDeferredSync === 'function') {
                window.supabaseRealtime.flushDeferredSync().catch(() => {});
            }
        }

        deleteBranch(bCode, bName) {
            if (!requireAdmin('delete branches')) return;
            const res = window.catalogDraft.deleteBranch(bCode);
            if (res.ok) {
                if (this.getActiveBranch() === bCode) {
                    localStorage.setItem('user_branch', 'ALL');
                }
                this.renderSidebar();
                renderSemestersFilter();
                renderSubjectsGrid(searchInput ? searchInput.value : '');
                showToast(`Branch "${bName}" removed in Draft — click Publish Draft to go live.`);
            } else {
                showToast(res.message || 'Failed to delete branch.', true);
            }
        }

        saveBranch(code, name, editCode) {
            if (!requireAdmin('save branch')) return;
            const upperCode = String(editCode || code || '').trim().toUpperCase();
            const cleanName = String(name || upperCode).trim();
            const res = window.catalogDraft.saveBranch({
                code: upperCode,
                name: cleanName,
                editCode
            });
            if (res.ok) {
                this.closeModal();
                this.renderSidebar();
                renderSemestersFilter();
                renderSubjectsGrid(searchInput ? searchInput.value : '');
                showToast(`Branch "${cleanName}" saved as Draft — click Publish Draft to go live.`);
            } else {
                showToast(res.message || 'Failed to save branch.', true);
            }
        }
    }

    const branchService = new BranchManager();

    function getActiveBranch() {
        return branchService.getActiveBranch();
    }

    function renderBranchesSidebar() {
        branchService.renderSidebar();
    }

    function normalizeSemesterLabel(val) {
        return String(val || '').replace(/\s+/g, ' ').trim();
    }

    function parseSemesterSortOrder(label) {
        const m = String(label || '').match(/\d+/);
        return m ? parseInt(m[0], 10) : 999;
    }

    function getBranchScopedSubjects(branchCode) {
        const allSubjects = typeof window.getAvailableSubjects === 'function'
            ? window.getAvailableSubjects()
            : [];
        if (!branchCode || branchCode === 'ALL') return allSubjects;
        return allSubjects.filter((subj) => {
            const branches = subj.branches || ['ALL'];
            return branches.includes('ALL') || branches.includes(branchCode);
        });
    }

    function getActiveSemester() {
        const stored = localStorage.getItem('user_semester');
        return stored ? normalizeSemesterLabel(stored) : 'ALL';
    }

    function setActiveSemester(semValue) {
        const nextVal = (!semValue || semValue === 'ALL') ? 'ALL' : normalizeSemesterLabel(semValue);
        localStorage.setItem('user_semester', nextVal);
        if (semesterFilterSelect) {
            semesterFilterSelect.value = nextVal;
        }
        if (homeSemesterList) {
            homeSemesterList.querySelectorAll('.semester-item').forEach((el) => {
                el.classList.toggle('active', (el.dataset.semester || 'ALL') === nextVal);
            });
        }
        renderSubjectsGrid(searchInput ? searchInput.value : '');
    }

    function renderSemestersFilter() {
        const activeBranch = getActiveBranch();
        const branchSubjects = getBranchScopedSubjects(activeBranch);
        const countsBySem = new Map();

        branchSubjects.forEach((subj) => {
            const semLabel = normalizeSemesterLabel(subj.semester);
            if (!semLabel) return;
            countsBySem.set(semLabel, (countsBySem.get(semLabel) || 0) + 1);
        });

        const dynamicSemesters = Array.from(countsBySem.entries())
            .filter(([, count]) => count > 0)
            .sort((a, b) => {
                const nA = parseSemesterSortOrder(a[0]);
                const nB = parseSemesterSortOrder(b[0]);
                if (nA !== nB) return nA - nB;
                return a[0].localeCompare(b[0]);
            })
            .map(([label, count]) => ({ label, count }));

        let activeSem = getActiveSemester();
        if (activeSem !== 'ALL' && !dynamicSemesters.some(s => s.label === activeSem)) {
            activeSem = 'ALL';
            localStorage.setItem('user_semester', 'ALL');
        }

        if (homeSemesterList) {
            const items = [
                { value: 'ALL', label: 'All Semesters', count: branchSubjects.length },
                ...dynamicSemesters.map(s => ({ value: s.label, label: s.label, count: s.count }))
            ];
            homeSemesterList.innerHTML = items.map((item) => {
                const safeVal = escapeHTML(item.value);
                const isActive = item.value === activeSem;
                return `
                    <li>
                        <a href="#" class="branch-item semester-item ${isActive ? 'active' : ''}" data-semester="${safeVal}">
                            <span>${escapeHTML(item.label)}</span>
                            <span class="sidebar-count-pill">${item.count}</span>
                        </a>
                    </li>
                `;
            }).join('');

            homeSemesterList.querySelectorAll('.semester-item').forEach((el) => {
                el.addEventListener('click', (e) => {
                    e.preventDefault();
                    setActiveSemester(el.dataset.semester || 'ALL');
                });
            });
        }

        if (semesterFilterSelect) {
            const optHtml = [
                `<option value="ALL">All Semesters</option>`,
                ...dynamicSemesters.map((s) => `<option value="${escapeHTML(s.label)}">${escapeHTML(s.label)} (${s.count})</option>`)
            ].join('');
            semesterFilterSelect.innerHTML = optHtml;
            semesterFilterSelect.value = activeSem;
        }
    }

    if (semesterFilterSelect) {
        semesterFilterSelect.addEventListener('change', (e) => {
            setActiveSemester(e.target.value || 'ALL');
        });
    }

    if (addBranchBtn) addBranchBtn.addEventListener('click', () => branchService.openModal(null));
    if (closeBranchModalBtn) closeBranchModalBtn.addEventListener('click', () => branchService.closeModal());
    if (cancelBranchModalBtn) cancelBranchModalBtn.addEventListener('click', () => branchService.closeModal());

    if (branchForm) {
        branchForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            const submitBtn = branchForm.querySelector('button[type="submit"]');
            if (submitBtn) submitBtn.disabled = true;

            try {
                const editCode = branchModalEditCode.value;
                const rawCodeInput = branchCodeInput.value.trim().toUpperCase();
                const code = (typeof window.canonicalBranchCode === 'function')
                    ? window.canonicalBranchCode(rawCodeInput)
                    : rawCodeInput.replace(/[^A-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '');
                const name = branchNameInput.value.trim();

                if (!code || !name) {
                    alert('Please enter both branch code and name.');
                    return;
                }

                await branchService.saveBranch(code, name, editCode);
            } finally {
                if (submitBtn) submitBtn.disabled = false;
            }
        });
    }

// Stable row ordering helper: available resources first, Coming Soon below, original relative order preserved
function orderSubjectResourceSpecs(resourceSpecs) {
    const list = Array.isArray(resourceSpecs) ? resourceSpecs : [];
    return [
        ...list.filter(spec => spec && spec.publicEnabled),
        ...list.filter(spec => spec && !spec.publicEnabled)
    ];
}
window.orderSubjectResourceSpecs = orderSubjectResourceSpecs;

// SubjectCard OOP Class Definition (DB-driven catalog v2)
class SubjectCard {
    constructor(subj) {
        this.id = subj.id || subj.slug || '';
        this.slug = subj.slug || this.id;
        this.code = subj.code || '';
        this.title = subj.title || '';
        this.aliases = Array.isArray(subj.aliases) ? subj.aliases : [];
        this.semester = subj.semester || 'Semester 2';
        this.branches = Array.isArray(subj.branches) && subj.branches.length ? subj.branches : ['ALL'];
        this.order = Number.isFinite(Number(subj.order)) ? Number(subj.order) : 0;
        this.comingSoon = Boolean(subj.comingSoon);
        this.resources = subj.resources || { notes: true, qb: true, assignments: true };
        this.customLinks = Array.isArray(subj.customLinks) ? subj.customLinks : [];
        this.chapters = Array.isArray(subj.chapters) ? subj.chapters : [];
        this.questionBanks = Array.isArray(subj.questionBanks) ? subj.questionBanks : [];
        this.assignments = Array.isArray(subj.assignments) ? subj.assignments : [];
    }

    render(isAdmin = false, staggerIdx = 0) {
        const branchesDisplay = (this.branches || ['ALL']).join(', ');
        const res = this.resources || { notes: true, qb: true, assignments: true };
        const customLinks = this.customLinks || [];
        const unitCount = Array.isArray(this.chapters) ? this.chapters.length : 0;
        const qbCount = Array.isArray(this.questionBanks) ? this.questionBanks.length : 0;

        let resourceLinksHTML = '';

        const safeSubjId = encodeURIComponent(this.id || '');
        const safeSubjIdAttr = escapeHTML(this.id || '');
        const notesUrl = typeof NavigationManager !== 'undefined' ? NavigationManager.getNotesUrl(this.id) : `../notes/viewer.html?subject=${safeSubjId}&type=notes`;
        const qbUrl = typeof NavigationManager !== 'undefined' ? NavigationManager.getQuestionBankUrl(this.id) : `../question_bank/viewer.html?subject=${safeSubjId}&type=qb`;
        const assUrl = typeof NavigationManager !== 'undefined' ? NavigationManager.getAssignmentsUrl(this.id) : `../assignments/assignments.html?subject=${safeSubjId}`;

        const isResEnabled = (val) => val !== false && val !== 'false' && val !== 0 && val !== '0';

        const resourceSpecs = [
            {
                key: 'notes',
                label: 'Study Notes',
                icon: 'fa-solid fa-book-open',
                btnClass: 'btn-notes',
                url: notesUrl,
                publicEnabled: !this.comingSoon && isResEnabled(res.notes)
            },
            {
                key: 'qb',
                label: 'Question Banks',
                icon: 'fa-solid fa-circle-question',
                btnClass: 'btn-qb',
                url: qbUrl,
                publicEnabled: !this.comingSoon && isResEnabled(res.qb)
            },
            {
                key: 'assignments',
                label: 'Assignments',
                icon: 'fa-solid fa-folder-open',
                btnClass: 'btn-assignments',
                url: assUrl,
                publicEnabled: !this.comingSoon && isResEnabled(res.assignments)
            }
        ];

        const orderedResourceSpecs = orderSubjectResourceSpecs(resourceSpecs);
        orderedResourceSpecs.forEach((spec, idx) => {
            if (spec.publicEnabled) {
                const primaryClass = idx === 0 ? ' btn-primary-row' : '';
                resourceLinksHTML += `
                    <a href="${escapeHTML(spec.url)}" class="btn ${spec.btnClass}${primaryClass}">
                        <i class="${spec.icon}"></i> <span>${spec.label}</span>
                    </a>
                `;
            } else if (isAdmin) {
                resourceLinksHTML += `
                    <a href="${escapeHTML(spec.url)}" class="btn btn-coming-soon btn-admin-manage" title="${spec.label} is Coming Soon to public — Click to add/edit/publish as Admin">
                        <span class="btn-label"><i class="${spec.icon}"></i> ${spec.label}</span>
                        <span class="btn-soon-pill btn-soon-admin-pill">Coming soon &bull; Admin</span>
                    </a>
                `;
            } else {
                resourceLinksHTML += `
                    <button type="button" class="btn btn-coming-soon" disabled title="${spec.label} coming soon">
                        <span class="btn-label"><i class="${spec.icon}"></i> ${spec.label}</span>
                        <span class="btn-soon-pill">Coming Soon</span>
                    </button>
                `;
            }
        });

        customLinks.forEach(link => {
            if (link && link.title && link.url && /^https?:\/\//i.test(String(link.url).trim())) {
                resourceLinksHTML += `
                    <a href="${escapeHTML(link.url.trim())}" target="_blank" rel="noopener noreferrer" class="btn btn-custom-link">
                        <i class="${escapeHTML(link.icon || 'fa-solid fa-link')}"></i> <span>${escapeHTML(link.title)}</span>
                    </a>
                `;
            }
        });

        const safeStagger = Math.min(Math.max(0, Number(staggerIdx) || 0), 5);
        const countLabel = unitCount > 0 ? `${unitCount} ${unitCount === 1 ? 'Unit' : 'Units'}` : (qbCount > 0 ? `${qbCount} QB` : '');

        return `
            <article class="subject-card" data-subject="${safeSubjIdAttr}" style="--stagger:${safeStagger};">
                <div class="card-header">
                    <div class="card-header-top">
                        <div class="subject-eyebrow">
                            ${this.code ? `<span class="subject-code-badge">${escapeHTML(this.code)}</span>` : ''}
                            <span class="semester-tag">${escapeHTML(this.semester || 'Semester 2')}</span>
                            <span class="branch-meta-pill">${escapeHTML(branchesDisplay)}</span>
                            ${countLabel ? `<span class="count-meta-pill">${escapeHTML(countLabel)}</span>` : ''}
                            ${this.comingSoon ? `<span class="coming-soon-badge">Coming Soon</span>` : ''}
                        </div>
                        ${isAdmin ? `
                            <div class="card-admin-actions">
                                <button type="button" class="reorder-btn move-subject-up-btn" data-id="${safeSubjIdAttr}" title="Move Up" aria-label="Move subject up"><i class="fa-solid fa-arrow-up"></i></button>
                                <button type="button" class="reorder-btn move-subject-down-btn" data-id="${safeSubjIdAttr}" title="Move Down" aria-label="Move subject down"><i class="fa-solid fa-arrow-down"></i></button>
                                <button type="button" class="edit-subject-btn" data-id="${safeSubjIdAttr}" title="Edit Subject" aria-label="Edit subject"><i class="fa-solid fa-pen-to-square"></i></button>
                                <button type="button" class="delete-subject-btn" data-id="${safeSubjIdAttr}" title="Delete Subject" aria-label="Delete subject"><i class="fa-solid fa-trash"></i></button>
                            </div>
                        ` : ''}
                    </div>
                    <h2>${escapeHTML(this.title)}</h2>
                </div>
                <div class="resource-links">
                    ${resourceLinksHTML}
                </div>
            </article>
        `;
    }

    save(editId = null) {
        if (!requireAdmin('save subject')) return false;
        const targetId = (editId && typeof editId === 'string' && editId.trim()) ? editId.trim() : this.id;
        const payload = {
            id: targetId,
            slug: this.slug || targetId,
            code: this.code,
            title: this.title,
            aliases: this.aliases,
            semester: this.semester,
            branches: this.branches,
            order: this.order,
            comingSoon: this.comingSoon,
            resources: this.resources,
            customLinks: this.customLinks,
            chapters: this.chapters,
            questionBanks: this.questionBanks,
            assignments: this.assignments
        };

        if (window.catalogDraft && typeof window.catalogDraft.saveSubject === 'function') {
            const res = window.catalogDraft.saveSubject(payload, editId || null);
            if (!res.ok) {
                throw new Error(res.message || 'Failed to save subject');
            }
            return true;
        }
        throw new Error('Catalog draft store unavailable.');
    }

    static deleteGlobally(sId, title = '') {
        if (!requireAdmin('delete subject')) return false;
        if (window.catalogDraft && typeof window.catalogDraft.deleteSubject === 'function') {
            const res = window.catalogDraft.deleteSubject({ id: sId });
            if (!res.ok) {
                showToast(res.message || 'Failed to delete subject.', true);
                return false;
            }
            return true;
        }
        return false;
    }

    static reorderSubjects(orderedIds) {
        if (!requireAdmin('reorder subjects')) return false;
        if (window.catalogDraft && typeof window.catalogDraft.reorderSubjects === 'function') {
            const res = window.catalogDraft.reorderSubjects(orderedIds);
            if (!res.ok) {
                showToast(res.message || 'Failed to reorder subjects.', true);
                return false;
            }
            return true;
        }
        return false;
    }

    static async pushToSupabase() {
        if (window.supabaseRealtime && typeof window.supabaseRealtime.pushAndBroadcast === 'function') {
            await window.supabaseRealtime.pushAndBroadcast();
        }
    }

    static async loadFromSupabase() {
        if (window.supabaseRealtime && typeof window.supabaseRealtime.pullLatest === 'function') {
            await window.supabaseRealtime.pullLatest(true);
        }
    }
}
window.SubjectCard = SubjectCard;

    function matchesSubjectSearch(subj, searchLower) {
        if (typeof window.matchesCatalogSearch === 'function') {
            return window.matchesCatalogSearch(subj, searchLower);
        }
        const title = (subj.title || '').toLowerCase();
        const sem = (subj.semester || '').toLowerCase();
        const id = (subj.id || '').toLowerCase();
        const code = (subj.code || '').toLowerCase();
        const aliases = Array.isArray(subj.aliases) ? subj.aliases.join(' ').toLowerCase() : '';
        return title.includes(searchLower) || sem.includes(searchLower) || id.includes(searchLower) || code.includes(searchLower) || aliases.includes(searchLower);
    }

    // Dynamic Grid Renderer (replays stagger entrance strictly once on initial load, never on sync/poll)
    let hasPlayedInitialCardEntrance = false;
    function renderSubjectsGrid(query = '') {
        if (!subjectsContainer) return;

        const activeBranch = getActiveBranch();
        const activeSemester = getActiveSemester();
        const isAdmin = checkAdminState();
        const searchLower = query.toLowerCase().trim();

        const uniqueSubjects = typeof window.getAvailableSubjects === 'function'
            ? window.getAvailableSubjects()
            : [];

        // Filter by branch ('ALL' shows every branch's subjects)
        const branchSubjects = activeBranch === 'ALL'
            ? uniqueSubjects
            : uniqueSubjects.filter(subj => {
                const branches = subj.branches || ['ALL'];
                return branches.includes('ALL') || branches.includes(activeBranch);
            });

        // Filter by active semester (combined with active branch)
        const semesterSubjects = activeSemester === 'ALL'
            ? branchSubjects
            : branchSubjects.filter(subj => normalizeSemesterLabel(subj.semester) === activeSemester);

        // Filter by search query
        let visibleSubjects = semesterSubjects;
        if (searchLower.length > 0) {
            visibleSubjects = semesterSubjects.filter(subj => matchesSubjectSearch(subj, searchLower));
        }

        // Search counter UI
        if (searchCounter) {
            if (searchLower.length > 0) {
                const displayQuery = searchInput ? searchInput.value.trim() : searchLower;
                searchCounter.style.display = 'inline-block';
                searchCounter.innerHTML = `<i class="fa-solid fa-filter"></i> Found <strong>${visibleSubjects.length}</strong> matching subject${visibleSubjects.length === 1 ? '' : 's'} for "<em>${escapeHTML(displayQuery)}</em>"`;
            } else {
                searchCounter.style.display = 'none';
            }
        }

        if (searchClearBtn) {
            searchClearBtn.style.display = searchLower.length > 0 ? 'flex' : 'none';
        }

        // Handle empty branch view
        if (branchSubjects.length === 0) {
            subjectsContainer.style.display = 'none';
            if (branchUnavailableMessage) {
                branchUnavailableMessage.style.display = 'block';
                if (adminAddBranchSubjectBox) {
                    adminAddBranchSubjectBox.style.display = isAdmin ? 'block' : 'none';
                    if (emptyBranchName) emptyBranchName.textContent = `${activeBranch} Branch`;
                }
            }
            if (noResultsMessage) noResultsMessage.style.display = 'none';
            return;
        } else {
            if (branchUnavailableMessage) branchUnavailableMessage.style.display = 'none';
        }

        if (visibleSubjects.length === 0) {
            subjectsContainer.style.display = 'none';
            if (noResultsMessage) noResultsMessage.style.display = 'block';
            return;
        } else {
            subjectsContainer.style.display = 'grid';
            if (noResultsMessage) noResultsMessage.style.display = 'none';
        }

        // Render HTML for matching subjects using SubjectCard class
        const shouldStaggerOnce = !hasPlayedInitialCardEntrance && visibleSubjects.length > 0;
        subjectsContainer.classList.toggle('is-entering', shouldStaggerOnce);
        if (shouldStaggerOnce) {
            hasPlayedInitialCardEntrance = true;
        }
        subjectsContainer.innerHTML = visibleSubjects.map((subj, idx) => new SubjectCard(subj).render(isAdmin, idx)).join('');

        // Attach Edit, Delete & Reorder Listeners for Subject Cards
        if (isAdmin) {
            const handleSubjectReorder = (sId, dir) => {
                const allIds = uniqueSubjects.map(s => s.id);
                const idx = allIds.indexOf(sId);
                if (idx < 0) return;
                const swapIdx = idx + dir;
                if (swapIdx < 0 || swapIdx >= allIds.length) return;
                const nextIds = [...allIds];
                const [item] = nextIds.splice(idx, 1);
                nextIds.splice(swapIdx, 0, item);
                const ok = SubjectCard.reorderSubjects(nextIds);
                if (ok) {
                    renderSubjectsGrid(searchInput ? searchInput.value : '');
                    showToast('Order updated in Draft — click Publish Draft to go live.');
                }
            };

            document.querySelectorAll('.move-subject-up-btn').forEach(btn => {
                btn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    handleSubjectReorder(btn.dataset.id, -1);
                });
            });

            document.querySelectorAll('.move-subject-down-btn').forEach(btn => {
                btn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    handleSubjectReorder(btn.dataset.id, 1);
                });
            });

            document.querySelectorAll('.edit-subject-btn').forEach(btn => {
                btn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    openSubjectModal(btn.dataset.id);
                });
            });

            document.querySelectorAll('.delete-subject-btn').forEach(btn => {
                btn.addEventListener('click', async (e) => {
                    e.stopPropagation();
                    const sId = btn.dataset.id;
                    const subj = typeof window.findCatalogSubject === 'function' ? window.findCatalogSubject(sId) : subjectsData[sId];
                    const title = subj ? subj.title : sId;
                    const branches = subj ? (subj.branches || ['ALL']) : ['ALL'];
                    const activeBranch = getActiveBranch();

                    const isMultiBranch = branches.includes('ALL') || branches.length > 1;

                    if (isMultiBranch) {
                        openSubjectDeleteOptionsModal(sId, title, activeBranch, branches);
                    } else {
                        if (await customConfirm(`Are you sure you want to delete "${title}"?`)) {
                            await deleteSubjectGlobally(sId, title);
                        }
                    }
                });
            });
        }
    }

    // Branch-Specific vs Global Subject Deletion Handlers
    let activeDeleteSubjectId = null;

    function openSubjectDeleteOptionsModal(sId, title, activeBranch, branches) {
        if (!subjectDeleteOptionsModal) return;

        activeDeleteSubjectId = sId;
        if (subjectDeleteModalSubtext) {
            subjectDeleteModalSubtext.innerHTML = `Subject <strong>"${escapeHTML(title)}"</strong> is currently assigned to <em>${branches.map(b => escapeHTML(b)).join(', ')}</em>.<br>Do you want to remove it from <strong>${escapeHTML(activeBranch)}</strong> branch only, or delete it globally across all branches?`;
        }
        if (deleteActiveBranchName) {
            deleteActiveBranchName.textContent = `${activeBranch} Branch`;
        }

        subjectDeleteOptionsModal.style.display = 'flex';
    }

    function closeSubjectDeleteOptionsModal() {
        if (subjectDeleteOptionsModal) subjectDeleteOptionsModal.style.display = 'none';
        activeDeleteSubjectId = null;
    }

    if (cancelDeleteOptionsBtn) cancelDeleteOptionsBtn.addEventListener('click', closeSubjectDeleteOptionsModal);

    if (deleteCurrentBranchOnlyBtn) {
        deleteCurrentBranchOnlyBtn.addEventListener('click', () => {
            if (!requireAdmin('delete subject')) return;
            if (!activeDeleteSubjectId) return;
            const sId = activeDeleteSubjectId;
            const activeBranch = getActiveBranch();
            const subj = typeof window.findCatalogSubject === 'function' ? window.findCatalogSubject(sId) : subjectsData[sId];

            if (subj && window.catalogDraft) {
                const res = window.catalogDraft.deleteSubject({ id: subj.id || sId, branchCode: activeBranch });
                if (res.ok) {
                    showToast(`Removed "${subj.title}" from ${activeBranch} Branch (Draft).`);
                } else {
                    showToast(res.message || 'Failed to update subject branches.', true);
                }
            }

            closeSubjectDeleteOptionsModal();
            renderSemestersFilter();
            renderSubjectsGrid(searchInput ? searchInput.value : '');
        });
    }

    if (deleteGlobalSubjectBtn) {
        deleteGlobalSubjectBtn.addEventListener('click', () => {
            if (!requireAdmin('delete subject')) return;
            if (!activeDeleteSubjectId) return;
            const sId = activeDeleteSubjectId;
            const subj = subjectsData[sId];
            const title = subj ? subj.title : sId;

            closeSubjectDeleteOptionsModal();
            deleteSubjectGlobally(sId, title);
        });
    }

    function deleteSubjectGlobally(sId, title) {
        if (SubjectCard.deleteGlobally(sId, title)) {
            showToast(`Subject "${title}" removed in Draft — click Publish Draft to go live.`);
            renderSemestersFilter();
            renderSubjectsGrid(searchInput ? searchInput.value : '');
        }
    }

    // Helper: Dynamic Custom Link Rows
    function renderCustomLinkRow(title = '', url = '') {
        if (!customLinksContainer) return;
        const row = document.createElement('div');
        row.className = 'custom-link-row';
        row.innerHTML = `
            <input type="text" class="custom-link-title" placeholder="Link Title (e.g. Reference Book)" value="${escapeHTML(title)}">
            <input type="text" class="custom-link-url" placeholder="URL (e.g. https://...)" value="${escapeHTML(url)}">
            <button type="button" class="remove-link-btn" title="Remove Link"><i class="fa-solid fa-trash"></i></button>
        `;

        row.querySelector('.remove-link-btn').addEventListener('click', () => {
            row.remove();
        });

        customLinksContainer.appendChild(row);
    }

    if (addCustomLinkBtn) {
        addCustomLinkBtn.addEventListener('click', () => {
            renderCustomLinkRow('', '');
        });
    }

    // Dynamic Semester Dropdown & Branch Checkboxes inside Subject Modal
    function populateSubjectModalSemesters(selectedSem = '') {
        if (!subjectSemSelect) return;
        const semesters = typeof window.getAvailableSemesters === 'function' ? window.getAvailableSemesters() : [];
        const options = semesters.length > 0
            ? semesters
            : [{ id: 'sem-1', name: 'Semester 1' }, { id: 'sem-2', name: 'Semester 2' }];
        subjectSemSelect.innerHTML = options.map(s => `<option value="${escapeHTML(s.name)}">${escapeHTML(s.name)}</option>`).join('');
        if (selectedSem && options.some(s => s.name === selectedSem)) {
            subjectSemSelect.value = selectedSem;
        } else if (selectedSem) {
            const extra = document.createElement('option');
            extra.value = selectedSem;
            extra.textContent = selectedSem;
            subjectSemSelect.appendChild(extra);
            subjectSemSelect.value = selectedSem;
        }
    }

    function populateSubjectModalBranches(selectedBranches = ['ALL']) {
        if (!branchCheckboxesContainer) return;

        const availableBranches = typeof window.getAvailableBranches === 'function' ? window.getAvailableBranches() : [];

        let checkboxesHTML = `
            <label style="display: flex; align-items: center; gap: 4px; font-weight: 600; color: #0ea5e9; cursor: pointer;">
                <input type="checkbox" class="branch-checkbox" value="ALL" ${selectedBranches.includes('ALL') ? 'checked' : ''}> ALL Branches
            </label>
        `;

        availableBranches.forEach(b => {
            checkboxesHTML += `
                <label style="display: flex; align-items: center; gap: 4px; cursor: pointer;">
                    <input type="checkbox" class="branch-checkbox" value="${escapeHTML(b.code)}" ${selectedBranches.includes(b.code) ? 'checked' : ''}> ${escapeHTML(b.name)}
                </label>
            `;
        });

        branchCheckboxesContainer.innerHTML = checkboxesHTML;
    }

    // Subject Modal Handlers
    function openSubjectModal(editId = null, targetBranch = null) {
        if (!subjectModalBackdrop) return;

        if (customLinksContainer) customLinksContainer.innerHTML = '';

        const existingSubj = editId
            ? (typeof window.findCatalogSubject === 'function' ? window.findCatalogSubject(editId) : subjectsData[editId])
            : null;
        subjectModalEditId.value = existingSubj ? (existingSubj.id || editId) : (editId || '');

        if (existingSubj) {
            subjectModalTitle.textContent = 'Edit Subject';
            subjectTitleInput.value = existingSubj.title || '';
            subjectCodeInput.value = existingSubj.code || existingSubj.id || '';
            subjectCodeInput.disabled = false;
            populateSubjectModalSemesters(existingSubj.semester || '');
            if (subjectAliasesInput) {
                subjectAliasesInput.value = Array.isArray(existingSubj.aliases) ? existingSubj.aliases.join(', ') : '';
            }
            if (subjectComingSoonCheckbox) {
                subjectComingSoonCheckbox.checked = Boolean(existingSubj.comingSoon);
            }

            const selectedBranches = existingSubj.branches || ['ALL'];
            populateSubjectModalBranches(selectedBranches);

            const res = existingSubj.resources || { notes: true, qb: true, assignments: true };
            const isResCheck = (val) => val !== false && val !== 'false' && val !== 0 && val !== '0' && val !== undefined;
            if (resNotesCheckbox) resNotesCheckbox.checked = isResCheck(res.notes);
            if (resQbCheckbox) resQbCheckbox.checked = isResCheck(res.qb);
            if (resAssCheckbox) resAssCheckbox.checked = isResCheck(res.assignments);

            if (existingSubj.customLinks && Array.isArray(existingSubj.customLinks)) {
                existingSubj.customLinks.forEach(link => {
                    renderCustomLinkRow(link.title, link.url);
                });
            }
        } else {
            subjectModalTitle.textContent = 'Add New Subject';
            subjectForm.reset();
            subjectCodeInput.disabled = false;
            populateSubjectModalSemesters('Semester 2');
            if (subjectAliasesInput) subjectAliasesInput.value = '';
            if (subjectComingSoonCheckbox) subjectComingSoonCheckbox.checked = false;

            const activeBranch = targetBranch || getActiveBranch();
            const defaultSelected = activeBranch === 'ALL' ? ['ALL'] : [activeBranch];
            populateSubjectModalBranches(defaultSelected);

            if (resNotesCheckbox) resNotesCheckbox.checked = true;
            if (resQbCheckbox) resQbCheckbox.checked = true;
            if (resAssCheckbox) resAssCheckbox.checked = true;
        }

        subjectModalBackdrop.style.display = 'flex';
    }

    function closeSubjectModal() {
        if (subjectModalBackdrop) subjectModalBackdrop.style.display = 'none';
        if (window.supabaseRealtime && typeof window.supabaseRealtime.flushDeferredSync === 'function') {
            window.supabaseRealtime.flushDeferredSync().catch(() => {});
        }
    }

    if (addSubjectBtn) {
        addSubjectBtn.addEventListener('click', () => openSubjectModal(null));
    }
    if (emptyBranchAddSubjectBtn) {
        emptyBranchAddSubjectBtn.addEventListener('click', () => openSubjectModal(null, getActiveBranch()));
    }

    if (closeSubjectModalBtn) closeSubjectModalBtn.addEventListener('click', closeSubjectModal);
    if (cancelSubjectModalBtn) cancelSubjectModalBtn.addEventListener('click', closeSubjectModal);

    if (subjectForm) {
        subjectForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            if (!requireAdmin('save subject')) return;

            const submitBtn = subjectForm.querySelector('button[type="submit"]');
            if (submitBtn) submitBtn.disabled = true;

            try {
                const editId = subjectModalEditId.value.trim();
                const title = subjectTitleInput.value.trim();
                const rawCode = subjectCodeInput.value.trim();
                const slugId = editId || rawCode.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '') || title.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '');
                const semester = subjectSemSelect.value;
                const aliases = subjectAliasesInput
                    ? subjectAliasesInput.value.split(',').map(a => a.trim().toLowerCase()).filter(Boolean)
                    : [];
                const comingSoon = subjectComingSoonCheckbox ? subjectComingSoonCheckbox.checked : false;

                const selectedBranches = [];
                document.querySelectorAll('.branch-checkbox').forEach(cb => {
                    if (cb.checked) selectedBranches.push(cb.value);
                });

                if (selectedBranches.length === 0) {
                    showToast('Please select at least one branch or "ALL Branches".', true);
                    return;
                }

                if (!title) {
                    showToast('Please enter a subject name.', true);
                    return;
                }

                if (!rawCode && !editId) {
                    showToast('Please enter a valid subject code.', true);
                    return;
                }

                const resourcesObj = {
                    notes: resNotesCheckbox ? resNotesCheckbox.checked : true,
                    qb: resQbCheckbox ? resQbCheckbox.checked : true,
                    assignments: resAssCheckbox ? resAssCheckbox.checked : true
                };

                const customLinksArr = [];
                if (customLinksContainer) {
                    const rows = customLinksContainer.querySelectorAll('.custom-link-row');
                    rows.forEach(row => {
                        const lTitle = row.querySelector('.custom-link-title').value.trim();
                        const lUrl = row.querySelector('.custom-link-url').value.trim();
                        if (lTitle && lUrl) {
                            customLinksArr.push({ title: lTitle, url: lUrl, icon: 'fa-solid fa-link' });
                        }
                    });
                }

                const existingSubj = editId
                    ? (typeof window.findCatalogSubject === 'function' ? window.findCatalogSubject(editId) : subjectsData[editId])
                    : null;

                const card = new SubjectCard({
                    id: editId || slugId,
                    slug: existingSubj ? existingSubj.slug : slugId,
                    code: rawCode.toUpperCase(),
                    title,
                    aliases,
                    semester,
                    branches: selectedBranches,
                    comingSoon,
                    order: existingSubj ? existingSubj.order : undefined,
                    resources: resourcesObj,
                    customLinks: customLinksArr,
                    chapters: existingSubj ? existingSubj.chapters : undefined,
                    questionBanks: existingSubj ? existingSubj.questionBanks : undefined,
                    assignments: existingSubj ? existingSubj.assignments : undefined
                });

                card.save(editId || null);

                closeSubjectModal();
                renderBranchesSidebar();
                renderSemestersFilter();
                renderSubjectsGrid(searchInput ? searchInput.value : '');
                showToast(`Subject "${title}" saved as Draft — click Publish Draft to go live.`);
            } catch (err) {
                showToast(err.message || 'Failed to save subject.', true);
            } finally {
                if (submitBtn) submitBtn.disabled = false;
            }
        });
    }

    // Semester Management Modal (Admin CRUD + Reorder)
    function renderSemestersModalList() {
        if (!semestersListContainer) return;
        const semesters = typeof window.getAvailableSemesters === 'function' ? window.getAvailableSemesters() : [];
        if (semesters.length === 0) {
            semestersListContainer.innerHTML = '<p style="color:#64748b; text-align:center;">No semesters defined yet.</p>';
            return;
        }
        semestersListContainer.innerHTML = semesters.map((sem, idx) => `
            <div class="semester-manage-row" data-id="${escapeHTML(sem.id)}">
                <input type="text" class="modal-input-control semester-name-input" value="${escapeHTML(sem.name)}" aria-label="Semester name" style="flex:1; padding: 6px 10px;">
                <button type="button" class="reorder-btn sem-move-up-btn" data-index="${idx}" ${idx === 0 ? 'disabled' : ''} title="Move up"><i class="fa-solid fa-arrow-up"></i></button>
                <button type="button" class="reorder-btn sem-move-down-btn" data-index="${idx}" ${idx === semesters.length - 1 ? 'disabled' : ''} title="Move down"><i class="fa-solid fa-arrow-down"></i></button>
                <button type="button" class="btn-modal-outline-info sem-save-btn" data-id="${escapeHTML(sem.id)}" style="padding: 6px 10px;" title="Save"><i class="fa-solid fa-check"></i></button>
                <button type="button" class="btn-modal-danger sem-delete-btn" data-id="${escapeHTML(sem.id)}" data-name="${escapeHTML(sem.name)}" style="padding: 6px 10px;" title="Delete"><i class="fa-solid fa-trash"></i></button>
            </div>
        `).join('');

        const reorderSemesters = (idx, dir) => {
            const ids = semesters.map(s => s.id);
            const swap = idx + dir;
            if (swap < 0 || swap >= ids.length) return;
            const [item] = ids.splice(idx, 1);
            ids.splice(swap, 0, item);
            const res = window.catalogDraft.reorderSemesters(ids);
            if (res.ok) {
                renderSemestersModalList();
                renderSemestersFilter();
                renderSubjectsGrid(searchInput ? searchInput.value : '');
                showToast('Semester order updated in Draft.');
            }
        };

        semestersListContainer.querySelectorAll('.sem-move-up-btn').forEach(btn => {
            btn.addEventListener('click', () => reorderSemesters(Number(btn.dataset.index), -1));
        });
        semestersListContainer.querySelectorAll('.sem-move-down-btn').forEach(btn => {
            btn.addEventListener('click', () => reorderSemesters(Number(btn.dataset.index), 1));
        });
        semestersListContainer.querySelectorAll('.sem-save-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                const row = btn.closest('.semester-manage-row');
                const nameVal = row ? row.querySelector('.semester-name-input').value.trim() : '';
                if (!nameVal) return;
                const res = window.catalogDraft.saveSemester({ id: btn.dataset.id, name: nameVal });
                if (res.ok) {
                    showToast(`Updated "${nameVal}" in Draft.`);
                    renderSemestersModalList();
                    renderSemestersFilter();
                    renderSubjectsGrid(searchInput ? searchInput.value : '');
                }
            });
        });
        semestersListContainer.querySelectorAll('.sem-delete-btn').forEach(btn => {
            btn.addEventListener('click', async () => {
                const semName = btn.dataset.name || btn.dataset.id;
                if (!(await customConfirm(`Delete semester "${semName}"?`))) return;
                const res = window.catalogDraft.deleteSemester(btn.dataset.id);
                if (res.ok) {
                    showToast(`Deleted semester "${semName}" in Draft.`);
                    renderSemestersModalList();
                    renderSemestersFilter();
                    renderSubjectsGrid(searchInput ? searchInput.value : '');
                }
            });
        });
    }

    // Admin Settings Modal (Comments Spam Protection — separate from assignments page)
    const adminSettingsModalBackdrop = document.getElementById('adminSettingsModalBackdrop');
    const closeAdminSettingsModalBtn = document.getElementById('closeAdminSettingsModalBtn');
    const cancelAdminSettingsBtn = document.getElementById('cancelAdminSettingsBtn');
    const adminSettingsForm = document.getElementById('adminSettingsForm');
    const settingCommentsEnabled = document.getElementById('settingCommentsEnabled');
    const settingHideExistingWhenOff = document.getElementById('settingHideExistingWhenOff');
    const settingSlowModeSelect = document.getElementById('settingSlowModeSelect');
    const settingSlowModeCustom = document.getElementById('settingSlowModeCustom');
    const settingMaxCommentsPerDay = document.getElementById('settingMaxCommentsPerDay');
    const settingHoldForReview = document.getElementById('settingHoldForReview');
    const saveAdminSettingsBtn = document.getElementById('saveAdminSettingsBtn');

    function populateAdminSettingsForm(commentsCfg = {}) {
        const cfg = commentsCfg || {};
        if (settingCommentsEnabled) settingCommentsEnabled.checked = cfg.enabled !== false;
        if (settingHideExistingWhenOff) settingHideExistingWhenOff.checked = Boolean(cfg.hideExistingWhenOff);
        const slowVal = Math.max(0, Number(cfg.slowModeSeconds) || 0);
        if (settingSlowModeSelect) {
            const presetOptions = ['0', '10', '30', '60', '300'];
            if (presetOptions.includes(String(slowVal))) {
                settingSlowModeSelect.value = String(slowVal);
                if (settingSlowModeCustom) settingSlowModeCustom.style.display = 'none';
            } else {
                settingSlowModeSelect.value = 'custom';
                if (settingSlowModeCustom) {
                    settingSlowModeCustom.style.display = 'block';
                    settingSlowModeCustom.value = String(slowVal);
                }
            }
        }
        if (settingMaxCommentsPerDay) {
            const m = Number(cfg.maxPerUserPerAssignmentPerDay);
            settingMaxCommentsPerDay.value = Number.isFinite(m) && m >= 0 ? String(Math.floor(m)) : '5';
        }
        if (settingHoldForReview) settingHoldForReview.checked = Boolean(cfg.holdForReview);
    }

    function closeAdminSettingsModal() {
        if (adminSettingsModalBackdrop) adminSettingsModalBackdrop.style.display = 'none';
        if (window.supabaseRealtime && typeof window.supabaseRealtime.flushDeferredSync === 'function') {
            window.supabaseRealtime.flushDeferredSync().catch(() => {});
        }
    }

    if (settingSlowModeSelect && settingSlowModeCustom) {
        settingSlowModeSelect.addEventListener('change', () => {
            settingSlowModeCustom.style.display = settingSlowModeSelect.value === 'custom' ? 'block' : 'none';
        });
    }

    if (openAdminSettingsBtn && adminSettingsModalBackdrop) {
        openAdminSettingsBtn.addEventListener('click', async () => {
            if (!requireAdmin('manage settings')) return;
            const localCfg = typeof window.getCatalogSettings === 'function' ? window.getCatalogSettings().comments : {};
            populateAdminSettingsForm(localCfg);
            adminSettingsModalBackdrop.style.display = 'flex';
            try {
                const url = typeof window.getApiUrl === 'function'
                    ? window.getApiUrl(`/api/catalog/settings?t=${Date.now()}`)
                    : `/api/catalog/settings?t=${Date.now()}`;
                const res = await fetch(url, { method: 'GET', cache: 'no-store' });
                if (res && res.ok) {
                    const json = await res.json().catch(() => null);
                    if (json && json.settings && json.settings.comments) {
                        populateAdminSettingsForm(json.settings.comments);
                    }
                }
            } catch {}
        });
    }

    if (closeAdminSettingsModalBtn) closeAdminSettingsModalBtn.addEventListener('click', closeAdminSettingsModal);
    if (cancelAdminSettingsBtn) cancelAdminSettingsBtn.addEventListener('click', closeAdminSettingsModal);
    if (adminSettingsModalBackdrop) {
        adminSettingsModalBackdrop.addEventListener('click', (e) => {
            if (e.target === adminSettingsModalBackdrop) closeAdminSettingsModal();
        });
    }

    if (adminSettingsForm) {
        adminSettingsForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            if (!requireAdmin('save settings')) return;
            const slowRaw = (settingSlowModeSelect && settingSlowModeSelect.value === 'custom')
                ? Number(settingSlowModeCustom ? settingSlowModeCustom.value : 0)
                : Number(settingSlowModeSelect ? settingSlowModeSelect.value : 0);
            const slowModeSeconds = Number.isFinite(slowRaw) && slowRaw >= 0 ? Math.min(86400, Math.floor(slowRaw)) : 0;
            const maxRaw = Number(settingMaxCommentsPerDay ? settingMaxCommentsPerDay.value : 5);
            const maxPerUserPerAssignmentPerDay = Number.isFinite(maxRaw) && maxRaw >= 0 ? Math.min(500, Math.floor(maxRaw)) : 5;

            const payload = {
                comments: {
                    enabled: Boolean(settingCommentsEnabled ? settingCommentsEnabled.checked : true),
                    hideExistingWhenOff: Boolean(settingHideExistingWhenOff ? settingHideExistingWhenOff.checked : false),
                    slowModeSeconds,
                    maxPerUserPerAssignmentPerDay,
                    holdForReview: Boolean(settingHoldForReview ? settingHoldForReview.checked : false)
                }
            };

            const origText = saveAdminSettingsBtn ? saveAdminSettingsBtn.innerHTML : '';
            if (saveAdminSettingsBtn) {
                saveAdminSettingsBtn.disabled = true;
                saveAdminSettingsBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Saving...';
            }

            try {
                const token = window.authService ? window.authService.getToken() : localStorage.getItem('enh_auth_token');
                const url = typeof window.getApiUrl === 'function' ? window.getApiUrl('/api/catalog/settings') : '/api/catalog/settings';
                const res = await fetch(url, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'Authorization': 'Bearer ' + (token || '')
                    },
                    body: JSON.stringify(payload)
                });
                const json = await res.json().catch(() => null);
                if (!res.ok || !json || !json.success) {
                    throw new Error((json && json.message) || `Save failed (HTTP ${res.status})`);
                }
                if (json.catalog && typeof window.setCatalogState === 'function') {
                    window.setCatalogState(json.catalog);
                }
                if (window.supabaseRealtime && typeof window.supabaseRealtime.setVersionMeta === 'function' && json.catalog_version) {
                    window.supabaseRealtime.setVersionMeta(json.catalog_version, json.updated_at);
                }
                showToast('Admin settings saved & synced live!');
                closeAdminSettingsModal();
            } catch (err) {
                showToast(err.message || 'Failed to save admin settings.', true);
            } finally {
                if (saveAdminSettingsBtn) {
                    saveAdminSettingsBtn.disabled = false;
                    saveAdminSettingsBtn.innerHTML = origText;
                }
            }
        });
    }

    if (manageSemestersBtn && semesterModalBackdrop) {
        manageSemestersBtn.addEventListener('click', () => {
            if (!requireAdmin('manage semesters')) return;
            renderSemestersModalList();
            semesterModalBackdrop.style.display = 'flex';
        });
    }
    if (closeSemesterModalBtn && semesterModalBackdrop) {
        closeSemesterModalBtn.addEventListener('click', () => {
            semesterModalBackdrop.style.display = 'none';
            if (window.supabaseRealtime && typeof window.supabaseRealtime.flushDeferredSync === 'function') {
                window.supabaseRealtime.flushDeferredSync().catch(() => {});
            }
        });
    }
    if (semesterAddForm) {
        semesterAddForm.addEventListener('submit', (e) => {
            e.preventDefault();
            if (!requireAdmin('add semester')) return;
            const nameVal = newSemesterNameInput ? newSemesterNameInput.value.trim() : '';
            if (!nameVal) return;
            const res = window.catalogDraft.saveSemester({ name: nameVal });
            if (res.ok) {
                if (newSemesterNameInput) newSemesterNameInput.value = '';
                showToast(`Semester "${nameVal}" added in Draft.`);
                renderSemestersModalList();
                renderSemestersFilter();
                renderSubjectsGrid(searchInput ? searchInput.value : '');
            } else {
                showToast(res.message || 'Failed to add semester.', true);
            }
        });
    }


    // Search Input Listeners & Responsive Placeholder
    function updateSearchPlaceholder() {
        if (!searchInput) return;
        const isNarrow = window.innerWidth <= 640;
        searchInput.placeholder = isNarrow
            ? 'Search subjects, units, codes...'
            : 'Search by subject, topic, or code (e.g. DSA, OOP)...';
    }

    if (searchInput) {
        updateSearchPlaceholder();
        window.addEventListener('resize', updateSearchPlaceholder);
        searchInput.addEventListener('input', (e) => renderSubjectsGrid(e.target.value));

        document.addEventListener('keydown', (e) => {
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
                e.preventDefault();
                searchInput.focus();
                searchInput.select();
            } else if (e.key === 'Escape') {
                if (subjectModalBackdrop && subjectModalBackdrop.style.display === 'flex') {
                    closeSubjectModal();
                } else if (branchModalBackdrop && branchModalBackdrop.style.display === 'flex') {
                    branchService.closeModal();
                } else if (semesterModalBackdrop && semesterModalBackdrop.style.display === 'flex') {
                    semesterModalBackdrop.style.display = 'none';
                } else if (subjectDeleteOptionsModal && subjectDeleteOptionsModal.style.display === 'flex') {
                    closeSubjectDeleteOptionsModal();
                } else if (document.activeElement === searchInput) {
                    searchInput.value = '';
                    renderSubjectsGrid('');
                    searchInput.blur();
                }
            }
        });
    }

    if (searchClearBtn) {
        searchClearBtn.addEventListener('click', () => {
            if (searchInput) {
                searchInput.value = '';
                renderSubjectsGrid('');
                searchInput.focus();
            }
        });
    }

    function escapeHTML(str) {
        return (str || '').replace(/[&<>'"]/g, 
            tag => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[tag] || tag)
        );
    }

    // Theme Management
    const themeToggleBtn = document.getElementById('themeToggleBtn');
    const currentTheme = localStorage.getItem('theme') || 'light';

    function applyTheme(theme) {
        if (theme === 'dark') {
            document.body.setAttribute('data-theme', 'dark');
            document.documentElement.setAttribute('data-theme', 'dark');
            if (themeToggleBtn) {
                themeToggleBtn.innerHTML = '<i class="fa-solid fa-sun" style="color:#facc15"></i> <span class="theme-btn-text">Light Mode</span>';
            }
        } else {
            document.body.removeAttribute('data-theme');
            document.documentElement.removeAttribute('data-theme');
            if (themeToggleBtn) {
                themeToggleBtn.innerHTML = '<i class="fa-solid fa-moon" style="color:#38bdf8"></i> <span class="theme-btn-text">Dark Mode</span>';
            }
        }
    }

    applyTheme(currentTheme);

    document.body.addEventListener('click', (e) => {
        if (e.target.closest('#themeToggleBtn')) {
            const activeTheme = document.body.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
            localStorage.setItem('theme', activeTheme);
            applyTheme(activeTheme);
        }
    });

    let toastTimer = null;
    function showToast(message, isError = false) {
        const toast = document.getElementById('toast');
        const toastMessage = document.getElementById('toastMessage');
        if (!toast || !toastMessage || !message) return;

        const icon = toast.querySelector('i');
        if (icon) {
            icon.className = isError ? 'fa-solid fa-triangle-exclamation' : 'fa-solid fa-circle-check';
        }
        toast.classList.toggle('toast-error', Boolean(isError));
        toastMessage.textContent = message;
        toast.classList.add('show');
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => {
            toast.classList.remove('show');
        }, isError ? 4500 : 3000);
    }

    window.addEventListener('pageshow', () => {
        const t = document.getElementById('toast');
        if (t) t.classList.remove('show');
    });
    window.addEventListener('pagehide', () => {
        const t = document.getElementById('toast');
        if (t) t.classList.remove('show');
    });

    // Sidebar Toggle for Desktop (.collapsed) & Mobile Drawer (.active)
    const homeSidebarToggle = document.getElementById('homeSidebarToggle');
    const homeSidebar = document.getElementById('homeSidebar');
    const mobileHomeSidebarClose = document.getElementById('mobileHomeSidebarClose');

    function syncHomeSidebarAria() {
        if (!homeSidebarToggle || !homeSidebar) return;
        const isDesktop = window.innerWidth > 900;
        const expanded = isDesktop
            ? !homeSidebar.classList.contains('collapsed')
            : homeSidebar.classList.contains('active');
        homeSidebarToggle.setAttribute('aria-expanded', expanded ? 'true' : 'false');
    }

    if (homeSidebarToggle && homeSidebar) {
        syncHomeSidebarAria();

        homeSidebarToggle.addEventListener('click', (e) => {
            e.stopPropagation();
            if (window.innerWidth > 900) {
                homeSidebar.classList.remove('active');
                homeSidebar.classList.toggle('collapsed');
            } else {
                const isOpen = homeSidebar.classList.toggle('active');
                homeSidebar.classList.toggle('collapsed', !isOpen);
            }
            syncHomeSidebarAria();
        });

        if (mobileHomeSidebarClose) {
            mobileHomeSidebarClose.addEventListener('click', (e) => {
                e.stopPropagation();
                homeSidebar.classList.remove('active');
                if (window.innerWidth <= 900) {
                    homeSidebar.classList.add('collapsed');
                }
                syncHomeSidebarAria();
            });
        }

        document.addEventListener('click', (e) => {
            if (window.innerWidth <= 900 && homeSidebar.classList.contains('active')) {
                if (!homeSidebar.contains(e.target) && !homeSidebarToggle.contains(e.target)) {
                    homeSidebar.classList.remove('active');
                    homeSidebar.classList.add('collapsed');
                    syncHomeSidebarAria();
                }
            }
        });

        window.addEventListener('resize', () => {
            if (window.innerWidth > 900) {
                homeSidebar.classList.remove('active');
            }
            syncHomeSidebarAria();
        });
    }


    // Subscribe to Realtime Supabase updates & State Refresh events
    if (window.supabaseRealtime) {
        window.supabaseRealtime.subscribe(() => {
            if (typeof window.loadCustomSubjectsIntoData === 'function') {
                window.loadCustomSubjectsIntoData();
            }
            renderBranchesSidebar();
            renderSemestersFilter();
            renderSubjectsGrid(searchInput ? searchInput.value : '');
        });
    }

    window.addEventListener('academicStateRefreshed', () => {
        if (typeof window.loadCustomSubjectsIntoData === 'function') {
            window.loadCustomSubjectsIntoData();
        }
        checkAdminState();
        renderBranchesSidebar();
        renderSemestersFilter();
        renderSubjectsGrid(searchInput ? searchInput.value : '');
    });

    window.addEventListener('auth_state_changed', () => {
        checkAdminState();
        renderBranchesSidebar();
        renderSemestersFilter();
        renderSubjectsGrid(searchInput ? searchInput.value : '');
    });

    // Initial Load & Cloud Sync (Skeleton on first load, instant last-synced render on repeat visits)
    async function init() {
        checkAdminState();

        const hasSyncedBefore = window.supabaseRealtime && typeof window.supabaseRealtime.hasSyncedCatalog === 'function'
            ? window.supabaseRealtime.hasSyncedCatalog()
            : false;

        const subjectsGridEl = document.getElementById('subjectsContainer') || document.getElementById('subjectsGrid');

        if (hasSyncedBefore) {
            // Returning visitor: show last-synced catalog immediately without wrong static flash
            renderBranchesSidebar();
            renderSemestersFilter();
            renderSubjectsGrid(searchInput ? searchInput.value : '');
        } else {
            // Fresh device / cleared storage: show clean skeleton until authoritative server catalog loads
            if (homeBranchList) {
                homeBranchList.innerHTML = Array(5).fill('<li class="sidebar-skeleton-item" aria-hidden="true"></li>').join('');
            }
            if (homeSemesterList) {
                homeSemesterList.innerHTML = Array(3).fill('<li class="sidebar-skeleton-item" aria-hidden="true"></li>').join('');
            }
            const loadingHTML = (window.LoadingContentManager && typeof window.LoadingContentManager.getLoadingSpinnerHTML === 'function')
                ? window.LoadingContentManager.getLoadingSpinnerHTML('Syncing latest catalog...')
                : '<div style="grid-column: 1 / -1; text-align: center; padding: 40px; color: #64748b;"><i class="fa-solid fa-spinner fa-spin fa-2x"></i><p style="margin-top: 10px;">Syncing latest catalog...</p></div>';
            if (subjectsGridEl) {
                subjectsGridEl.style.display = 'grid';
                subjectsGridEl.innerHTML = `<div style="grid-column: 1 / -1;">${loadingHTML}</div>`;
            }
        }

        if (window.supabaseRealtime && window.supabaseRealtime.pullLatest) {
            try {
                await window.supabaseRealtime.pullLatest(!hasSyncedBefore);
            } catch (e) {
                console.warn('Initial cloud pull error:', e);
            }
        }

        checkAdminState();
        renderBranchesSidebar();
        renderSemestersFilter();
        renderSubjectsGrid(searchInput ? searchInput.value : '');
    }
    init();

});
