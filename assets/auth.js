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

        async login(usernameOrEmail, password, rememberMe = true) {
            const cleanId = String(usernameOrEmail || '').trim();

            if (!cleanId) {
                throw new Error('Please enter your username or email address.');
            }
            if (!password) {
                throw new Error('Please enter your password.');
            }

            const apiUrl = getApiUrl('/api/auth/login');
            let res;
            try {
                res = await fetch(apiUrl, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ username: cleanId, password })
                });
            } catch (err) {
                throw new Error('Authentication server is unavailable. Please try again later.');
            }

            const data = await res.json().catch(() => null);
            if (!res.ok) {
                throw new Error((data && data.message) || 'Invalid username or password.');
            }
            if (data && data.success && data.token && data.user) {
                this.saveSession(data.token, data.user, rememberMe);
                return data;
            }

            throw new Error('Invalid username or password.');
        }

        async register(username, password, name, email, confirmPassword) {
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

            const apiUrl = getApiUrl('/api/auth/register');
            let res;
            try {
                res = await fetch(apiUrl, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        username: cleanUname,
                        password,
                        confirmPassword,
                        name: cleanName,
                        email: cleanEmail
                    })
                });
            } catch (err) {
                throw new Error('Registration server is unavailable. Please try again later.');
            }

            const data = await res.json().catch(() => null);
            if (!res.ok) {
                throw new Error((data && data.message) || 'Failed to register user account.');
            }
            if (data && data.success && data.token && data.user) {
                this.saveSession(data.token, data.user);
                return data;
            }

            throw new Error('Failed to register user account.');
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

        showToast(message) {
            const toast = document.getElementById('toast');
            const toastMessage = document.getElementById('toastMessage');
            if (toast && message) {
                if (toastMessage) {
                    toastMessage.textContent = message;
                }
                toast.classList.add('show');
                clearTimeout(this._toastTimer);
                this._toastTimer = setTimeout(() => {
                    toast.classList.remove('show');
                }, 3200);
            } else if (typeof window.showToast === 'function' && message) {
                window.showToast(message);
            }
        }

        updateHeaderUI() {
            const user = this.getUser();
            const token = this.getToken();
            const adminToggleBtn = document.getElementById('adminToggleBtn');

            localStorage.removeItem('isAdminMode');

            if (adminToggleBtn) {
                if (token && user && user.username) {
                    adminToggleBtn.classList.add('active');
                    adminToggleBtn.innerHTML = `<i class="fa-solid fa-user-check"></i> <span id="adminBtnText">${escapeHTML(user.username)}</span>`;
                    adminToggleBtn.title = `Signed in as ${user.username}. Click for account / logout.`;
                    adminToggleBtn.setAttribute('aria-label', `Signed in as ${user.username}. Click to log out`);
                } else {
                    adminToggleBtn.classList.remove('active');
                    adminToggleBtn.innerHTML = `<i class="fa-solid fa-right-to-bracket"></i> <span id="adminBtnText">Login / Register</span>`;
                    adminToggleBtn.title = 'Click to login or create a student account';
                    adminToggleBtn.setAttribute('aria-label', 'Login or Register');
                }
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
    const CATALOG_SYNCED_KEY = 'enh_has_synced_catalog';
    const POLL_INTERVAL_MS = 8000;

    let pollingTimerId = null;
    let checkInFlight = null;
    let pullInFlight = null;
    let lastCheckAt = 0;
    let currentSyncState = navigator.onLine === false ? 'offline' : 'syncing';
    let lastKnownStateSig = '';

    function getCatalogVersion() {
        const val = parseInt(localStorage.getItem(CATALOG_VER_KEY) || '0', 10);
        return Number.isFinite(val) && val > 0 ? val : 0;
    }

    function setVersionMeta(version, updatedAt) {
        const ver = parseInt(version, 10);
        if (Number.isFinite(ver) && ver > 0) {
            localStorage.setItem(CATALOG_VER_KEY, String(ver));
        }
        if (updatedAt) {
            localStorage.setItem(CATALOG_TIME_KEY, String(updatedAt));
        }
        localStorage.setItem(CATALOG_SYNCED_KEY, 'true');
    }

    function hasSyncedCatalog() {
        return localStorage.getItem(CATALOG_SYNCED_KEY) === 'true';
    }

    function formatShortTime(isoOrMs) {
        try {
            const d = isoOrMs ? new Date(isoOrMs) : new Date();
            if (isNaN(d.getTime())) return '';
            return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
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
        currentSyncState = state;
        const pill = ensureSyncPillElement();
        if (!pill) return;

        const ver = getCatalogVersion();
        const savedAt = localStorage.getItem(CATALOG_TIME_KEY);
        const timeStr = formatShortTime(savedAt || Date.now());
        pill.classList.remove('syncing', 'synced', 'offline', 'error');

        if (state === 'syncing') {
            pill.classList.add('syncing');
            pill.innerHTML = '<i class="fa-solid fa-rotate fa-spin" aria-hidden="true"></i> <span>Syncing...</span>';
            pill.title = 'Checking for latest catalog updates...';
        } else if (state === 'offline') {
            pill.classList.add('offline');
            pill.innerHTML = '<i class="fa-solid fa-wifi" aria-hidden="true"></i> <span>Offline • Cached</span>';
            pill.title = savedAt ? `Offline — showing last synced catalog (${timeStr})` : 'Offline — showing cached data';
        } else if (state === 'error') {
            pill.classList.add('error');
            pill.innerHTML = '<i class="fa-solid fa-cloud-exclamation" aria-hidden="true"></i> <span>Sync paused</span>';
            pill.title = detailText || 'Unable to reach server; showing cached data.';
        } else {
            pill.classList.add('synced');
            pill.innerHTML = `<i class="fa-solid fa-circle-check" aria-hidden="true"></i> <span>Synced • ${escapeHTML(timeStr || 'Now')}</span>`;
            pill.title = `Catalog v${ver || 1}${savedAt ? ` • Updated ${formatShortTime(savedAt)}` : ''}`;
        }
    }

    // Unpublished changes banner/indicator helper
    function updateUnpublishedBanner() {
        const hasUnpublished = localStorage.getItem('hasUnpublishedChanges') === 'true';
        const targets = [document.getElementById('publishStateBtn'), document.getElementById('publishBtn')].filter(Boolean);
        
        targets.forEach(btn => {
            let badge = btn.parentElement ? btn.parentElement.querySelector('.unpublished-banner-badge') : null;
            if (hasUnpublished) {
                if (!badge) {
                    badge = document.createElement('span');
                    badge.className = 'unpublished-banner-badge';
                    badge.style.cssText = 'background: #f59e0b; color: #ffffff; padding: 4px 10px; border-radius: 6px; font-size: 0.8rem; font-weight: 600; display: inline-flex; align-items: center; gap: 5px; margin-right: 6px; box-shadow: 0 1px 3px rgba(0,0,0,0.2);';
                    badge.innerHTML = '<i class="fa-solid fa-triangle-exclamation"></i><span>Unpublished changes</span>';
                    btn.parentNode.insertBefore(badge, btn);
                } else {
                    badge.style.display = 'inline-flex';
                }
            } else if (badge) {
                badge.style.display = 'none';
            }
        });

        document.querySelectorAll('.unpublished-banner-badge').forEach(badge => {
            badge.style.display = hasUnpublished ? 'inline-flex' : 'none';
        });
    }
    window.updateUnpublishedBanner = updateUnpublishedBanner;

    window.markUnpublishedChanges = function () {
        localStorage.setItem('hasUnpublishedChanges', 'true');
        updateUnpublishedBanner();
    };

    function applyPublishedCatalogPayload(publishedData, serverVersion, serverUpdatedAt) {
        if (!publishedData || typeof publishedData !== 'object') return false;

        window.lastCloudSyncTime = Date.now();
        const syncPrefixes = [
            'doc_upload_',
            'custom_items_',
            'modified_items_',
            'modified_units_',
            'deleted_units_',
            'custom_assignments_',
            'deleted_keys_',
            'custom_subjects_',
            'modified_subjects_',
            'deleted_subjects_',
            'custom_branches_',
            'modified_branches_',
            'deleted_branches_'
        ];

        // 1. Purge existing local sync keys so server snapshot is authoritative
        const allKeys = Object.keys(localStorage);
        allKeys.forEach(k => {
            if (syncPrefixes.some(p => k.startsWith(p))) {
                localStorage.removeItem(k);
            }
        });

        // 2. Apply authoritative server keys
        for (const key in publishedData) {
            if (syncPrefixes.some(p => key.startsWith(p))) {
                if (publishedData[key] !== null && publishedData[key] !== undefined) {
                    localStorage.setItem(key, publishedData[key]);
                }
            }
        }

        // 3. Authoritative deleted_subjects_list & deleted_keys_global
        let cloudDeletedSubjects = [];
        try {
            cloudDeletedSubjects = JSON.parse(publishedData['deleted_subjects_list'] || '[]');
        } catch (e) {}

        localStorage.setItem('deleted_subjects_list', JSON.stringify(cloudDeletedSubjects));
        sessionStorage.setItem('deleted_subjects_list', JSON.stringify(cloudDeletedSubjects));
        localStorage.setItem('enh_permanent_deleted_subjects', JSON.stringify(cloudDeletedSubjects));

        let cloudDeletedKeys = [];
        try {
            cloudDeletedKeys = JSON.parse(publishedData['deleted_keys_global'] || '[]');
        } catch (e) {}
        cloudDeletedKeys.forEach(delKey => localStorage.removeItem(delKey));

        // 4. Record authoritative version & timestamps
        const resolvedVer = Number(serverVersion || publishedData.__catalog_version || getCatalogVersion() || 1);
        const resolvedUpdated = serverUpdatedAt || publishedData.__updated_at || new Date().toISOString();
        setVersionMeta(resolvedVer, resolvedUpdated);

        localStorage.setItem('hasUnpublishedChanges', 'false');
        updateUnpublishedBanner();

        if (typeof window.loadCustomSubjectsIntoData === 'function') {
            window.loadCustomSubjectsIntoData();
        }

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
            const isAdminUser = typeof checkIsAdmin === 'function' ? checkIsAdmin() : false;

            if (!isAdminUser) {
                localStorage.setItem('hasUnpublishedChanges', 'false');
                updateUnpublishedBanner();
            } else if (!force && localStorage.getItem('hasUnpublishedChanges') === 'true') {
                return false;
            }

            updateSyncStatusUI('syncing');

            const localVer = getCatalogVersion();
            let publishedData = null;
            let resolvedVer = localVer;
            let resolvedUpdatedAt = null;
            let reachedSource = false;

            // 1. Primary authoritative backend API (no-store + ?sinceVersion=)
            try {
                const apiUrl = getApiUrl(`/api/catalog?sinceVersion=${force ? 0 : localVer}&v=${localVer || 0}&t=${Date.now()}`);
                const controller = new AbortController();
                const timeoutId = setTimeout(() => controller.abort(), 4500);
                const res = await fetch(apiUrl, {
                    method: 'GET',
                    cache: 'no-store',
                    signal: controller.signal
                });
                clearTimeout(timeoutId);

                if (res.status === 304) {
                    reachedSource = true;
                    localStorage.setItem(CATALOG_SYNCED_KEY, 'true');
                    updateSyncStatusUI('synced');
                    return false;
                }
                if (res.ok) {
                    reachedSource = true;
                    const json = await res.json();
                    if (json && json.unchanged) {
                        setVersionMeta(json.catalog_version || localVer, json.updated_at);
                        updateSyncStatusUI('synced');
                        return false;
                    }
                    if (json && json.data && typeof json.data === 'object' && Object.keys(json.data).length > 0) {
                        publishedData = json.data;
                        resolvedVer = json.catalog_version || json.data.__catalog_version || localVer || 1;
                        resolvedUpdatedAt = json.updated_at || json.data.__updated_at;
                    }
                }
            } catch (apiErr) {
                // Backend might be sleeping or offline; fall back cleanly to Supabase direct read
            }

            // 2. Fallback to Supabase Storage (cache-busted public CDN + Storage API download)
            if (!publishedData) {
                const client = window.supabaseClient || getSupabaseClient();
                if (client) {
                    const fetchViaPublicUrl = async () => {
                        try {
                            const { data: urlData } = client.storage
                                .from('academic-files')
                                .getPublicUrl('published_state/app_data.json');
                            if (urlData && urlData.publicUrl) {
                                const controller = new AbortController();
                                const timeoutId = setTimeout(() => controller.abort(), 3500);
                                const res = await fetch(`${urlData.publicUrl}?v=${localVer || 0}&t=${Date.now()}`, {
                                    cache: 'no-store',
                                    signal: controller.signal
                                });
                                clearTimeout(timeoutId);
                                if (res.ok) return await res.json();
                            }
                        } catch (e) {}
                        return null;
                    };

                    const fetchViaStorageApi = async () => {
                        try {
                            const { data: blobData, error: downloadErr } = await client.storage
                                .from('academic-files')
                                .download(`published_state/app_data.json?t=${Date.now()}`);
                            if (!downloadErr && blobData) {
                                const text = await blobData.text();
                                return JSON.parse(text);
                            }
                        } catch (e) {}
                        return null;
                    };

                    try {
                        const results = await Promise.allSettled([fetchViaPublicUrl(), fetchViaStorageApi()]);
                        for (const r of results) {
                            if (r.status === 'fulfilled' && r.value && typeof r.value === 'object') {
                                reachedSource = true;
                                publishedData = r.value;
                                resolvedVer = r.value.__catalog_version || localVer || 1;
                                resolvedUpdatedAt = r.value.__updated_at || null;
                                break;
                            }
                        }
                    } catch (e) {}
                }
            }

            if (publishedData) {
                return applyPublishedCatalogPayload(publishedData, resolvedVer, resolvedUpdatedAt);
            }

            if (reachedSource) {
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

    async function checkForCatalogUpdates(force = false) {
        if (navigator.onLine === false) {
            updateSyncStatusUI('offline');
            return false;
        }
        const now = Date.now();
        if (!force && now - lastCheckAt < 1500) return false;
        if (checkInFlight) return checkInFlight;

        lastCheckAt = now;
        const localVer = getCatalogVersion();
        const isAdminUnpublished = (typeof checkIsAdmin === 'function' && checkIsAdmin()) && localStorage.getItem('hasUnpublishedChanges') === 'true';

        checkInFlight = (async () => {
            try {
                // 1. Lightweight /api/catalog/version check (no-store + ?t=)
                const apiUrl = getApiUrl(`/api/catalog/version?v=${localVer}&t=${Date.now()}`);
                const controller = new AbortController();
                const timeoutId = setTimeout(() => controller.abort(), 3500);
                const res = await fetch(apiUrl, {
                    method: 'GET',
                    cache: 'no-store',
                    signal: controller.signal
                });
                clearTimeout(timeoutId);

                if (res.ok) {
                    const meta = await res.json();
                    const serverVer = Number(meta && meta.catalog_version ? meta.catalog_version : 0);
                    if (serverVer > 0 && serverVer > localVer) {
                        if (isAdminUnpublished) {
                            updateSyncStatusUI('error', `Newer catalog v${serverVer} available on server`);
                            return false;
                        }
                        return await pullLatestStateFromSupabase(true);
                    }
                    if (!hasSyncedCatalog()) {
                        return await pullLatestStateFromSupabase(true);
                    }
                    if (meta && meta.updated_at) {
                        setVersionMeta(serverVer || localVer, meta.updated_at);
                    }
                    updateSyncStatusUI('synced');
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
                                    return await pullLatestStateFromSupabase(true);
                                }
                            }
                            updateSyncStatusUI('synced');
                            return false;
                        }
                    }
                } catch (e) {}
            }

            if (navigator.onLine === false) {
                updateSyncStatusUI('offline');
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
        const msg = `Conflict detected: Another admin session published updates (v${serverVer}) while you were editing. Reload the latest server catalog now? (Press Cancel to keep reviewing your local edits.)`;
        const confirmFn = typeof window.customConfirm === 'function'
            ? window.customConfirm
            : (m) => Promise.resolve(window.confirm(m));
        const shouldReload = await confirmFn(msg);
        if (shouldReload) {
            await pullLatestStateFromSupabase(true);
            if (typeof retryFn === 'function') {
                return await retryFn();
            }
            return false;
        }
        updateSyncStatusUI('error', `Conflict: server is at v${serverVer}`);
        return false;
    }

    async function broadcastUpdate(versionMeta = null) {
        if (versionMeta && versionMeta.catalog_version) {
            setVersionMeta(versionMeta.catalog_version, versionMeta.updated_at);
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

    async function pushAndBroadcastStateChange(options = {}) {
        if (typeof window.requireAdmin === 'function' && !window.requireAdmin('publish changes')) {
            console.warn('[Publish State] Blocked: User is not an authenticated admin.');
            return false;
        }
        window.lastLocalSaveTime = Date.now();
        updateSyncStatusUI('syncing');

        const exportData = {};
        for (let i = 0; i < localStorage.length; i++) {
            const key = localStorage.key(i);
            if (
                key.startsWith('doc_upload_') ||
                key.startsWith('custom_items_') ||
                key.startsWith('modified_items_') ||
                key.startsWith('modified_units_') ||
                key.startsWith('deleted_units_') ||
                key.startsWith('custom_assignments_') ||
                key.startsWith('deleted_keys_') ||
                key.startsWith('custom_subjects_') ||
                key.startsWith('modified_subjects_') ||
                key.startsWith('deleted_subjects_') ||
                key.startsWith('custom_branches_') ||
                key.startsWith('modified_branches_') ||
                key.startsWith('deleted_branches_')
            ) {
                exportData[key] = localStorage.getItem(key);
            }
        }

        const expectedVersion = getCatalogVersion();
        let publishSuccess = false;
        let publishedMeta = null;

        try {
            const token = window.authService ? window.authService.getToken() : localStorage.getItem('enh_auth_token');
            const apiUrl = typeof getApiUrl === 'function' ? getApiUrl('/api/assignments/publish-state') : '/api/assignments/publish-state';
            const res = await fetch(apiUrl, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': 'Bearer ' + (token || '')
                },
                body: JSON.stringify({
                    data: exportData,
                    expectedVersion: expectedVersion > 0 ? expectedVersion : undefined,
                    forceOverwrite: Boolean(options.forceOverwrite)
                })
            });

            if (res.status === 409) {
                const errJson = await res.json().catch(() => ({}));
                await handleVersionConflict(errJson);
                return false;
            }

            if (res.ok) {
                publishSuccess = true;
                publishedMeta = await res.json().catch(() => null);
                if (publishedMeta && publishedMeta.catalog_version) {
                    setVersionMeta(publishedMeta.catalog_version, publishedMeta.updated_at);
                }
            } else {
                const errJson = await res.json().catch(() => ({ message: 'Publish failed' }));
                console.warn(`[Publish State] Server returned HTTP ${res.status}:`, errJson.message);
                if (typeof showToast === 'function') {
                    showToast(errJson.message || `Publish failed (HTTP ${res.status})`, true);
                }
            }
        } catch (backendErr) {
            console.warn('[Publish State] Network error:', backendErr);
        }

        if (!publishSuccess) {
            updateSyncStatusUI(navigator.onLine === false ? 'offline' : 'error');
            console.warn('[Publish State] Cloud sync could not be completed.');
            if (typeof showToast === 'function') {
                showToast('Cloud sync failed: Changes saved locally only. Please check connection.', true);
            }
            return false;
        }

        await broadcastUpdate(publishedMeta);
        localStorage.setItem('hasUnpublishedChanges', 'false');
        updateUnpublishedBanner();
        return true;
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
                    if (!incomingVer || incomingVer > localVer) {
                        await pullLatestStateFromSupabase(true);
                    }
                });

                // Subscribe to Postgres Changes on catalog tables for instant sync even across external DB/API edits
                const handleDbChange = () => {
                    checkForCatalogUpdates(true);
                };
                realtimeChannel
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
            updateSyncStatusUI('syncing');
            checkForCatalogUpdates(true);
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
        pushAndBroadcast: pushAndBroadcastStateChange,
        broadcastUpdate: broadcastUpdate,
        cleanOrphans: cleanOrphansStorage,
        pullLatest: pullLatestStateFromSupabase,
        checkUpdates: checkForCatalogUpdates,
        getCatalogVersion: getCatalogVersion,
        setVersionMeta: setVersionMeta,
        hasSyncedCatalog: hasSyncedCatalog,
        handleVersionConflict: handleVersionConflict,
        updateSyncStatusUI: updateSyncStatusUI,
        deleteFolder: deleteSupabaseFolder,
        createFolders: createSubjectFolders,
        renameFolders: renameSubjectFolders,
        deleteSubjectFolders: deleteSubjectFolders
    };

    // Initialize once DOM is ready
    document.addEventListener('DOMContentLoaded', async () => {
        authService.updateHeaderUI();
        updateSyncStatusUI(navigator.onLine === false ? 'offline' : (hasSyncedCatalog() ? 'syncing' : 'syncing'));
        await authService.verifySession();
        initSupabaseRealtime();
        updateUnpublishedBanner();

        if (localStorage.getItem('hasUnpublishedChanges') !== 'true') {
            try {
                await pullLatestStateFromSupabase(false);
            } catch (e) {}
        }
    });
})();
