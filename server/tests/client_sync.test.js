'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function loadFrontendSyncSandbox(fetchImpl, confirmImpl) {
    const store = new Map();
    const localStorageMock = {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(String(k), String(v)),
        removeItem: (k) => store.delete(String(k))
    };
    const sessionMock = new Map();
    const sessionStorageMock = {
        getItem: (k) => (sessionMock.has(k) ? sessionMock.get(k) : null),
        setItem: (k, v) => sessionMock.set(String(k), String(v)),
        removeItem: (k) => sessionMock.delete(String(k))
    };

    const windowObj = {
        location: { hostname: 'localhost', pathname: '/login/index.html', origin: 'http://localhost:4173' },
        navigator: { onLine: true },
        localStorage: localStorageMock,
        sessionStorage: sessionStorageMock,
        addEventListener: () => {},
        dispatchEvent: () => {},
        CustomEvent: function CustomEvent(type, init) { this.type = type; this.detail = init && init.detail; },
        API_BASE_URL: 'http://localhost:5000',
        getApiUrl: (ep) => `http://localhost:5000${ep.startsWith('/') ? ep : '/' + ep}`,
        customConfirm: confirmImpl || (async () => false),
        showToast: () => {},
        checkIsAdmin: () => true,
        requireAdmin: () => true
    };
    windowObj.window = windowObj;

    const sandbox = {
        window: windowObj,
        document: {
            readyState: 'loading',
            visibilityState: 'visible',
            addEventListener: () => {},
            querySelector: () => null,
            querySelectorAll: () => [],
            getElementById: () => null,
            createElement: () => ({ style: {}, classList: { add() {}, remove() {}, toggle() {} }, setAttribute() {}, querySelectorAll() { return []; } })
        },
        localStorage: localStorageMock,
        sessionStorage: sessionStorageMock,
        navigator: windowObj.navigator,
        fetch: fetchImpl,
        AbortController: globalThis.AbortController,
        CustomEvent: windowObj.CustomEvent,
        setTimeout,
        clearTimeout,
        setInterval: () => 1,
        clearInterval: () => {},
        console
    };
    vm.createContext(sandbox);

    const dataCode = fs.readFileSync(path.join(__dirname, '../../assets/data.js'), 'utf8');
    const authCode = fs.readFileSync(path.join(__dirname, '../../assets/auth.js'), 'utf8');
    vm.runInContext(dataCode, sandbox, { filename: 'assets/data.js' });
    vm.runInContext(authCode, sandbox, { filename: 'assets/auth.js' });

    if (confirmImpl) {
        windowObj.customConfirm = confirmImpl;
    }
    windowObj.authService.getToken = () => 'fake.admin.jwt';
    windowObj.authService.isAdmin = () => true;
    return { window: windowObj, localStorage: localStorageMock };
}

test('pushAndBroadcast returns false and preserves unpublished flag on HTTP 413 / failure', async () => {
    const fetchMock = async (url) => {
        if (url.includes('/api/catalog/publish')) {
            return {
                ok: false,
                status: 413,
                json: async () => ({ success: false, code: 'PAYLOAD_TOO_LARGE', message: 'Payload too large (413)' })
            };
        }
        return { ok: true, status: 200, json: async () => ({}) };
    };
    const { window, localStorage } = loadFrontendSyncSandbox(fetchMock);
    window.setCatalogState({
        schema_version: 2,
        catalog_version: 11,
        branches: [{ code: 'AI___DS', name: 'AI & DS', order: 1 }],
        subjects: [{ id: 'dsa', code: 'CE25PCC-202', title: 'Data Structure [DS]', branches: ['AI___DS'] }]
    });
    window.markUnpublishedChanges();
    assert.equal(localStorage.getItem('hasUnpublishedChanges'), 'true');

    const ok = await window.supabaseRealtime.pushAndBroadcast();
    assert.equal(ok, false);
    assert.equal(localStorage.getItem('hasUnpublishedChanges'), 'true');
    assert.match(window.supabaseRealtime.getLastPublishError().message, /413|too large/i);
});

