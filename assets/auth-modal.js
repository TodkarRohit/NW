
document.addEventListener('DOMContentLoaded', () => {
    // Inject Modal HTML if it doesn't exist
    if (!document.getElementById('adminLoginModalBackdrop')) {
        const modalContainer = document.createElement('div');
        modalContainer.innerHTML = `<!-- Auth / Login & Register Modal -->
    <div class="admin-login-backdrop" id="adminLoginModalBackdrop" role="dialog" aria-modal="true" aria-labelledby="authModalTitle">
        <div class="admin-login-card custom-login-design">
            <button type="button" class="close-modal-btn custom-close-btn" id="closeAdminLoginModalBtn" aria-label="Close login modal"><i class="fa-solid fa-xmark"></i></button>
            <div class="custom-login-header">
                <div class="custom-user-icon">
                    <i class="fa-regular fa-user"></i>
                </div>
                <h2 id="authModalTitle">STUDENT LOGIN</h2>
            </div>
            
            <div style="padding: 0.75rem 1.35rem 0 1.35rem; flex-shrink: 0;">
                <div class="auth-mode-tabs" role="tablist">
                    <button type="button" class="auth-tab-btn active" id="tabModeLoginBtn" role="tab" aria-selected="true">
                        <i class="fa-solid fa-right-to-bracket"></i> Login
                    </button>
                    <button type="button" class="auth-tab-btn" id="tabModeRegisterBtn" role="tab" aria-selected="false">
                        <i class="fa-solid fa-user-plus"></i> Register
                    </button>
                </div>
            </div>

            <form id="adminLoginForm" class="login-modal-body custom-login-body" novalidate>
                <div class="auth-scroll-fields">
                <p class="login-hint" id="authModeHint">Enter your credentials to save your preferences and session. Browsing is always free without logging in.</p>
                
                <div class="form-group custom-form-group custom-labeled-group" id="nameFormGroup" style="display:none;">
                    <label class="custom-field-label" for="adminNameInput">Full Name</label>
                    <div class="custom-input-wrap">
                        <i class="fa-solid fa-id-card"></i>
                        <input type="text" id="adminNameInput" placeholder="Enter your full name" autocomplete="name">
                    </div>
                </div>

                <div class="form-group custom-form-group custom-labeled-group" id="emailFormGroup" style="display:none;">
                    <label class="custom-field-label" for="adminEmailInput">Email Address</label>
                    <div class="custom-input-wrap">
                        <i class="fa-regular fa-envelope"></i>
                        <input type="email" id="adminEmailInput" placeholder="Enter your email address" autocomplete="email">
                    </div>
                </div>

                <div class="form-group custom-form-group custom-labeled-group" id="usernameFormGroup">
                    <label class="custom-field-label" for="adminUsernameInput" id="usernameFieldLabel">Username or Email</label>
                    <div class="custom-input-wrap">
                        <i class="fa-solid fa-user-tag"></i>
                        <input type="text" id="adminUsernameInput" placeholder="Enter username or email" autocomplete="username">
                    </div>
                </div>
                <div class="auth-hint">
                    <span id="usernameRuleText"></span>
                </div>
                <div id="usernameSuggestionsContainer" class="username-suggestions"></div>

                <div class="form-group custom-form-group custom-labeled-group" id="branchFormGroup" style="display:none;">
                    <label class="custom-field-label" for="userBranchSelect">Engineering Branch</label>
                    <div class="custom-input-wrap">
                        <i class="fa-solid fa-code-branch"></i>
                        <select id="userBranchSelect" class="custom-select">
                            <option value="">Select Engineering Branch</option>
                        </select>
                    </div>
                </div>

                <div class="form-group custom-form-group custom-labeled-group">
                    <label class="custom-field-label" for="adminPasswordInput" id="passwordFieldLabel">Password</label>
                    <div class="custom-input-wrap">
                        <i class="fa-solid fa-lock"></i>
                        <input type="password" id="adminPasswordInput" placeholder="Enter password" required autocomplete="current-password">
                    </div>
                </div>

                <div class="form-group custom-form-group custom-labeled-group" id="confirmPasswordGroup" style="display:none;">
                    <label class="custom-field-label" for="adminConfirmPasswordInput">Confirm Password</label>
                    <div class="custom-input-wrap">
                        <i class="fa-solid fa-lock"></i>
                        <input type="password" id="adminConfirmPasswordInput" placeholder="Re-enter password" autocomplete="new-password">
                    </div>
                </div>

                <div class="custom-login-options" id="rememberMeRow">
                    <label class="custom-checkbox-label" for="rememberMeCheckbox">
                        <input type="checkbox" id="rememberMeCheckbox" checked>
                        <span class="custom-checkmark"></span>
                        Remember me on this device
                    </label>
                </div>
                </div>

                <div class="auth-modal-footer">
                    <div id="loginErrorMsg" class="login-error-msg custom-error" style="display:none;" role="alert">
                        <i class="fa-solid fa-circle-exclamation"></i> <span id="loginErrorText">Invalid username or password!</span>
                    </div>
                    
                    <div class="modal-actions" style="display: flex; gap: 10px; margin-top: 0;">
                        <button type="button" class="cancel-btn custom-submit-btn" id="cancelAdminLoginBtn" style="flex: 1;">Cancel</button>
                        <button type="submit" class="submit-login-btn custom-submit-btn auth-submit-btn" id="authSubmitBtn" style="flex: 1;">
                            <span id="authSubmitBtnText">Login</span>
                        </button>
                    </div>
                </div>
            </form>
        </div>
    </div>
`;
        document.body.appendChild(modalContainer.firstElementChild);
    }

    if (!document.getElementById('adminSettingsModalBackdrop')) {
        const settingsContainer = document.createElement('div');
        settingsContainer.innerHTML = `<!-- Admin Settings Modal (Comments Spam Protection & Moderation) -->
    <div class="admin-upload-backdrop" id="adminSettingsModalBackdrop" role="dialog" aria-modal="true" aria-labelledby="adminSettingsModalHeading" style="display: none;">
        <div class="admin-upload-card modal-card-md">
            <div class="upload-modal-header">
                <div class="modal-title-group">
                    <i class="fa-solid fa-gear"></i>
                    <h3 id="adminSettingsModalHeading" style="margin:0;">Admin Settings — Comments &amp; Moderation</h3>
                </div>
                <button type="button" class="close-modal-btn" id="closeAdminSettingsModalBtn" title="Close" aria-label="Close Admin Settings"><i class="fa-solid fa-xmark"></i></button>
            </div>
            <form id="adminSettingsForm" style="display:flex; flex-direction:column; gap:14px; padding:1rem 1.25rem 1.25rem;">
                <p style="margin:0; font-size:0.84rem; color:var(--text-muted);">
                    Server-enforced spam protection for assignment comments. Changes apply immediately across all devices without redeploying.
                </p>

                <label style="display:flex; align-items:center; justify-content:space-between; gap:12px; padding:10px 12px; border:1px solid var(--border-color); border-radius:10px; cursor:pointer;">
                    <span>
                        <strong style="display:block; font-size:0.9rem;">Comments Enabled Globally</strong>
                        <span style="font-size:0.78rem; color:var(--text-muted);">Turn OFF to disable posting new student comments site-wide.</span>
                    </span>
                    <input type="checkbox" id="settingCommentsEnabled" checked style="width:18px; height:18px; accent-color:var(--primary-color, #0071e3);">
                </label>

                <label style="display:flex; align-items:center; justify-content:space-between; gap:12px; padding:10px 12px; border:1px solid var(--border-color); border-radius:10px; cursor:pointer;">
                    <span>
                        <strong style="display:block; font-size:0.9rem;">Hide Existing Comments When OFF</strong>
                        <span style="font-size:0.78rem; color:var(--text-muted);">Unchecked keeps existing comments readable when Comments are OFF.</span>
                    </span>
                    <input type="checkbox" id="settingHideExistingWhenOff" style="width:18px; height:18px; accent-color:var(--primary-color, #0071e3);">
                </label>

                <div class="settings-grid-2col">
                    <div class="form-group" style="display:flex; flex-direction:column; gap:6px;">
                        <label for="settingSlowModeSelect" style="font-size:0.84rem; font-weight:600;">Slow Mode Cooldown</label>
                        <select id="settingSlowModeSelect" style="padding:8px 10px; border-radius:8px; border:1px solid var(--border-color); background:var(--card-bg, #ffffff); color:var(--text-dark, #0f172a);">
                            <option value="0">Off (0s)</option>
                            <option value="10">10 seconds</option>
                            <option value="30">30 seconds</option>
                            <option value="60">60 seconds (1 min)</option>
                            <option value="300">300 seconds (5 min)</option>
                            <option value="custom">Custom seconds...</option>
                        </select>
                        <input type="number" id="settingSlowModeCustom" min="0" max="86400" placeholder="Seconds" style="display:none; padding:8px 10px; border-radius:8px; border:1px solid var(--border-color); background:var(--card-bg, #ffffff); color:var(--text-dark, #0f172a);">
                    </div>

                    <div class="form-group" style="display:flex; flex-direction:column; gap:6px;">
                        <label for="settingMaxCommentsPerDay" style="font-size:0.84rem; font-weight:600;">Max Comments / Assignment / Day</label>
                        <input type="number" id="settingMaxCommentsPerDay" min="0" max="500" value="5" placeholder="0 = unlimited" style="padding:8px 10px; border-radius:8px; border:1px solid var(--border-color); background:var(--card-bg, #ffffff); color:var(--text-dark, #0f172a);">
                    </div>
                </div>

                <label style="display:flex; align-items:center; justify-content:space-between; gap:12px; padding:10px 12px; border:1px solid var(--border-color); border-radius:10px; cursor:pointer;">
                    <span>
                        <strong style="display:block; font-size:0.9rem;">Hold New Comments for Review</strong>
                        <span style="font-size:0.78rem; color:var(--text-muted);">When ON, new comments stay pending until an admin approves them.</span>
                    </span>
                    <input type="checkbox" id="settingHoldForReview" style="width:18px; height:18px; accent-color:var(--primary-color, #0071e3);">
                </label>

                <div class="modal-actions" style="display:flex; justify-content:flex-end; gap:10px; margin-top:4px;">
                    <button type="button" id="cancelAdminSettingsBtn" class="cancel-btn btn-modal-cancel">Cancel</button>
                    <button type="submit" id="saveAdminSettingsBtn" class="btn btn-primary-row" style="padding:9px 18px; border-radius:9999px; border:none; cursor:pointer; font-weight:600; background:var(--primary-color, #0071e3); color:#ffffff;">
                        <i class="fa-solid fa-floppy-disk"></i> Save Settings
                    </button>
                </div>
            </form>
        </div>
    </div>`;
        document.body.appendChild(settingsContainer.firstElementChild);
    }

    // Initialize modal logic
    setTimeout(() => {
    const loginModalBackdrop = document.getElementById('adminLoginModalBackdrop');
    const closeLoginModalBtn = document.getElementById('closeAdminLoginModalBtn');
    const cancelLoginBtn = document.getElementById('cancelAdminLoginBtn');
    const adminLoginForm = document.getElementById('adminLoginForm');
    const loginErrorMsg = document.getElementById('loginErrorMsg');
    const loginErrorText = document.getElementById('loginErrorText');
    const usernameInput = document.getElementById('adminUsernameInput');
    const passwordInput = document.getElementById('adminPasswordInput');
    const usernameCharBadge = document.getElementById('usernameCharBadge');
    const authSubmitBtn = document.getElementById('authSubmitBtn');
    const authSubmitBtnText = document.getElementById('authSubmitBtnText');
    const authModalTitle = document.getElementById('authModalTitle');
    const authModeHint = document.getElementById('authModeHint');
    const tabModeLoginBtn = document.getElementById('tabModeLoginBtn');
    const tabModeRegisterBtn = document.getElementById('tabModeRegisterBtn');
    const usernameFieldLabel = document.getElementById('usernameFieldLabel');
    const rememberMeRow = document.getElementById('rememberMeRow');
    const rememberMeCheckbox = document.getElementById('rememberMeCheckbox');

    let currentAuthMode = 'login'; // 'login' | 'register'
    let isSubmitting = false;

    function clearFormFeedback() {
        if (loginErrorMsg) loginErrorMsg.style.display = 'none';
        const suggestionContainer = document.getElementById('usernameSuggestionsContainer');
        if (suggestionContainer) suggestionContainer.innerHTML = '';
    }

    function setSubmittingState(submitting) {
        isSubmitting = submitting;
        if (authSubmitBtn) authSubmitBtn.disabled = submitting;
        if (cancelLoginBtn) cancelLoginBtn.disabled = submitting;
        if (closeLoginModalBtn) closeLoginModalBtn.disabled = submitting;
        if (tabModeLoginBtn) tabModeLoginBtn.disabled = submitting;
        if (tabModeRegisterBtn) tabModeRegisterBtn.disabled = submitting;

        if (authSubmitBtnText) {
            if (submitting) {
                const loadingLabel = currentAuthMode === 'register' ? 'Creating account...' : 'Logging in...';
                authSubmitBtnText.innerHTML = `<i class="fa-solid fa-spinner fa-spin" aria-hidden="true"></i> ${loadingLabel}`;
            } else {
                authSubmitBtnText.textContent = currentAuthMode === 'register' ? 'Create Account' : 'Login';
            }
        }
    }

    function setAuthMode(mode, options = {}) {
        if (isSubmitting) return;
        const shouldResetValues = options.resetValues !== false;
        currentAuthMode = mode;

        if (shouldResetValues && adminLoginForm) {
            const rememberChecked = rememberMeCheckbox ? rememberMeCheckbox.checked : true;
            adminLoginForm.reset();
            if (rememberMeCheckbox) rememberMeCheckbox.checked = rememberChecked;
        }
        clearFormFeedback();

        const branchFormGroup = document.getElementById('branchFormGroup');
        const emailFormGroup = document.getElementById('emailFormGroup');
        const nameFormGroup = document.getElementById('nameFormGroup');
        const confirmPasswordGroup = document.getElementById('confirmPasswordGroup');
        const confirmPasswordInput = document.getElementById('adminConfirmPasswordInput');

        if (mode === 'register') {
            if (authModalTitle) authModalTitle.textContent = 'CREATE ACCOUNT';
            if (tabModeRegisterBtn) {
                tabModeRegisterBtn.classList.add('active');
                tabModeRegisterBtn.setAttribute('aria-selected', 'true');
            }
            if (tabModeLoginBtn) {
                tabModeLoginBtn.classList.remove('active');
                tabModeLoginBtn.setAttribute('aria-selected', 'false');
            }
            if (authSubmitBtnText) authSubmitBtnText.textContent = 'Create Account';
            if (authModeHint) authModeHint.textContent = 'Create a new student account to save your branch and preferences.';
            if (nameFormGroup) nameFormGroup.style.display = 'flex';
            if (emailFormGroup) emailFormGroup.style.display = 'flex';
            if (branchFormGroup) branchFormGroup.style.display = 'flex';
            if (confirmPasswordGroup) confirmPasswordGroup.style.display = 'flex';
            if (rememberMeRow) rememberMeRow.style.display = 'none';
            if (usernameFieldLabel) usernameFieldLabel.textContent = 'Username';
            if (usernameInput) usernameInput.placeholder = 'Choose username (3–20 characters)';
            if (confirmPasswordInput) confirmPasswordInput.required = true;
            if (passwordInput) {
                passwordInput.placeholder = 'Create password (min. 10 characters)';
                passwordInput.setAttribute('autocomplete', 'new-password');
            }
        } else {
            if (authModalTitle) authModalTitle.textContent = 'STUDENT LOGIN';
            if (tabModeLoginBtn) {
                tabModeLoginBtn.classList.add('active');
                tabModeLoginBtn.setAttribute('aria-selected', 'true');
            }
            if (tabModeRegisterBtn) {
                tabModeRegisterBtn.classList.remove('active');
                tabModeRegisterBtn.setAttribute('aria-selected', 'false');
            }
            if (authSubmitBtnText) authSubmitBtnText.textContent = 'Login';
            if (authModeHint) authModeHint.textContent = 'Enter your credentials to save your preferences and session. Browsing is always free without logging in.';
            if (nameFormGroup) nameFormGroup.style.display = 'none';
            if (emailFormGroup) emailFormGroup.style.display = 'none';
            if (branchFormGroup) branchFormGroup.style.display = 'none';
            if (confirmPasswordGroup) confirmPasswordGroup.style.display = 'none';
            if (rememberMeRow) rememberMeRow.style.display = 'flex';
            if (usernameFieldLabel) usernameFieldLabel.textContent = 'Username or Email';
            if (usernameInput) usernameInput.placeholder = 'Enter username or email';
            if (confirmPasswordInput) {
                confirmPasswordInput.required = false;
                confirmPasswordInput.value = '';
            }
            if (passwordInput) {
                passwordInput.placeholder = 'Enter password';
                passwordInput.setAttribute('autocomplete', 'current-password');
            }
        }
        updateCharBadge();
    }

    if (tabModeLoginBtn) {
        tabModeLoginBtn.addEventListener('click', () => setAuthMode('login', { resetValues: true }));
    }
    if (tabModeRegisterBtn) {
        tabModeRegisterBtn.addEventListener('click', () => setAuthMode('register', { resetValues: true }));
    }

    function updateCharBadge() {
        const ruleTextEl = document.getElementById('usernameRuleText');
        const hintWrap = ruleTextEl ? ruleTextEl.closest('.auth-hint') : null;
        if (!usernameInput) return;
        const len = usernameInput.value.trim().length;
        if (ruleTextEl) {
            if (currentAuthMode === 'register') {
                ruleTextEl.textContent = `Username length: ${len}/20 characters (3–20 letters, numbers, or _)`;
                ruleTextEl.style.color = (len > 20 || (len > 0 && len < 3)) ? '#ef4444' : 'var(--text-muted, #64748b)';
                if (hintWrap) hintWrap.style.display = 'block';
            } else {
                ruleTextEl.textContent = '';
                if (hintWrap) hintWrap.style.display = 'none';
            }
        }
        if (usernameCharBadge) {
            usernameCharBadge.textContent = `${len}/20`;
            usernameCharBadge.className = (len >= 3 && len <= 20) ? 'char-counter-badge valid' : (len > 0 ? 'char-counter-badge invalid' : 'char-counter-badge');
        }
    }

    if (usernameInput) {
        usernameInput.addEventListener('input', updateCharBadge);
    }

    if (adminLoginForm) {
        adminLoginForm.querySelectorAll('input, select').forEach((field) => {
            field.addEventListener('input', () => clearFormFeedback());
            field.addEventListener('change', () => clearFormFeedback());
        });
    }

    function formatBranchOptionLabel(branch) {
        const code = String(branch && branch.code ? branch.code : '').trim();
        const rawName = String(branch && branch.name ? branch.name : '').trim();
        if (!rawName || rawName.toUpperCase() === code.toUpperCase()) return code;
        const codeSuffixPattern = new RegExp(`\\(\\s*${code.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\)$`, 'i');
        if (codeSuffixPattern.test(rawName)) return rawName;
        return `${rawName} (${code})`;
    }

    function populateUserBranchSelect() {
        const branchSelect = document.getElementById('userBranchSelect');
        if (!branchSelect) return;
        const rawSaved = localStorage.getItem('user_branch') || '';
        const currentVal = (branchSelect.value && branchSelect.value !== 'ALL') ? branchSelect.value : (rawSaved !== 'ALL' ? rawSaved : '');
        const branches = typeof window.getAvailableBranches === 'function' ? window.getAvailableBranches() : [];
        const optionsHtml = ['<option value="">Select Engineering Branch (Optional)</option>'];
        branches.forEach((b) => {
            if (b && b.code && String(b.code).toUpperCase() !== 'ALL') {
                optionsHtml.push(`<option value="${escapeHtmlLocal(b.code)}">${escapeHtmlLocal(formatBranchOptionLabel(b))}</option>`);
            }
        });
        branchSelect.innerHTML = optionsHtml.join('');
        if (currentVal && [...branchSelect.options].some(o => o.value === currentVal)) {
            branchSelect.value = currentVal;
        } else {
            branchSelect.value = '';
        }
    }
    populateUserBranchSelect();
    window.addEventListener('academicStateRefreshed', populateUserBranchSelect);

    function openLoginModal() {
        if (loginModalBackdrop) {
            loginModalBackdrop.classList.add('active');
            setSubmittingState(false);
            setAuthMode('login', { resetValues: true });
            if (usernameInput) {
                usernameInput.focus();
                updateCharBadge();
            }
        }
    }

    function closeLoginModal() {
        if (isSubmitting) return;
        if (loginModalBackdrop) loginModalBackdrop.classList.remove('active');
        if (adminLoginForm) {
            const rememberChecked = rememberMeCheckbox ? rememberMeCheckbox.checked : true;
            adminLoginForm.reset();
            if (rememberMeCheckbox) rememberMeCheckbox.checked = rememberChecked;
        }
        clearFormFeedback();
        updateCharBadge();
    }

    async function handleLogoutRequest() {
        const currentUser = window.authService ? window.authService.getUser() : null;
        const displayName = currentUser && currentUser.username ? ` (${currentUser.username})` : '';
        const confirmFn = typeof window.customConfirm === 'function'
            ? window.customConfirm
            : (msg) => Promise.resolve(window.confirm(msg));
        const confirmed = await confirmFn(`Are you sure you want to log out${displayName}?`);
        if (confirmed && window.authService) {
            window.authService.logout();
        }
    }

    const adminSettingsBackdrop = document.getElementById('adminSettingsModalBackdrop');
    const closeAdminSettingsBtn = document.getElementById('closeAdminSettingsModalBtn');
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

    async function openAdminSettingsModal() {
        const isAdmin = (typeof window.checkIsAdmin === 'function' && window.checkIsAdmin())
            || (window.authService && typeof window.authService.isAdmin === 'function' && window.authService.isAdmin());
        if (!isAdmin) {
            if (typeof window.requireAdmin === 'function') window.requireAdmin('manage settings');
            return;
        }
        if (!adminSettingsBackdrop) return;
        const localCfg = typeof window.getCatalogSettings === 'function' ? window.getCatalogSettings().comments : {};
        populateAdminSettingsForm(localCfg);
        adminSettingsBackdrop.style.display = 'flex';
        adminSettingsBackdrop.classList.add('active');
        try {
            const url = typeof window.getApiUrl === 'function'
                ? window.getApiUrl(`/api/catalog/settings?t=${Date.now()}`)
                : `/api/catalog/settings?t=${Date.now()}`;
            const res = await fetch(url, { method: 'GET', cache: 'no-store' });
            if (res && res.ok) {
                const json = await res.json().catch(() => null);
                if (json && json.settings && json.settings.comments && adminSettingsBackdrop.classList.contains('active')) {
                    populateAdminSettingsForm(json.settings.comments);
                }
            }
        } catch {}
    }

    function closeAdminSettingsModal() {
        if (!adminSettingsBackdrop) return;
        adminSettingsBackdrop.classList.remove('active');
        adminSettingsBackdrop.style.display = 'none';
        if (window.supabaseRealtime && typeof window.supabaseRealtime.flushDeferredSync === 'function') {
            window.supabaseRealtime.flushDeferredSync().catch(() => {});
        }
    }

    if (settingSlowModeSelect && settingSlowModeCustom) {
        settingSlowModeSelect.addEventListener('change', () => {
            settingSlowModeCustom.style.display = settingSlowModeSelect.value === 'custom' ? 'block' : 'none';
        });
    }
    if (closeAdminSettingsBtn) closeAdminSettingsBtn.addEventListener('click', closeAdminSettingsModal);
    if (cancelAdminSettingsBtn) cancelAdminSettingsBtn.addEventListener('click', closeAdminSettingsModal);
    if (adminSettingsBackdrop) {
        adminSettingsBackdrop.addEventListener('click', (e) => {
            if (e.target === adminSettingsBackdrop) closeAdminSettingsModal();
        });
    }
    if (adminSettingsForm) {
        adminSettingsForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            const isAdmin = (typeof window.checkIsAdmin === 'function' && window.checkIsAdmin())
                || (window.authService && typeof window.authService.isAdmin === 'function' && window.authService.isAdmin());
            if (!isAdmin) {
                if (typeof window.requireAdmin === 'function') window.requireAdmin('save settings');
                return;
            }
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
                try {
                    window.dispatchEvent(new CustomEvent('academicStateRefreshed', { detail: { catalog: json.catalog } }));
                } catch {}
                if (window.authService) window.authService.showToast('Admin settings saved & synced live!');
                closeAdminSettingsModal();
            } catch (err) {
                if (window.authService) window.authService.showToast(err.message || 'Failed to save admin settings.', true);
            } finally {
                if (saveAdminSettingsBtn) {
                    saveAdminSettingsBtn.disabled = false;
                    saveAdminSettingsBtn.innerHTML = origText;
                }
            }
        });
    }

    document.body.addEventListener('click', (e) => {
        if (e.target.closest('#adminToggleBtn')) {
            e.preventDefault();
            if (window.authService && window.authService.isLoggedIn()) {
                handleLogoutRequest();
            } else {
                openLoginModal();
            }
        } else if (e.target.closest('#headerAdminSettingsBtn')) {
            e.preventDefault();
            openAdminSettingsModal();
        }
    });

    if (closeLoginModalBtn) closeLoginModalBtn.addEventListener('click', closeLoginModal);
    if (cancelLoginBtn) cancelLoginBtn.addEventListener('click', closeLoginModal);
    if (loginModalBackdrop) {
        loginModalBackdrop.addEventListener('click', (e) => {
            if (e.target === loginModalBackdrop) closeLoginModal();
        });
    }
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            if (loginModalBackdrop && loginModalBackdrop.classList.contains('active')) {
                closeLoginModal();
            } else if (adminSettingsBackdrop && adminSettingsBackdrop.classList.contains('active')) {
                closeAdminSettingsModal();
            }
        }
    });

    function escapeHtmlLocal(str) {
        if (!str) return '';
        return String(str).replace(/[&<>'"]/g,
            tag => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[tag] || tag)
        );
    }

    if (adminLoginForm) {
        adminLoginForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            if (isSubmitting) return;

            const nameInput = document.getElementById('adminNameInput');
            const emailInput = document.getElementById('adminEmailInput');
            const confirmPasswordInput = document.getElementById('adminConfirmPasswordInput');
            const userVal = usernameInput ? usernameInput.value.trim() : '';
            const passVal = passwordInput ? passwordInput.value : '';
            const confirmPassVal = confirmPasswordInput ? confirmPasswordInput.value : '';
            const nameVal = nameInput ? nameInput.value.trim() : '';
            const emailVal = emailInput ? emailInput.value.trim() : '';
            const rememberMe = rememberMeCheckbox ? rememberMeCheckbox.checked : true;

            clearFormFeedback();
            setSubmittingState(true);

            const onWakeStatusUpdate = (statusInfo) => {
                if (authSubmitBtnText && statusInfo && statusInfo.message) {
                    authSubmitBtnText.textContent = statusInfo.message;
                }
            };

            try {
                if (currentAuthMode === 'register') {
                    if (!nameVal) {
                        throw new Error('Please enter your full name.');
                    }
                    if (!emailVal || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(emailVal)) {
                        throw new Error('Please enter a valid email address.');
                    }
                    if (!userVal) {
                        throw new Error('Please enter a username (3–20 characters).');
                    }
                    if (userVal.length < 3 || userVal.length > 20 || !/^[a-zA-Z0-9_]{3,20}$/.test(userVal)) {
                        throw new Error('Username must be 3–20 characters (letters, numbers, underscores only).');
                    }
                    if (passVal.length < 10) {
                        throw new Error('Password must be at least 10 characters long.');
                    }
                    if (passVal !== confirmPassVal) {
                        throw new Error('Passwords do not match.');
                    }
                    await window.authService.register(userVal, passVal, nameVal, emailVal, confirmPassVal, onWakeStatusUpdate);
                    const branchSelect = document.getElementById('userBranchSelect');
                    if (branchSelect && branchSelect.value) {
                        localStorage.setItem('user_branch', branchSelect.value);
                    }
                    setSubmittingState(false);
                    closeLoginModal();
                    if (window.authService) window.authService.showToast(`Account created! Welcome, ${userVal}.`);
                    setTimeout(() => window.location.reload(), 600);
                } else {
                    if (!userVal) {
                        throw new Error('Please enter your username or email address.');
                    }
                    if (!passVal) {
                        throw new Error('Please enter your password.');
                    }
                    await window.authService.login(userVal, passVal, rememberMe, onWakeStatusUpdate);
                    setSubmittingState(false);
                    closeLoginModal();
                    if (window.authService) window.authService.showToast(`Logged in as ${userVal}.`);
                    setTimeout(() => window.location.reload(), 600);
                }
            } catch (err) {
                const suggestionContainer = document.getElementById('usernameSuggestionsContainer');
                if (suggestionContainer) suggestionContainer.innerHTML = '';
                
                let errorMsgText = err.message || 'Authentication failed.';
                
                if (errorMsgText.includes('is taken. Try:')) {
                    const parts = errorMsgText.split('Try:');
                    const baseMsg = parts[0].trim();
                    const suggestionsStr = parts[1].trim();
                    const suggestions = suggestionsStr.split(',').map(s => s.trim());
                    
                    errorMsgText = baseMsg;
                    
                    if (suggestionContainer) {
                        suggestionContainer.innerHTML = suggestions.map(s =>
                            `<button type="button" class="username-suggestion-pill" data-suggestion="${escapeHtmlLocal(s)}">${escapeHtmlLocal(s)}</button>`
                        ).join(' ');
                        suggestionContainer.querySelectorAll('.username-suggestion-pill').forEach(pill => {
                            pill.addEventListener('click', () => {
                                if (usernameInput) usernameInput.value = pill.dataset.suggestion || '';
                                clearFormFeedback();
                                updateCharBadge();
                            });
                        });
                    }
                }
                
                if (loginErrorMsg) {
                    loginErrorMsg.style.display = 'flex';
                    if (loginErrorText) loginErrorText.textContent = errorMsgText;
                }
            } finally {
                setSubmittingState(false);
            }
        });
    }
    }, 50);
});

