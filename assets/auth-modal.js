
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
                            <option value="ALL">All Branches</option>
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
        if (!usernameInput) return;
        const len = usernameInput.value.trim().length;
        if (ruleTextEl) {
            if (currentAuthMode === 'register') {
                ruleTextEl.textContent = `Username length: ${len}/20 characters (3–20 letters, numbers, or _)`;
                ruleTextEl.style.color = (len > 20 || (len > 0 && len < 3)) ? '#fca5a5' : 'rgba(255,255,255,0.85)';
            } else {
                ruleTextEl.textContent = '';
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

    function populateUserBranchSelect() {
        const branchSelect = document.getElementById('userBranchSelect');
        if (!branchSelect) return;
        const currentVal = branchSelect.value || localStorage.getItem('user_branch') || 'ALL';
        const branches = typeof window.getAvailableBranches === 'function' ? window.getAvailableBranches() : [];
        const optionsHtml = ['<option value="ALL">All Branches</option>'];
        branches.forEach((b) => {
            if (b && b.code && b.code !== 'ALL') {
                optionsHtml.push(`<option value="${escapeHtmlLocal(b.code)}">${escapeHtmlLocal(b.name || b.code)} (${escapeHtmlLocal(b.code)})</option>`);
            }
        });
        branchSelect.innerHTML = optionsHtml.join('');
        if ([...branchSelect.options].some(o => o.value === currentVal)) {
            branchSelect.value = currentVal;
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

    document.body.addEventListener('click', (e) => {
        if (e.target.closest('#adminToggleBtn')) {
            e.preventDefault();
            if (window.authService && window.authService.isLoggedIn()) {
                handleLogoutRequest();
            } else {
                openLoginModal();
            }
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
        if (e.key === 'Escape' && loginModalBackdrop && loginModalBackdrop.classList.contains('active')) {
            closeLoginModal();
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