test('Conflict 409 Cancel preserves local edits; Yes reloads latest without claiming published', async () => {
    let confirmAnswer = false;
    let postedBodies = [];
    const serverV12 = {
        schema_version: 2,
        catalog_version: 12,
        updated_at: '2026-12-11T08:00:00Z',
        branches: [{ code: 'AIDS', name: 'AI & DS', order: 1 }],
        semesters: [{ id: 'Semester 2', name: 'Semester 2', order: 1 }],
        subjects: [{ id: 'dsa', title: 'Server Updated Title v12', branches: ['AIDS'] }]
    };

    const fetchMock = async (url, init) => {
        if (url.includes('/api/catalog/publish')) {
            postedBodies.push(JSON.parse(init.body));
            return {
                ok: false,
                status: 409,
                json: async () => ({ success: false, code: 'VERSION_CONFLICT', serverVersion: 12, message: 'Server is at v12' })
            };
        }
        if (url.includes('/api/catalog?')) {
            return {
                ok: true,
                status: 200,
                json: async () => ({ success: true, catalog_version: 12, catalog: serverV12 })
            };
        }
        return { ok: true, status: 200, json: async () => ({}) };
    };

    const { window, localStorage } = loadFrontendSyncSandbox(fetchMock, async () => confirmAnswer);
    window.setCatalogState({
        schema_version: 2,
        catalog_version: 11,
        branches: [{ code: 'AIDS', name: 'AI & DS', order: 1 }],
        subjects: [{ id: 'dsa', title: 'My Local Unsaved Edit', branches: ['AIDS'], chapters: [{ id: 'u1', title: 'Unit 1', files: { notes: { name: 'n.pdf', url: 'https://cdn/n.pdf', data: 'data:application/pdf;base64,AAA' } } }] }]
    });
    window.supabaseRealtime.setVersionMeta(11, '2026-12-11T07:00:00Z');
    window.markUnpublishedChanges();

    // 1) Press Cancel on 409 conflict -> local edit + unpublished flag preserved
    confirmAnswer = false;
    const cancelResult = await window.supabaseRealtime.pushAndBroadcast();
    assert.equal(cancelResult, false);
    assert.equal(localStorage.getItem('hasUnpublishedChanges'), 'true');
    assert.equal(window.getCatalogState().subjects[0].title, 'My Local Unsaved Edit');
    // Also verify sanitizeCatalogForPublish stripped base64 `data` from the publish payload
    assert.equal(postedBodies[0].catalog.subjects[0].chapters[0].files.notes.data, undefined);

    // 2) Press Yes on 409 conflict -> reloads v12 cleanly, clears flag, does NOT falsely return true
    confirmAnswer = true;
    const reloadResult = await window.supabaseRealtime.pushAndBroadcast();
    assert.equal(reloadResult, false);
    assert.equal(window.supabaseRealtime.getLastPublishError().reloaded, true);
    assert.equal(window.getCatalogState().catalog_version, 12);
    assert.equal(window.getCatalogState().subjects[0].title, 'Server Updated Title v12');
    assert.equal(localStorage.getItem('hasUnpublishedChanges'), 'false');
});

test('pullLatest never downgrades hydrated v11 catalog to stale v4 fallback on API timeout', async () => {
    const staleV4AppData = {
        deleted_branches_list: JSON.stringify(['CSE', 'IT', 'ECE', 'AIDS']),
        custom_subjects_list: JSON.stringify([{ id: 'dsa', title: 'Data Stracture [DS]', branches: ['ALL'] }]),
        __catalog_version: 4
    };

    const fetchMock = async (url) => {
        if (url.includes('/api/catalog?')) {
            throw new Error('AbortError');
        }
        if (url.includes('app_data.json') || url.includes('catalog.json')) {
            return {
                ok: true,
                status: 200,
                json: async () => (url.includes('app_data.json') ? staleV4AppData : { schema_version: 2, catalog_version: 4, subjects: [{ id: 'dsa', title: 'Old Catalog v4' }] })
            };
        }
        return { ok: false, status: 500, json: async () => ({}) };
    };

    const { window } = loadFrontendSyncSandbox(fetchMock);
    window.window.supabaseClient = {
        storage: {
            from: () => ({
                getPublicUrl: (p) => ({ data: { publicUrl: `https://example.supabase.co/storage/v1/object/public/academic-files/${p}` } })
            })
        }
    };

    window.setCatalogState({
        schema_version: 2,
        catalog_version: 11,
        branches: [{ code: 'CE', name: 'CE' }, { code: 'AIDS', name: 'AI & DS' }],
        subjects: [{ id: 'dsa', title: 'Data Structure [DS]', branches: ['CE', 'AIDS'] }]
    });
    window.supabaseRealtime.setVersionMeta(11, '2026-12-11T07:16:07Z');

    await window.supabaseRealtime.pullLatest(true);
    // Must stay on v11 Data Structure [DS], NEVER revert to v4!
    assert.equal(window.getCatalogState().catalog_version, 11);
    assert.equal(window.getCatalogState().subjects[0].title, 'Data Structure [DS]');
});

