/**
 * Engineering Notes Hub - Authentication & Client API Service
 * Handles:
 * - JWT Token & User session persistence in localStorage
 * - Authenticated HTTP requests (Authorization: Bearer <token>)
 * - User Registration (strict 8-character usernames)
 * - User Login & Logout
 * - Protected & Public API communications:
 *     POST /api/auth/register
 *     POST /api/auth/login
 *     POST /api/auth/logout
 *     GET /api/users
 *     GET /api/resources
 * - Header Auth State UI updates across all pages
 * - Clear, user-friendly error messages (invalid username, duplicate username, network errors, etc.)
 * - 100% Optional login (Public browsing never forced)
 */
/**
 * Engineering Notes Hub - Authentication & Client API Service
 * Handles:
 * - JWT Token & User session persistence in localStorage
 * - Authenticated HTTP requests (Authorization: Bearer <token>)
 * - User Registration (strict 8-character usernames)
 * - User Login & Logout
 * - Protected & Public API communications:
 *     POST /api/auth/register
 *     POST /api/auth/login
 *     POST /api/auth/logout
 *     GET /api/users
 *     GET /api/resources
 * - Header Auth State UI updates across all pages
 * - Clear, user-friendly error messages (invalid username, duplicate username, network errors, etc.)
 * - 100% Optional login (Public browsing never forced)
 */

(function () {
    const getSupabaseClient = () => (typeof window.getSupabaseClient === 'function' ? window.getSupabaseClient() : window.supabaseClient || null);
    const getApiUrl = (endpoint) => (typeof window.getApiUrl === 'function' ? window.getApiUrl(endpoint) : endpoint);

    const TOKEN_KEY = 'enh_auth_token';
    const USER_KEY = 'enh_auth_user';
    const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
    const USERNAME_REGEX = /^[a-zA-Z0-9_]{3,20}$/;

    class AuthService {
        constructor() {
            this._verifiedUser = null;
            this._verifyPromise = null;
            // Never trust legacy client-side admin flags or user directory caches
            localStorage.removeItem('isAdminMode');
            localStorage.removeItem('nw_users');
            localStorage.removeItem('currentUser');
            localStorage.removeItem('authToken');
        }

        _getStorageItem(key) {
            return localStorage.getItem(key) ?? sessionStorage.getItem(key);
        }

        _isPersistentSession() {
            return localStorage.getItem(TOKEN_KEY) !== null;
        }

        getToken() {
            return this._getStorageItem(TOKEN_KEY);
        }

        getUser() {
            if (this._verifiedUser) {
                return this._verifiedUser;
            }
            try {
                const userJson = this._getStorageItem(USER_KEY);
                if (!userJson) return null;
                const parsed = JSON.parse(userJson);
                if (!parsed || typeof parsed !== 'object') return null;
                // Only expose cached display fields; never trust admin/role from storage
                return {
                    username: parsed.username || '',
                    name: parsed.name || parsed.username || ''
                };
            } catch {
                return null;
            }
        }

        isLoggedIn() {
            return !!this.getToken() && !!(this._verifiedUser || this.getUser());
        }

        isAdmin() {
            return Boolean(
                this.getToken() &&
                this._verifiedUser &&
                this._verifiedUser.is_admin === true
            );
        }

        saveSession(token, user, rememberMe = true) {
            localStorage.removeItem('isAdminMode');
            localStorage.removeItem(TOKEN_KEY);
            localStorage.removeItem(USER_KEY);
            sessionStorage.removeItem(TOKEN_KEY);
            sessionStorage.removeItem(USER_KEY);
            const storage = rememberMe === false ? sessionStorage : localStorage;
            if (token) storage.setItem(TOKEN_KEY, token);
            if (user) {
                this._verifiedUser = user;
                const displayProfile = {
                    username: user.username || '',
                    name: user.name || user.full_name || user.username || ''
                };
                storage.setItem(USER_KEY, JSON.stringify(displayProfile));
            }
            this.updateHeaderUI();
        }

        clearSession() {
            this._verifiedUser = null;
            localStorage.removeItem(TOKEN_KEY);
            localStorage.removeItem(USER_KEY);
            sessionStorage.removeItem(TOKEN_KEY);
            sessionStorage.removeItem(USER_KEY);
            localStorage.removeItem('isAdminMode');
            localStorage.setItem('user_branch', 'ALL');
            this.updateHeaderUI();
        }

        async verifySession() {
            const token = this.getToken();
            if (!token) {
                this._verifiedUser = null;
                this.updateHeaderUI();
                return null;
            }

            if (this._verifyPromise) {
                return this._verifyPromise;
            }

            this._verifyPromise = (async () => {
                try {
                    const apiUrl = getApiUrl('/api/auth/me');
                    const res = await fetch(apiUrl, {
                        method: 'GET',
                        headers: {
                            'Authorization': 'Bearer ' + token
                        }
                    });

                    if (res.ok) {
                        const data = await res.json();
                        if (data && data.success && data.user) {
                            this._verifiedUser = data.user;
                            const profileStorage = this._isPersistentSession() ? localStorage : sessionStorage;
                            profileStorage.setItem(USER_KEY, JSON.stringify({
                                username: data.user.username || '',
                                name: data.user.name || data.user.full_name || data.user.username || ''
                            }));
                            this.updateHeaderUI();
                            return data.user;
                        }
                    }

                    if (res.status === 401 || res.status === 403) {
                        this.clearSession();
                        return null;
                    }
                } catch (err) {
                    console.warn('[Auth] Session verification unavailable:', err.message || err);
                } finally {
                    this._verifyPromise = null;
                }

                // Fail closed on admin privileges if server could not verify session
                this._verifiedUser = null;
                this.updateHeaderUI();
                return null;
            })();

            return this._verifyPromise;
        }

        async _postAuthWithWakeRetry(endpoint, payload, defaultFailureMsg, onStatusUpdate) {
            if (typeof navigator !== 'undefined' && navigator.onLine === false) {
                throw new Error('You appear to be offline. Please check your internet connection and try again.');
            }

            const apiUrl = getApiUrl(endpoint);
            const maxRetries = 2;
            const retryDelaysMs = [1500, 2500];
            const attemptTimeoutMs = 12000;
            const isTransientStatus = (status) => status === 502 || status === 503 || status === 504 || (status >= 520 && status <= 529);

            for (let attempt = 0; attempt <= maxRetries; attempt++) {
                if (attempt > 0) {
                    if (typeof onStatusUpdate === 'function') {
                        onStatusUpdate({
                            attempt,
                            maxRetries,
                            message: `Waking server... retrying (${attempt}/${maxRetries})`
                        });
                    }
                    await new Promise((r) => setTimeout(r, retryDelaysMs[attempt - 1] || 2000));
                    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
                        throw new Error('Connection lost while contacting server. Please check your internet and try again.');
                    }
                }

                const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
                const timeoutId = controller ? setTimeout(() => controller.abort(), attemptTimeoutMs) : null;

                let res;
                try {
                    res = await fetch(apiUrl, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify(payload),
                        signal: controller ? controller.signal : undefined
                    });
                } catch (err) {
                    if (timeoutId) clearTimeout(timeoutId);
                    const isTimeout = err && err.name === 'AbortError';
                    if (attempt < maxRetries) continue;
                    throw new Error(
                        isTimeout
                            ? 'Server is taking too long to respond (backend may still be waking up). Please try again in a few seconds.'
                            : 'Unable to reach authentication server (network or CORS restriction). Please try again shortly.'
                    );
                }

                if (timeoutId) clearTimeout(timeoutId);

                if (isTransientStatus(res.status)) {
                    if (attempt < maxRetries) continue;
                    throw new Error(`Authentication server is waking up or temporarily unavailable (HTTP ${res.status}). Please try again shortly.`);
                }

                const data = await res.json().catch(() => null);
                if (!res.ok) {
                    throw new Error((data && data.message) || defaultFailureMsg);
                }
                if (data && data.success && data.token && data.user) {
                    return data;
                }
                throw new Error(defaultFailureMsg);
            }
            throw new Error(defaultFailureMsg);
        }

        async login(usernameOrEmail, password, rememberMe = true, onStatusUpdate = null) {
            const cleanId = String(usernameOrEmail || '').trim();

            if (!cleanId) {
                throw new Error('Please enter your username or email address.');
            }
            if (!password) {
                throw new Error('Please enter your password.');
            }

            const data = await this._postAuthWithWakeRetry(
                '/api/auth/login',
                { username: cleanId, password },
                'Invalid username or password.',
                onStatusUpdate
            );
            this.saveSession(data.token, data.user, rememberMe);
            return data;
        }

        async register(username, password, name, email, confirmPassword, onStatusUpdate = null) {
            const cleanUname = String(username || '').trim();
            const cleanEmail = String(email || '').trim().toLowerCase();
            const cleanName = String(name || '').trim();

            if (!cleanUname) {
                throw new Error('Username is required.');
            }
            if (cleanUname.length < 3 || cleanUname.length > 20 || !USERNAME_REGEX.test(cleanUname)) {
                throw new Error('Username must be 3–20 characters (letters, numbers, underscores only).');
            }
            if (!cleanName) {
                throw new Error('Full name is required.');
            }
            if (!cleanEmail || !EMAIL_REGEX.test(cleanEmail)) {
                throw new Error('Please enter a valid email address.');
            }
            if (!password || password.length < 10) {
                throw new Error('Password must be at least 10 characters long.');
            }
            if (typeof confirmPassword !== 'string' || password !== confirmPassword) {
                throw new Error('Passwords do not match.');
            }

            const data = await this._postAuthWithWakeRetry(
                '/api/auth/register',
                {
                    username: cleanUname,
                    password,
                    confirmPassword,
                    name: cleanName,
                    email: cleanEmail
                },
                'Failed to register user account.',
                onStatusUpdate
            );
            this.saveSession(data.token, data.user);
            return data;
        }

        async logout() {
            try {
                const token = this.getToken();
                if (token) {
                    const apiUrl = getApiUrl('/api/auth/logout');
                    await fetch(apiUrl, {
                        method: 'POST',
                        headers: {
                            'Authorization': 'Bearer ' + token,
                            'Content-Type': 'application/json'
                        }
                    }).catch(() => {});
                }
            } catch (e) {
                console.warn('Logout API error:', e);
            } finally {
                this.clearSession();
                this.showToast('Logged out successfully.');
                setTimeout(() => {
                    window.location.reload();
                }, 300);
            }
        }

        showToast(message, isError = false) {
            if (typeof window.showToast === 'function' && message) {
                window.showToast(message, isError);
                return;
            }
            const toast = document.getElementById('toast');
            const toastMessage = document.getElementById('toastMessage');
            if (toast && message) {
                if (toastMessage) {
                    toastMessage.textContent = message;
                }
                const icon = toast.querySelector('i');
                if (icon) {
                    icon.className = isError ? 'fa-solid fa-triangle-exclamation' : 'fa-solid fa-circle-check';
                }
                toast.classList.toggle('toast-error', Boolean(isError));
                toast.style.display = 'flex';
                toast.classList.add('show');
                clearTimeout(this._toastTimer);
                this._toastTimer = setTimeout(() => {
                    toast.classList.remove('show');
                }, isError ? 4200 : 3200);
            }
        }

        ensureHeaderSettingsButton() {
            if (typeof document === 'undefined') return null;
            let btn = document.getElementById('headerAdminSettingsBtn');
            if (btn) return btn;
            const rightActions = document.querySelector('.header-right-actions');
            if (!rightActions) return null;
            btn = document.createElement('button');
            btn.type = 'button';
            btn.id = 'headerAdminSettingsBtn';
            btn.className = 'header-settings-btn';
            btn.style.display = 'none';
            btn.title = 'Admin Settings';
            btn.setAttribute('aria-label', 'Admin Settings');
            btn.innerHTML = '<i class="fa-solid fa-gear"></i>';
            const themeBtn = document.getElementById('themeToggleBtn');
            const adminBtn = document.getElementById('adminToggleBtn');
            if (themeBtn && themeBtn.parentNode === rightActions) {
                rightActions.insertBefore(btn, themeBtn);
            } else if (adminBtn && adminBtn.parentNode === rightActions) {
                adminBtn.insertAdjacentElement('afterend', btn);
            } else {
                rightActions.appendChild(btn);
            }
            return btn;
        }

        updateHeaderUI() {
            const user = this.getUser();
            const token = this.getToken();
            const adminToggleBtn = document.getElementById('adminToggleBtn');
            const isAdminUser = this.isAdmin();

            localStorage.removeItem('isAdminMode');

            if (adminToggleBtn) {
                if (token && user && user.username) {
                    adminToggleBtn.classList.add('active');
                    adminToggleBtn.innerHTML = `<i class="fa-solid fa-user-check"></i> <span id="adminBtnText">${escapeHTML(user.username)}</span>`;
                    adminToggleBtn.title = `Signed in as ${user.username}. Click for account / logout.`;
                    adminToggleBtn.setAttribute('aria-label', `Signed in as ${user.username}. Click to log out`);
                } else {
                    adminToggleBtn.classList.remove('active');
                    adminToggleBtn.innerHTML = `<i class="fa-solid fa-right-to-bracket"></i> <span id="adminBtnText"><span class="auth-label-full">Login / Register</span><span class="auth-label-short">Login</span></span>`;
                    adminToggleBtn.title = 'Click to login or create a student account';
                    adminToggleBtn.setAttribute('aria-label', 'Login or Register');
                }
            }

            const headerSettingsBtn = this.ensureHeaderSettingsButton();
            if (headerSettingsBtn) {
                headerSettingsBtn.style.display = isAdminUser ? 'inline-flex' : 'none';
            }

            try {
                window.dispatchEvent(new CustomEvent('auth_state_changed'));
            } catch (e) {}
        }
    }

    function escapeHTML(str) {
        if (!str) return '';
        return String(str).replace(/[&<>'"]/g,
            tag => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[tag] || tag)
        );
    }

    // Expose AuthService class and singleton instance globally
    window.AuthService = AuthService;
    window.authService = new AuthService();
    if (window.authService.getToken()) {
        window.authService.verifySession();
    }

    window.checkIsAdmin = function () {
        if (window.authService) return window.authService.isAdmin();
        return false;
    };

    window.requireAdmin = function (actionName) {
        if (!window.checkIsAdmin()) {
            const msg = actionName ? `Admin login required to ${actionName}.` : "Admin login required to make changes.";
            if (typeof showToast === 'function') {
                showToast(msg, true);
            } else if (typeof window.showToast === 'function') {
                window.showToast(msg, true);
            } else {
                alert(msg);
            }
            return false;
        }
        return true;
    };

    // ---------------------------------------------------------
    // Supabase Realtime & Fast Catalog Synchronization Service
    // Handles instant Broadcast, Postgres Changes, polling, focus/online refetch & conflict protection
    // ---------------------------------------------------------
    let realtimeChannel = null;
    const registeredRealtimeCallbacks = [];
    const myClientId = 'client_' + Math.random().toString(36).substring(2, 9);
    window.clientId = myClientId;

    const CATALOG_VER_KEY = 'enh_catalog_version';
    const CATALOG_TIME_KEY = 'enh_catalog_updated_at';
    const CATALOG_SYNCED_AT_KEY = 'enh_catalog_synced_at';
    const CATALOG_SYNCED_KEY = 'enh_has_synced_catalog';
    const POLL_INTERVAL_MS = 8000;

    let pollingTimerId = null;
    let checkInFlight = null;
    let pullInFlight = null;
    let lastCheckAt = 0;
    let catalogFetchCompletedOnce = false;
    let currentSyncState = navigator.onLine === false ? 'offline' : 'syncing';
    let lastKnownStateSig = '';
    let inMemoryCatalogVersion = 0;
    let knownServerVersion = 0;
    let lastPublishError = null;
    let conflictPromptInFlight = null;
    let deferredServerSync = false;

    function isLocalDraftDirty() {
        try {
            return typeof localStorage !== 'undefined' && localStorage.getItem('hasUnpublishedChanges') === 'true';
        } catch (e) {
            return false;
        }
    }

    function hasActiveEditModalOpen() {
        if (typeof document === 'undefined' || typeof document.getElementById !== 'function') return false;
        const backdropIds = [
            'subjectModalBackdrop',
            'branchModalBackdrop',
            'semesterModalBackdrop',
            'unitModalBackdrop',
            'qbUploadModalBackdrop',
            'subjectDeleteOptionsModal',
            'adminSettingsModalBackdrop',
            'confirmModalBackdrop',
            'assUnitModalBackdrop',
            'uploadModal',
            'uploadModalBackdrop'
        ];
        return backdropIds.some((id) => {
            const el = document.getElementById(id);
            if (!el) return false;
            const styleDisplay = el.style ? el.style.display : '';
            const hasActiveClass = el.classList && typeof el.classList.contains === 'function' && el.classList.contains('active');
            return hasActiveClass || (styleDisplay && styleDisplay !== 'none');
        });
    }

    function getCatalogVersion() {
        if (inMemoryCatalogVersion > 0) return inMemoryCatalogVersion;
        const val = parseInt(localStorage.getItem(CATALOG_VER_KEY) || '0', 10);
        return Number.isFinite(val) && val > 0 ? val : 0;
    }

    function recordLastSyncedAt(now = Date.now()) {
        try {
            localStorage.setItem(CATALOG_SYNCED_AT_KEY, new Date(now).toISOString());
        } catch (e) {}
    }

    function setVersionMeta(version, updatedAt) {
        const ver = parseInt(version, 10);
        if (Number.isFinite(ver) && ver > 0) {
            inMemoryCatalogVersion = ver;
            localStorage.setItem(CATALOG_VER_KEY, String(ver));
        }
        if (updatedAt) {
            localStorage.setItem(CATALOG_TIME_KEY, String(updatedAt));
        }
        recordLastSyncedAt();
        localStorage.setItem(CATALOG_SYNCED_KEY, 'true');
    }

    function hasHydratedCatalogData() {
        if (typeof window.getCatalogState !== 'function') return false;
        const st = window.getCatalogState();
        return Boolean(st && ((Array.isArray(st.subjects) && st.subjects.length > 0) || (Array.isArray(st.branches) && st.branches.length > 0)));
    }

    function hasSyncedCatalog() {
        return localStorage.getItem(CATALOG_SYNCED_KEY) === 'true' && hasHydratedCatalogData();
    }

    function formatShortTime(isoOrMs) {
        try {
            const d = isoOrMs ? new Date(isoOrMs) : new Date();
            if (isNaN(d.getTime())) return '';
            const datePart = d.toLocaleDateString([], { day: 'numeric', month: 'short' });
            const timePart = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
            return `${datePart}, ${timePart}`;
        } catch {
            return '';
        }
    }

    function ensureSyncPillElement() {
        let pill = document.getElementById('catalogSyncStatus');
        if (pill) return pill;
        const rightActions = document.querySelector('.header-right-actions');
        if (!rightActions) return null;
        pill = document.createElement('span');
        pill.id = 'catalogSyncStatus';
        pill.className = 'catalog-sync-pill syncing';
        pill.setAttribute('aria-live', 'polite');
        rightActions.insertBefore(pill, rightActions.firstChild);
        return pill;
    }

    function updateSyncStatusUI(state, detailText = '') {
        let effectiveState = state;
        const dirtyDraft = isLocalDraftDirty();

        // Never falsely display "Syncing..." or "Synced" when holding local unpublished draft edits
        if (dirtyDraft && (effectiveState === 'syncing' || effectiveState === 'synced')) {
            effectiveState = 'draft';
        }

        currentSyncState = effectiveState;
        const pill = ensureSyncPillElement();
        if (!pill) return;

        const ver = getCatalogVersion();
        const syncedAt = localStorage.getItem(CATALOG_SYNCED_AT_KEY);
        const savedAt = localStorage.getItem(CATALOG_TIME_KEY);
        const timeStr = formatShortTime(syncedAt || Date.now());
        const updatedStr = savedAt ? formatShortTime(savedAt) : '';
        pill.classList.remove('syncing', 'synced', 'offline', 'error', 'draft');

        if (effectiveState === 'draft') {
            pill.classList.add('draft');
            pill.innerHTML = '<i class="fa-solid fa-pen-to-square" aria-hidden="true"></i> <span>Draft<span class="sync-time-detail"> • Unpublished</span></span>';
            pill.title = detailText || 'Local draft saved — click Publish Changes to sync across devices';
        } else if (effectiveState === 'publishing') {
            pill.classList.add('syncing');
            pill.innerHTML = '<i class="fa-solid fa-cloud-arrow-up fa-fade" aria-hidden="true"></i> <span>Publishing...</span>';
            pill.title = 'Publishing local draft changes to server...';
        } else if (effectiveState === 'syncing') {
            pill.classList.add('syncing');
            pill.innerHTML = '<i class="fa-solid fa-rotate fa-spin" aria-hidden="true"></i> <span>Syncing...</span>';
            pill.title = 'Checking for latest catalog updates...';
        } else if (effectiveState === 'offline') {
            pill.classList.add('offline');
            const label = dirtyDraft ? 'Offline • Draft' : 'Offline • Cached';
            pill.innerHTML = `<i class="fa-solid fa-wifi" aria-hidden="true"></i> <span>${label}</span>`;
            pill.title = dirtyDraft
                ? 'Offline — local draft edits saved safely; retry Publish when back online'
                : (timeStr ? `Offline — last synced ${timeStr}` : 'Offline — showing cached data');
        } else if (effectiveState === 'error') {
            pill.classList.add('error');
            const isPubErr = detailText && /publish/i.test(detailText);
            const label = isPubErr ? 'Publish failed' : (dirtyDraft ? 'Draft • Retry' : 'Sync paused');
            pill.innerHTML = `<i class="fa-solid fa-cloud-exclamation" aria-hidden="true"></i> <span>${label}</span>`;
            pill.title = detailText || 'Unable to reach server; showing cached data.';
        } else {
            pill.classList.add('synced');
            pill.innerHTML = `<i class="fa-solid fa-circle-check" aria-hidden="true"></i> <span>Synced<span class="sync-time-detail"> • ${escapeHTML(timeStr || 'Now')}</span></span>`;
            pill.title = `Catalog v${ver || 1} • Checked ${timeStr || 'Now'}${updatedStr ? ` • Catalog updated ${updatedStr}` : ''}`;
        }
    }

    // Unpublished changes banner/indicator helper
    function updateUnpublishedBanner() {
        const hasUnpublished = isLocalDraftDirty();
        const targets = [document.getElementById('publishStateBtn'), document.getElementById('publishBtn')].filter(Boolean);

        targets.forEach(btn => {
            if (btn.classList && typeof btn.classList.toggle === 'function') {
                btn.classList.toggle('has-draft', hasUnpublished);
            }
            const textSpan = btn.querySelector('.publish-btn-text') || btn.querySelector('span');
            if (textSpan && !btn.disabled) {
                textSpan.textContent = btn.id === 'publishBtn'
                    ? (hasUnpublished ? 'Publish Draft' : 'Publish')
                    : (hasUnpublished ? 'Publish Draft' : 'Publish Changes');
            }
            btn.title = hasUnpublished
                ? 'You have unpublished local changes — click to publish live to all devices'
                : 'Publish all changes live to Supabase Cloud';
        });

        document.querySelectorAll('.unpublished-banner-badge').forEach(badge => {
            badge.style.display = 'none';
        });
    }
    window.updateUnpublishedBanner = updateUnpublishedBanner;

    window.markUnpublishedChanges = function () {
        localStorage.setItem('hasUnpublishedChanges', 'true');
        updateUnpublishedBanner();
        updateSyncStatusUI(navigator.onLine === false ? 'offline' : 'draft');
    };

    function applyPublishedCatalogPayload(payload, serverVersion, serverUpdatedAt, serverUpdatedBy) {
        if (!payload || typeof payload !== 'object') return false;

        window.lastCloudSyncTime = Date.now();
        let nextCatalog = payload;

        // If older app_data.json legacy map is received from fallback storage, accept cleanly
        if (Number(payload.schema_version) < 2 || !Array.isArray(payload.subjects)) {
            const branches = [];
            try {
                const delBr = new Set((JSON.parse(payload.deleted_branches_list || '[]') || []).map(x => String(x).toUpperCase()));
                const custBr = JSON.parse(payload.custom_branches_list || '[]') || [];
                custBr.forEach((cb, i) => {
                    if (cb && cb.code && !delBr.has(String(cb.code).toUpperCase())) {
                        branches.push({ code: String(cb.code).toUpperCase(), name: cb.name || cb.code, order: i + 1, active: true });
                    }
                });
            } catch (e) {}

            let subjList = [];
            try { subjList = JSON.parse(payload.custom_subjects_list || '[]') || []; } catch (e) {}

            nextCatalog = {
                schema_version: 2,
                catalog_version: serverVersion || payload.__catalog_version || 1,
                updated_at: serverUpdatedAt || payload.__updated_at || new Date().toISOString(),
                updated_by: serverUpdatedBy || payload.__updated_by || 'admin',
                branches,
                semesters: Array.from({ length: 8 }, (_, idx) => ({ id: `Semester ${idx + 1}`, name: `Semester ${idx + 1}`, order: idx + 1 })),
                subjects: subjList,
                assignments: [],
                docs: {}
            };
        }

        const resolvedVer = Number(serverVersion || nextCatalog.catalog_version || getCatalogVersion() || 1);
        if (resolvedVer > knownServerVersion) knownServerVersion = resolvedVer;
        const resolvedUpdated = serverUpdatedAt || nextCatalog.updated_at || new Date().toISOString();
        nextCatalog.catalog_version = resolvedVer;
        nextCatalog.updated_at = resolvedUpdated;
        if (serverUpdatedBy || nextCatalog.updated_by) {
            nextCatalog.updated_by = serverUpdatedBy || nextCatalog.updated_by;
        }

        if (typeof window.setCatalogState === 'function') {
            window.setCatalogState(nextCatalog);
        }

        setVersionMeta(resolvedVer, resolvedUpdated);
        localStorage.setItem('hasUnpublishedChanges', 'false');
        updateUnpublishedBanner();
        updateSyncStatusUI('synced');

        try {
            window.dispatchEvent(new CustomEvent('academicStateRefreshed', {
                detail: { catalog_version: resolvedVer, updated_at: resolvedUpdated }
            }));
        } catch (e) {}

        registeredRealtimeCallbacks.forEach(cb => {
            try { cb(); } catch (e) {}
        });

        return true;
    }

    async function pullLatestStateFromSupabase(force = false) {
        if (navigator.onLine === false) {
            updateSyncStatusUI('offline');
            return false;
        }
        if (pullInFlight) return pullInFlight;

        pullInFlight = (async () => {
            const isAdminUser = typeof window.checkIsAdmin === 'function' ? window.checkIsAdmin() : authService.isAdmin();

            if (!isAdminUser) {
                localStorage.setItem('hasUnpublishedChanges', 'false');
                updateUnpublishedBanner();
            } else if (!force && localStorage.getItem('hasUnpublishedChanges') === 'true') {
                updateSyncStatusUI('draft');
                return false;
            }

            if (currentSyncState !== 'publishing') {
                updateSyncStatusUI('syncing');
            }

            const localVer = getCatalogVersion();
            const hasHydrated = hasHydratedCatalogData();
            const effectiveSince = (force || !hasHydrated) ? 0 : localVer;
            let publishedData = null;
            let resolvedVer = localVer;
            let resolvedUpdatedAt = null;
            let reachedSource = false;

            const fetchCatalogFromApi = async () => {
                const apiUrl = getApiUrl(`/api/catalog?sinceVersion=${effectiveSince}&v=${localVer || 0}&t=${Date.now()}`);
                for (let attempt = 0; attempt < 2; attempt++) {
                    const controller = new AbortController();
                    const timeoutMs = attempt === 0 ? 15000 : 20000;
                    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
                    try {
                        const res = await fetch(apiUrl, {
                            method: 'GET',
                            cache: 'no-store',
                            signal: controller.signal
                        });
                        clearTimeout(timeoutId);
                        if (res.status >= 502 && res.status <= 504 && attempt === 0) continue;
                        return res;
                    } catch (err) {
                        clearTimeout(timeoutId);
                        if (attempt === 0) continue;
                        throw err;
                    }
                }
                return null;
            };

            // 1. Primary authoritative backend API (no-store + ?sinceVersion=)
            try {
                const res = await fetchCatalogFromApi();

                if (res && res.status === 304 && hasHydrated) {
                    reachedSource = true;
                    catalogFetchCompletedOnce = true;
                    recordLastSyncedAt();
                    localStorage.setItem(CATALOG_SYNCED_KEY, 'true');
                    updateSyncStatusUI('synced');
                    return false;
                }
                if (res && res.ok) {
                    reachedSource = true;
                    catalogFetchCompletedOnce = true;
                    const json = await res.json();
                    if (json && json.catalog_version) {
                        knownServerVersion = Math.max(knownServerVersion, Number(json.catalog_version) || 0);
                    }
                    if (json && json.unchanged && hasHydrated) {
                        setVersionMeta(json.catalog_version || localVer, json.updated_at);
                        updateSyncStatusUI('synced');
                        return false;
                    }
                    if (json && (json.catalog || (json.data && typeof json.data === 'object'))) {
                        const catObj = json.catalog || json.data;
                        if (Object.keys(catObj).length > 0) {
                            publishedData = catObj;
                            resolvedVer = Number(json.catalog_version || catObj.catalog_version || catObj.__catalog_version || localVer || 1);
                            resolvedUpdatedAt = json.updated_at || catObj.updated_at || catObj.__updated_at;
                        }
                    }
                }
            } catch (apiErr) {
                // Backend might be sleeping or offline; only allow non-stale fallback below
            }

            // 2. Fallback to Supabase Storage (catalog.json first; never overwrite newer version with stale fallback)
            if (!publishedData) {
                const client = window.supabaseClient || getSupabaseClient();
                if (client) {
                    const fetchStoragePath = async (storagePath) => {
                        try {
                            const { data: urlData } = client.storage.from('academic-files').getPublicUrl(storagePath);
                            if (urlData && urlData.publicUrl) {
                                const res = await fetch(`${urlData.publicUrl}?v=${localVer || 0}&t=${Date.now()}`, { cache: 'no-store' });
                                if (res.ok) return await res.json();
                            }
                        } catch (e) {}
                        return null;
                    };

                    const minAcceptableVer = Math.max(localVer || 0, knownServerVersion || 0);
                    const catJson = await fetchStoragePath('published_state/catalog.json');
                    const catJsonVer = catJson ? Number(catJson.catalog_version || 0) : 0;
                    if (catJson && typeof catJson === 'object' && (!hasHydrated || catJsonVer >= minAcceptableVer)) {
                        reachedSource = true;
                        publishedData = catJson;
                        resolvedVer = catJsonVer || localVer || 1;
                        resolvedUpdatedAt = catJson.updated_at || null;
                    } else if (!hasHydrated && minAcceptableVer === 0) {
                        // Legacy app_data.json fallback ONLY when uninitialized on first load and catalog.json is absent
                        const legacyJson = await fetchStoragePath('published_state/app_data.json');
                        if (legacyJson && typeof legacyJson === 'object') {
                            reachedSource = true;
                            publishedData = legacyJson;
                            resolvedVer = Number(legacyJson.__catalog_version || 1);
                            resolvedUpdatedAt = legacyJson.__updated_at || null;
                        }
                    }
                }
            }

            const minKnownVer = Math.max(localVer || 0, knownServerVersion || 0);
            if (publishedData && (!hasHydrated || resolvedVer >= minKnownVer || force)) {
                if (hasHydrated && localVer > 0 && resolvedVer < localVer) {
                    // Protect already-hydrated newer catalog from stale fallback downgrade
                    updateSyncStatusUI('error', 'Server fallback is behind local catalog');
                    return false;
                }
                return applyPublishedCatalogPayload(publishedData, resolvedVer, resolvedUpdatedAt);
            }

            if (reachedSource) {
                catalogFetchCompletedOnce = true;
                recordLastSyncedAt();
                localStorage.setItem(CATALOG_SYNCED_KEY, 'true');
                updateSyncStatusUI('synced');
            } else {
                updateSyncStatusUI(navigator.onLine === false ? 'offline' : 'error');
            }
            return false;
        })();

        try {
            return await pullInFlight;
        } finally {
            pullInFlight = null;
        }
    }

    async function flushDeferredSync() {
        if (!deferredServerSync) return false;
        if (hasActiveEditModalOpen() || isLocalDraftDirty()) return false;
        deferredServerSync = false;
        return await pullLatestStateFromSupabase(true);
    }

    async function checkForCatalogUpdates(force = false) {
        if (navigator.onLine === false) {
            updateSyncStatusUI('offline');
            return false;
        }
        const now = Date.now();
        if (!force && now - lastCheckAt < 1500) return false;
        if (checkInFlight) return checkInFlight;

        lastCheckAt = now;
        const effectiveVer = inMemoryCatalogVersion > 0 ? inMemoryCatalogVersion : getCatalogVersion();
        const localVer = effectiveVer;
        const isAdminUnpublished = (typeof window.checkIsAdmin === 'function' ? window.checkIsAdmin() : authService.isAdmin()) && isLocalDraftDirty();

        checkInFlight = (async () => {
            try {
                // 1. Lightweight /api/catalog/version check (no-store + ?t=)
                const apiUrl = getApiUrl(`/api/catalog/version?v=${localVer}&t=${Date.now()}`);
                const controller = new AbortController();
                const timeoutId = setTimeout(() => controller.abort(), 8000);
                const res = await fetch(apiUrl, {
                    method: 'GET',
                    cache: 'no-store',
                    signal: controller.signal
                });
                clearTimeout(timeoutId);

                if (res.ok) {
                    const meta = await res.json();
                    const serverVer = Number(meta && meta.catalog_version ? meta.catalog_version : 0);
                    if (serverVer > knownServerVersion) knownServerVersion = serverVer;
                    if ((!hasSyncedCatalog() && !catalogFetchCompletedOnce) || (serverVer > 0 && serverVer !== inMemoryCatalogVersion) || (serverVer > 0 && serverVer > localVer)) {
                        if (isAdminUnpublished) {
                            updateSyncStatusUI(
                                'draft',
                                serverVer > localVer
                                    ? `Local draft active (server updated to v${serverVer})`
                                    : 'Local draft saved — click Publish to sync across devices'
                            );
                            return false;
                        }
                        if (hasActiveEditModalOpen()) {
                            deferredServerSync = true;
                            return false;
                        }
                        return await pullLatestStateFromSupabase(true);
                    }
                    recordLastSyncedAt();
                    if (meta && meta.updated_at && hasSyncedCatalog()) {
                        setVersionMeta(serverVer || localVer, meta.updated_at);
                    }
                    updateSyncStatusUI(isAdminUnpublished ? 'draft' : 'synced');
                    return false;
                }
            } catch (e) {}

            // 2. Fallback: check Supabase storage app_data.json HEAD ETag / Last-Modified
            const client = window.supabaseClient || getSupabaseClient();
            if (client) {
                try {
                    const { data: urlData } = client.storage
                        .from('academic-files')
                        .getPublicUrl('published_state/app_data.json');
                    if (urlData && urlData.publicUrl) {
                        const res = await fetch(`${urlData.publicUrl}?t=${Date.now()}`, { method: 'HEAD', cache: 'no-store' });
                        if (res.ok) {
                            const sig = res.headers.get('etag') || res.headers.get('last-modified') || '';
                            if (sig && sig !== lastKnownStateSig) {
                                lastKnownStateSig = sig;
                                if (!isAdminUnpublished) {
                                    if (hasActiveEditModalOpen()) {
                                        deferredServerSync = true;
                                        return false;
                                    }
                                    return await pullLatestStateFromSupabase(true);
                                }
                            }
                            recordLastSyncedAt();
                            updateSyncStatusUI(isAdminUnpublished ? 'draft' : 'synced');
                            return false;
                        }
                    }
                } catch (e) {}
            }

            if (navigator.onLine === false) {
                updateSyncStatusUI('offline');
            } else if (isAdminUnpublished) {
                updateSyncStatusUI('draft');
            } else if (hasSyncedCatalog()) {
                updateSyncStatusUI('error', 'Unable to reach server for updates');
            } else {
                updateSyncStatusUI('error', 'Unable to reach catalog server');
            }
            return false;
        })();

        try {
            return await checkInFlight;
        } finally {
            checkInFlight = null;
        }
    }

    async function handleVersionConflict(conflictJson, retryFn) {
        const serverVer = conflictJson && conflictJson.serverVersion ? conflictJson.serverVersion : 'newer';
        if (conflictJson && conflictJson.serverVersion) {
            knownServerVersion = Math.max(knownServerVersion, Number(conflictJson.serverVersion) || 0);
        }

        const isAdmin = typeof window.checkIsAdmin === 'function' ? window.checkIsAdmin() : authService.isAdmin();
        const hasLocalEdits = isLocalDraftDirty();

        // Read-only / viewer sessions or admins without unpublished local edits must never be interrupted with a conflict modal
        if (!isAdmin || !hasLocalEdits) {
            await pullLatestStateFromSupabase(true);
            return { reloaded: true, silent: true };
        }

        if (conflictPromptInFlight) {
            return conflictPromptInFlight;
        }

        conflictPromptInFlight = (async () => {
            const msg = `Conflict detected: Another admin session published updates (v${serverVer}) while you were editing. Reload the latest server catalog now? (Press Cancel to keep your local edits without reloading.)`;
            const confirmFn = typeof window.customConfirm === 'function'
                ? window.customConfirm
                : (m) => Promise.resolve(window.confirm(m));
            const shouldReload = await confirmFn(msg);
            if (shouldReload) {
                await pullLatestStateFromSupabase(true);
                localStorage.setItem('hasUnpublishedChanges', 'false');
                if (window.catalogDraft && typeof window.catalogDraft.clearPendingCleanup === 'function') {
                    window.catalogDraft.clearPendingCleanup();
                }
                updateUnpublishedBanner();
                if (typeof retryFn === 'function') {
                    return await retryFn();
                }
                return { reloaded: true };
            }
            updateSyncStatusUI('draft', `Conflict: server is at v${serverVer}. Click Publish or reload.`);
            return { reloaded: false };
        })();

        try {
            return await conflictPromptInFlight;
        } finally {
            conflictPromptInFlight = null;
        }
    }

    async function flushPendingStorageCleanup() {
        if (!window.catalogDraft || typeof window.catalogDraft.getPendingCleanup !== 'function') return;
        const pending = window.catalogDraft.getPendingCleanup();
        const hasWork = (pending.files && pending.files.length > 0) ||
            (pending.subjectFolders && pending.subjectFolders.length > 0) ||
            (pending.assignmentIds && pending.assignmentIds.length > 0);
        if (!hasWork) return;

        const token = window.authService ? window.authService.getToken() : localStorage.getItem('enh_auth_token');
        const nextRemaining = { files: [], subjectFolders: [], assignmentIds: [] };

        for (const fileP of (pending.files || [])) {
            try {
                const apiUrl = typeof getApiUrl === 'function' ? getApiUrl('/api/assignments/delete-file') : '/api/assignments/delete-file';
                const res = await fetch(apiUrl, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'Authorization': 'Bearer ' + (token || '')
                    },
                    body: JSON.stringify({ path: fileP })
                });
                if (!res.ok) nextRemaining.files.push(fileP);
            } catch (e) {
                nextRemaining.files.push(fileP);
            }
        }

        for (const sId of (pending.subjectFolders || [])) {
            try {
                await deleteSubjectFolders(sId);
            } catch (e) {
                nextRemaining.subjectFolders.push(sId);
            }
        }

        for (const assId of (pending.assignmentIds || [])) {
            try {
                const apiUrl = typeof getApiUrl === 'function' ? getApiUrl('/api/assignments/delete') : '/api/assignments/delete';
                const res = await fetch(apiUrl, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'Authorization': 'Bearer ' + (token || '')
                    },
                    body: JSON.stringify({ id: assId })
                });
                if (!res.ok && res.status !== 404) nextRemaining.assignmentIds.push(assId);
            } catch (e) {
                nextRemaining.assignmentIds.push(assId);
            }
        }

        if (nextRemaining.files.length === 0 && nextRemaining.subjectFolders.length === 0 && nextRemaining.assignmentIds.length === 0) {
            window.catalogDraft.clearPendingCleanup();
        } else {
            try { localStorage.setItem('enh_pending_storage_deletes', JSON.stringify(nextRemaining)); } catch (e) {}
        }
    }

    async function broadcastUpdate(versionMeta = null, options = {}) {
        if (!options.skipApply) {
            if (versionMeta && versionMeta.catalog) {
                applyPublishedCatalogPayload(
                    versionMeta.catalog,
                    versionMeta.catalog_version,
                    versionMeta.updated_at,
                    versionMeta.updated_by
                );
            } else if (versionMeta && versionMeta.catalog_version) {
                setVersionMeta(versionMeta.catalog_version, versionMeta.updated_at);
            }
        }
        updateSyncStatusUI('synced');
        if (realtimeChannel) {
            try {
                await realtimeChannel.send({
                    type: 'broadcast',
                    event: 'academic_state_updated',
                    payload: {
                        timestamp: Date.now(),
                        catalog_version: versionMeta && versionMeta.catalog_version ? versionMeta.catalog_version : getCatalogVersion(),
                        sender: window.clientId || 'default'
                    }
                });
            } catch (e) {
                console.warn('Broadcast notice error:', e);
            }
        }
    }

    async function apiPost(endpoint, payload = {}, options = {}) {
        if (typeof window.requireAdmin === 'function' && !window.requireAdmin('modify catalog')) {
            return { ok: false, message: 'Admin login required.' };
        }
        const statusState = options.syncState || (endpoint.includes('/publish') ? 'publishing' : 'syncing');
        updateSyncStatusUI(statusState);
        const token = window.authService ? window.authService.getToken() : '';
        const expectedVersion = (options && options.expectedVersion) ? Number(options.expectedVersion) : getCatalogVersion();
        const apiUrl = getApiUrl(endpoint);

        let res;
        try {
            res = await fetch(apiUrl, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': 'Bearer ' + (token || '')
                },
                body: JSON.stringify({
                    ...payload,
                    expectedVersion: expectedVersion > 0 ? expectedVersion : undefined,
                    forceOverwrite: Boolean(options.forceOverwrite)
                })
            });
        } catch (netErr) {
            updateSyncStatusUI(navigator.onLine === false ? 'offline' : 'error', `Publish error: ${netErr.message}`);
            return { ok: false, message: netErr.message || 'Network error' };
        }

        if (res.status === 409) {
            const conflictJson = await res.json().catch(() => ({}));
            const conflictOutcome = await handleVersionConflict(conflictJson);
            return {
                ok: false,
                conflict: true,
                reloaded: Boolean(conflictOutcome && conflictOutcome.reloaded),
                message: conflictJson.message || 'Catalog version conflict'
            };
        }

        const json = await res.json().catch(() => ({}));
        if (!res.ok) {
            const errMsg = json.message || `Request failed (HTTP ${res.status})`;
            updateSyncStatusUI(navigator.onLine === false ? 'offline' : 'error', `Publish error: ${errMsg}`);
            return { ok: false, status: res.status, message: errMsg };
        }

        if (json.catalog) {
            applyPublishedCatalogPayload(json.catalog, json.catalog_version, json.updated_at, json.updated_by);
            await broadcastUpdate(json, { skipApply: true });
        } else if (json.catalog_version) {
            await broadcastUpdate(json);
            await pullLatestStateFromSupabase(true);
        }
        return { ok: true, ...json };
    }

    async function pushAndBroadcastStateChange(options = {}) {
        if (typeof window.requireAdmin === 'function' && !window.requireAdmin('publish changes')) {
            lastPublishError = { message: 'Admin access required to publish changes.' };
            return false;
        }
        if (navigator.onLine === false) {
            lastPublishError = { message: 'You are offline. Draft changes are kept safely locally — retry Publish when online.' };
            localStorage.setItem('hasUnpublishedChanges', 'true');
            updateUnpublishedBanner();
            updateSyncStatusUI('offline');
            return false;
        }
        const rawCatalog = typeof window.getCatalogState === 'function' ? window.getCatalogState() : null;
        if (!rawCatalog) {
            lastPublishError = { message: 'No catalog state loaded to publish.' };
            return false;
        }
        const slimCatalog = typeof window.sanitizeCatalogForPublish === 'function'
            ? window.sanitizeCatalogForPublish(rawCatalog)
            : rawCatalog;

        try {
            const apiRes = await apiPost('/api/catalog/publish', { catalog: slimCatalog }, { ...options, syncState: 'publishing' });
            if (!apiRes || !apiRes.ok) {
                lastPublishError = apiRes || { message: 'Publish failed. Server did not confirm update.' };
                if (apiRes && apiRes.conflict && apiRes.reloaded) {
                    lastPublishError = {
                        ...apiRes,
                        message: 'Reloaded latest catalog from server. Review and click Publish again if you want to re-apply changes.'
                    };
                } else {
                    localStorage.setItem('hasUnpublishedChanges', 'true');
                    updateUnpublishedBanner();
                    updateSyncStatusUI(navigator.onLine === false ? 'offline' : 'error', `Publish failed: ${lastPublishError.message}`);
                }
                return false;
            }
            lastPublishError = null;
            deferredServerSync = false;
            localStorage.setItem('hasUnpublishedChanges', 'false');
            updateUnpublishedBanner();
            updateSyncStatusUI('synced');
            flushPendingStorageCleanup().catch(() => {});
            return true;
        } catch (err) {
            lastPublishError = { message: (err && err.message) || 'Publish failed' };
            localStorage.setItem('hasUnpublishedChanges', 'true');
            updateUnpublishedBanner();
            updateSyncStatusUI(navigator.onLine === false ? 'offline' : 'error', `Publish failed: ${lastPublishError.message}`);
            return false;
        }
    }

    async function cleanOrphansStorage() {
        return true;
    }

    function startPeriodicStatePolling() {
        if (pollingTimerId) return;
        pollingTimerId = setInterval(() => {
            if (document.visibilityState === 'visible' && navigator.onLine !== false) {
                checkForCatalogUpdates();
            }
        }, POLL_INTERVAL_MS);
    }

    function initSupabaseRealtime() {
        const client = window.supabaseClient || getSupabaseClient();
        if (client) {
            try {
                realtimeChannel = client.channel('academic_hub_realtime', {
                    config: { broadcast: { self: false } }
                });

                realtimeChannel.on('broadcast', { event: 'academic_state_updated' }, async (msg) => {
                    const incomingVer = msg && msg.payload ? Number(msg.payload.catalog_version || 0) : 0;
                    const localVer = getCatalogVersion();
                    const isDirty = (typeof window.checkIsAdmin === 'function' ? window.checkIsAdmin() : authService.isAdmin()) && isLocalDraftDirty();
                    if (!incomingVer || incomingVer > localVer) {
                        if (isDirty) {
                            updateSyncStatusUI('draft', `Local draft active (server updated to v${incomingVer || 'newer'})`);
                            return;
                        }
                        if (hasActiveEditModalOpen()) {
                            deferredServerSync = true;
                            return;
                        }
                        await pullLatestStateFromSupabase(true);
                    }
                });

                // Subscribe to Postgres Changes on catalog tables for instant sync even across external DB/API edits
                const handleDbChange = () => {
                    checkForCatalogUpdates(true);
                };
                realtimeChannel
                    .on('postgres_changes', { event: '*', schema: 'public', table: 'branches' }, handleDbChange)
                    .on('postgres_changes', { event: '*', schema: 'public', table: 'semesters' }, handleDbChange)
                    .on('postgres_changes', { event: '*', schema: 'public', table: 'subjects' }, handleDbChange)
                    .on('postgres_changes', { event: '*', schema: 'public', table: 'assignments' }, handleDbChange)
                    .on('postgres_changes', { event: '*', schema: 'public', table: 'catalog_meta' }, handleDbChange);

                realtimeChannel.subscribe();
            } catch (e) {
                console.warn('Realtime channel init warning:', e);
            }
        }

        startPeriodicStatePolling();

        window.addEventListener('focus', () => {
            if (navigator.onLine !== false) {
                checkForCatalogUpdates();
            }
        });

        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'visible' && navigator.onLine !== false) {
                checkForCatalogUpdates();
            }
        });

        window.addEventListener('online', () => {
            if (isLocalDraftDirty()) {
                updateSyncStatusUI('draft', 'Back online — click Publish Draft to sync your local changes');
            } else {
                updateSyncStatusUI('syncing');
                checkForCatalogUpdates(true);
            }
        });

        window.addEventListener('offline', () => {
            updateSyncStatusUI('offline');
        });
    }

    async function deleteSupabaseFolder(folderPath) {
        const client = window.supabaseClient || getSupabaseClient();
        if (!client || !folderPath) return;
        if (typeof window.checkIsAdmin === 'function' && !window.checkIsAdmin()) return;
        try {
            const listAllFiles = async (path) => {
                const { data: items } = await client.storage
                    .from('academic-files')
                    .list(path);
                if (!items || items.length === 0) return [];
                let files = [];
                for (const item of items) {
                    const itemPath = path ? `${path}/${item.name}` : item.name;
                    if (item.id) {
                        files.push(itemPath);
                    } else {
                        const subFiles = await listAllFiles(itemPath);
                        files = files.concat(subFiles);
                    }
                }
                return files;
            };

            const filesToRemove = await listAllFiles(folderPath);
            const token = window.authService ? window.authService.getToken() : localStorage.getItem('enh_auth_token');
            for (const fileP of filesToRemove) {
                try {
                    const apiUrl = typeof getApiUrl === 'function' ? getApiUrl('/api/assignments/delete-file') : '/api/assignments/delete-file';
                    const res = await fetch(apiUrl, {
                        method: 'POST',
                        headers: {
                            'Content-Type': 'application/json',
                            'Authorization': 'Bearer ' + (token || '')
                        },
                        body: JSON.stringify({ path: fileP })
                    });
                    if (!res.ok) {
                        console.warn(`Failed to delete file "${fileP}" via backend (HTTP ${res.status}).`);
                    }
                } catch (e) {
                    console.warn(`Error deleting file "${fileP}":`, e);
                }
            }
        } catch (err) {
            console.error(`Error deleting Supabase folder "${folderPath}":`, err);
        }
    }

    async function createSubjectFolders(subjectId) {
        // Supabase Storage creates path prefixes automatically when PDF/image files are uploaded.
        return Boolean(subjectId);
    }

    async function renameSubjectFolders(oldSubjectId, newSubjectId) {
        if (!oldSubjectId || !newSubjectId || oldSubjectId === newSubjectId) return;
        if (typeof window.checkIsAdmin === 'function' && !window.checkIsAdmin()) return;
        const client = window.supabaseClient || getSupabaseClient();
        const categories = ['notes', 'question_bank', 'assignments'];
        const token = window.authService ? window.authService.getToken() : localStorage.getItem('enh_auth_token');

        for (const cat of categories) {
            const oldPath = `${cat}/${oldSubjectId}`;
            const newPath = `${cat}/${newSubjectId}`;

            if (client && client.storage) {
                try {
                    const { data: items } = await client.storage.from('academic-files').list(oldPath);
                    if (items && items.length > 0) {
                        for (const item of items) {
                            if (item.name) {
                                const fromFile = `${oldPath}/${item.name}`;
                                const toFile = `${newPath}/${item.name}`;
                                try {
                                    const { data: urlData } = client.storage.from('academic-files').getPublicUrl(fromFile);
                                    if (urlData && urlData.publicUrl) {
                                        const fileRes = await fetch(urlData.publicUrl);
                                        if (fileRes.ok) {
                                            const fileBlob = await fileRes.blob();
                                            const formData = new FormData();
                                            formData.append('file', fileBlob, item.name);
                                            formData.append('path', toFile);
                                            const apiUrl = typeof getApiUrl === 'function' ? getApiUrl('/api/assignments/upload') : '/api/assignments/upload';
                                            await fetch(apiUrl, {
                                                method: 'POST',
                                                headers: { 'Authorization': 'Bearer ' + (token || '') },
                                                body: formData
                                            });
                                        }
                                    }
                                } catch (err) {}
                            }
                        }
                    }
                } catch (err) {}
            }

            await deleteSupabaseFolder(oldPath);
        }
        await createSubjectFolders(newSubjectId);
    }

    async function deleteSubjectFolders(subjectId) {
        if (!subjectId) return;
        await deleteSupabaseFolder(`notes/${subjectId}`);
        await deleteSupabaseFolder(`question_bank/${subjectId}`);
        await deleteSupabaseFolder(`assignments/${subjectId}`);
    }

    window.supabaseRealtime = {
        subscribe: function (callback) {
            if (typeof callback === 'function' && !registeredRealtimeCallbacks.includes(callback)) {
                registeredRealtimeCallbacks.push(callback);
            }
        },
        apiPost: apiPost,
        pushAndBroadcast: pushAndBroadcastStateChange,
        broadcastUpdate: broadcastUpdate,
        cleanOrphans: cleanOrphansStorage,
        pullLatest: pullLatestStateFromSupabase,
        checkUpdates: checkForCatalogUpdates,
        flushDeferredSync: flushDeferredSync,
        isLocalDraftDirty: isLocalDraftDirty,
        getCatalogVersion: getCatalogVersion,
        setVersionMeta: setVersionMeta,
        hasSyncedCatalog: hasSyncedCatalog,
        handleVersionConflict: handleVersionConflict,
        updateSyncStatusUI: updateSyncStatusUI,
        getLastPublishError: function () { return lastPublishError; },
        deleteFolder: deleteSupabaseFolder,
        createFolders: createSubjectFolders,
        renameFolders: renameSubjectFolders,
        deleteSubjectFolders: deleteSubjectFolders
    };

    // Initialize once DOM is ready
    document.addEventListener('DOMContentLoaded', async () => {
        if ('serviceWorker' in navigator && navigator.serviceWorker.getRegistrations) {
            const hadController = Boolean(navigator.serviceWorker.controller);
            try {
                const regs = await navigator.serviceWorker.getRegistrations();
                if (regs && regs.length > 0) {
                    await Promise.all(regs.map(r => r.unregister()));
                    if (typeof caches !== 'undefined' && caches.keys) {
                        const cacheNames = await caches.keys();
                        await Promise.all(cacheNames.map(k => caches.delete(k)));
                    }
                    if (hadController && !sessionStorage.getItem('enh_sw_cleaned')) {
                        sessionStorage.setItem('enh_sw_cleaned', '1');
                        window.location.reload();
                        return;
                    }
                }
            } catch (e) {}
        }
        authService.updateHeaderUI();
        const initialState = navigator.onLine === false
            ? 'offline'
            : (isLocalDraftDirty() ? 'draft' : (hasSyncedCatalog() ? 'synced' : 'syncing'));
        updateSyncStatusUI(initialState);
        await authService.verifySession();
        initSupabaseRealtime();
        updateUnpublishedBanner();

        // Sync open tabs sharing the same origin immediately when another tab publishes/updates catalog
        window.addEventListener('storage', (e) => {
            if (!e) return;
            if (e.key === 'enh_catalog_v2_cache' || e.key === CATALOG_VER_KEY || e.key === 'hasUnpublishedChanges') {
                if (typeof window.loadCatalogCache === 'function') {
                    const reloaded = window.loadCatalogCache();
                    if (reloaded && reloaded.catalog_version) {
                        inMemoryCatalogVersion = Number(reloaded.catalog_version) || inMemoryCatalogVersion;
                    }
                }
                updateUnpublishedBanner();
                updateSyncStatusUI(navigator.onLine === false ? 'offline' : (isLocalDraftDirty() ? 'draft' : 'synced'));
                try {
                    window.dispatchEvent(new CustomEvent('academicStateRefreshed', {
                        detail: { catalog_version: getCatalogVersion() }
                    }));
                } catch (err) {}
                registeredRealtimeCallbacks.forEach(cb => {
                    try { cb(); } catch (err) {}
                });
            }
        });

        if (!isLocalDraftDirty()) {
            try {
                await pullLatestStateFromSupabase(false);
            } catch (e) {}
        } else {
            updateSyncStatusUI(navigator.onLine === false ? 'offline' : 'draft');
        }
    });
})();