test('Read-only or clean viewer session silently refreshes on 409 without showing conflict dialog', async () => {
    let confirmDialogCount = 0;
    const serverV14 = {
        schema_version: 2,
        catalog_version: 14,
        branches: [{ code: 'CE', name: 'CE' }],
        subjects: [{ id: 'os', title: 'Operating System and Administration [OS]' }]
    };
    const fetchMock = async (url) => {
        if (url.includes('/api/catalog/subjects')) {
            return {
                ok: false,
                status: 409,
                json: async () => ({ success: false, code: 'VERSION_CONFLICT', serverVersion: 14 })
            };
        }
        if (url.includes('/api/catalog?')) {
            return {
                ok: true,
                status: 200,
                json: async () => ({ success: true, catalog_version: 14, catalog: serverV14 })
            };
        }
        return { ok: true, status: 200, json: async () => ({}) };
    };

    const { window, localStorage } = loadFrontendSyncSandbox(fetchMock, async () => {
        confirmDialogCount += 1;
        return false;
    });
    // Non-admin or clean viewer (no hasUnpublishedChanges)
    window.checkIsAdmin = () => false;
    window.authService.isAdmin = () => false;
    window.setCatalogState({ schema_version: 2, catalog_version: 12, subjects: [{ id: 'os', title: 'Old OS' }] });
    assert.equal(localStorage.getItem('hasUnpublishedChanges'), null);

    await window.supabaseRealtime.handleVersionConflict({ serverVersion: 14 });
    assert.equal(confirmDialogCount, 0);
    assert.equal(window.getCatalogState().catalog_version, 14);
    assert.equal(window.getCatalogState().subjects[0].title, 'Operating System and Administration [OS]');
});

test('catalogDraft saves locally without network publish, survives poll, retries offline publish cleanly', async () => {
    let publishCalls = 0;
    let shouldFailPublish = true;
    const deletedFiles = [];
    const pillEl = {
        id: 'catalogSyncStatus',
        className: 'catalog-sync-pill',
        innerHTML: '',
        title: '',
        classes: new Set(),
        classList: {
            add(...cls) { cls.forEach(c => pillEl.classes.add(c)); },
            remove(...cls) { cls.forEach(c => pillEl.classes.delete(c)); },
            toggle(c, force) { force ? pillEl.classes.add(c) : pillEl.classes.delete(c); }
        },
        setAttribute() {}
    };

    const fetchMock = async (url, init) => {
        if (url.includes('/api/catalog/publish')) {
            publishCalls += 1;
            if (shouldFailPublish) {
                throw new Error('Network unreachable');
            }
            const body = JSON.parse(init.body);
            return {
                ok: true,
                status: 200,
                json: async () => ({
                    success: true,
                    catalog_version: 21,
                    updated_at: '2026-12-13T10:00:00Z',
                    updated_by: 'admin',
                    catalog: { ...body.catalog, catalog_version: 21, updated_at: '2026-12-13T10:00:00Z' }
                })
            };
        }
        if (url.includes('/api/catalog/version')) {
            return { ok: true, status: 200, json: async () => ({ success: true, catalog_version: 20 }) };
        }
        if (url.includes('/api/assignments/delete-file')) {
            deletedFiles.push(JSON.parse(init.body).path);
            return { ok: true, status: 200, json: async () => ({ success: true }) };
        }
        return { ok: true, status: 200, json: async () => ({}) };
    };

    const { window, localStorage } = loadFrontendSyncSandbox(fetchMock);
    // Wire sync pill lookup
    const realGetById = vm.runInNewContext ? null : null;
    void realGetById;

    window.setCatalogState({
        schema_version: 2,
        catalog_version: 19,
        branches: [{ code: 'CE', name: 'CE', order: 1 }],
        semesters: [{ id: 'Semester 2', name: 'Semester 2', order: 1 }],
        subjects: [
            {
                id: 'dsa',
                code: 'CE25PCC-202',
                title: 'Data Structure [DS]',
                branches: ['CE'],
                semester: 'Semester 2',
                chapters: [
                    { id: 'u1', title: 'Unit 1: Intro', order: 1, files: { notes: { name: 'n1.pdf', url: 'https://x.supabase.co/storage/v1/object/public/academic-files/notes/dsa/u1/n1.pdf' } } },
                    { id: 'u2', title: 'Unit 2: Trees', order: 2 }
                ]
            }
        ]
    });
    window.supabaseRealtime.setVersionMeta(19, '2026-12-13T09:00:00Z');

    // 1. Local draft edits: title edit + chapter reorder + file removal (0 publish network calls)
    const t0 = performance.now();
    const resSubj = window.catalogDraft.saveSubject({ id: 'dsa', title: 'Data Structures & Algorithms [DSA]' }, 'dsa');
    const resReord = window.catalogDraft.reorderChapters({ subjectId: 'dsa', resourceType: 'notes', orderedIds: ['u2', 'u1'] });
    const resRmFile = window.catalogDraft.removeChapterFile({ subjectId: 'dsa', resourceType: 'notes', chapterId: 'u1', view: 'notes' });
    const draftElapsedMs = performance.now() - t0;

    assert.equal(resSubj.ok, true);
    assert.equal(resReord.ok, true);
    assert.equal(resRmFile.ok, true);
    assert.ok(draftElapsedMs < 100, `Expected <100ms draft mutations, got ${draftElapsedMs}ms`);
    assert.equal(publishCalls, 0);
    assert.equal(deletedFiles.length, 0);
    assert.equal(localStorage.getItem('hasUnpublishedChanges'), 'true');
    assert.equal(window.getCatalogState().subjects[0].title, 'Data Structures & Algorithms [DSA]');
    assert.equal(window.getCatalogState().subjects[0].chapters[0].id, 'u2');

    // 2. Background poll at v20 must NOT overwrite local draft
    await window.supabaseRealtime.checkUpdates(true);
    assert.equal(window.getCatalogState().subjects[0].title, 'Data Structures & Algorithms [DSA]');
    assert.equal(localStorage.getItem('hasUnpublishedChanges'), 'true');

    // 3. Offline / failed publish keeps draft intact
    window.navigator.onLine = false;
    const offlineOk = await window.supabaseRealtime.pushAndBroadcast();
    assert.equal(offlineOk, false);
    assert.equal(publishCalls, 0);
    assert.equal(localStorage.getItem('hasUnpublishedChanges'), 'true');

    window.navigator.onLine = true;
    const errOk = await window.supabaseRealtime.pushAndBroadcast();
    assert.equal(errOk, false);
    assert.equal(publishCalls, 1);
    assert.equal(localStorage.getItem('hasUnpublishedChanges'), 'true');
    assert.equal(deletedFiles.length, 0);

    // 4. Retry publish when server succeeds -> clears draft, bumps version, flushes deleted storage file
    shouldFailPublish = false;
    const pubOk = await window.supabaseRealtime.pushAndBroadcast();
    await new Promise(r => setTimeout(r, 20));
    assert.equal(pubOk, true);
    assert.equal(publishCalls, 2);
    assert.equal(localStorage.getItem('hasUnpublishedChanges'), 'false');
    assert.equal(window.getCatalogState().catalog_version, 21);
    assert.deepEqual(deletedFiles, ['notes/dsa/u1/n1.pdf']);
});
