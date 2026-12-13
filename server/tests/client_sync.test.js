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

test('SubjectCard orders available resources first and Coming Soon rows below (all combinations)', () => {
    const scriptCode = fs.readFileSync(path.join(__dirname, '../../login/script.js'), 'utf8');
    const domReadyMatch = scriptCode.indexOf("document.addEventListener('DOMContentLoaded'");
    const topHelpers = scriptCode.slice(scriptCode.indexOf('// Stable row ordering helper'));
    void domReadyMatch;
    void topHelpers;

    const { window } = loadFrontendSyncSandbox(async () => ({ ok: true, status: 200, json: async () => ({}) }));
    const fnStart = scriptCode.indexOf('function orderSubjectResourceSpecs');
    const fnEnd = scriptCode.indexOf('// SubjectCard OOP Class Definition');
    const classStart = scriptCode.indexOf('class SubjectCard');
    const classEnd = scriptCode.indexOf('window.SubjectCard = SubjectCard;');
    assert.ok(fnStart >= 0 && fnEnd > fnStart && classStart > fnEnd && classEnd > classStart);

    const sandbox = vm.createContext({
        window,
        escapeHTML: (s) => String(s || ''),
        NavigationManager: {
            getNotesUrl: (id) => `../notes/viewer.html?subject=${id}&type=notes`,
            getQuestionBankUrl: (id) => `../notes/viewer.html?subject=${id}&type=qb`,
            getAssignmentsUrl: (id) => `../assignments/assignments.html?subject=${id}`
        }
    });
    vm.runInContext(scriptCode.slice(fnStart, fnEnd) + '\n' + scriptCode.slice(classStart, classEnd + 'window.SubjectCard = SubjectCard;'.length), sandbox);

    const extractOrder = (html) => {
        const labels = [];
        const re = /(Study Notes|Question Banks|Assignments)/g;
        let m;
        while ((m = re.exec(html)) !== null) {
            if (!labels.includes(m[1])) labels.push(m[1]);
        }
        return labels;
    };

    // 1. ADS case: only Assignments available -> Assignments first + btn-primary-row, Study Notes & QB Coming Soon (never blue)
    const adsPublic = new window.SubjectCard({
        id: 'ads',
        code: 'CE25PCC-208',
        title: 'ADS',
        resources: { notes: false, qb: false, assignments: true }
    });
    const adsPublicHtml = adsPublic.render(false);
    const adsAdminHtml = adsPublic.render(true);
    assert.deepEqual(extractOrder(adsPublicHtml), ['Assignments', 'Study Notes', 'Question Banks']);
    assert.deepEqual(extractOrder(adsAdminHtml), ['Assignments', 'Study Notes', 'Question Banks']);
    assert.match(adsPublicHtml, /class="btn btn-assignments btn-primary-row"/);
    assert.match(adsAdminHtml, /class="btn btn-assignments btn-primary-row"/);
    assert.equal((adsPublicHtml.match(/btn-primary-row/g) || []).length, 1);
    assert.equal((adsAdminHtml.match(/btn-primary-row/g) || []).length, 1);

    // 2. Study Notes + Assignments available, QB coming soon -> Study Notes top blue, Assignments neutral, QB coming soon
    const osCard = new window.SubjectCard({
        id: 'os',
        title: 'OS',
        resources: { notes: true, qb: false, assignments: true }
    });
    const osHtml = osCard.render(false);
    assert.deepEqual(extractOrder(osHtml), ['Study Notes', 'Assignments', 'Question Banks']);
    assert.match(osHtml, /class="btn btn-notes btn-primary-row"/);
    assert.match(osHtml, /class="btn btn-assignments"/);
    assert.doesNotMatch(osHtml, /btn-assignments btn-primary-row/);

    // 3. QB-only top -> Question Banks gets btn-primary-row
    const qbTopCard = new window.SubjectCard({
        id: 'qb-top',
        title: 'QB Top',
        resources: { notes: false, qb: true, assignments: true }
    });
    const qbTopHtml = qbTopCard.render(false);
    assert.deepEqual(extractOrder(qbTopHtml), ['Question Banks', 'Assignments', 'Study Notes']);
    assert.match(qbTopHtml, /class="btn btn-qb btn-primary-row"/);
    assert.equal((qbTopHtml.match(/btn-primary-row/g) || []).length, 1);

    // 4. All 3 available (DMS / DSA) -> Study Notes top blue, QB & Assignments below neutral
    const dsaCard = new window.SubjectCard({
        id: 'dsa',
        title: 'DSA',
        resources: { notes: true, qb: true, assignments: true }
    });
    const dsaHtml = dsaCard.render(false);
    assert.deepEqual(extractOrder(dsaHtml), ['Study Notes', 'Question Banks', 'Assignments']);
    assert.match(dsaHtml, /class="btn btn-notes btn-primary-row"/);
    assert.equal((dsaHtml.match(/btn-primary-row/g) || []).length, 1);

    // 5. Subject-wide comingSoon=true -> all 3 Coming Soon, zero primary blue buttons
    const soonCard = new window.SubjectCard({
        id: 'soon',
        title: 'Soon',
        comingSoon: true,
        resources: { notes: true, qb: true, assignments: true }
    });
    assert.equal(extractOrder(soonCard.render(false)).join(','), 'Study Notes,Question Banks,Assignments');
    assert.doesNotMatch(soonCard.render(false), /btn-primary-row/);
    assert.doesNotMatch(soonCard.render(true), /btn-primary-row/);
    assert.match(soonCard.render(true), /Coming soon &bull; Admin/i);
    assert.match(soonCard.render(false), /Coming Soon/i);
});

test('printActiveDocument prints isolated PDF iframe (Notes & QB) instead of full webpage UI', async () => {
    const viewerCode = fs.readFileSync(path.join(__dirname, '../../assets/viewer.js'), 'utf8');
    const fnStart = viewerCode.indexOf('let activePrintBlobUrl = null;');
    const fnEnd = viewerCode.indexOf('printBtn.addEventListener(\'click\'');
    assert.ok(fnStart >= 0 && fnEnd > fnStart);

    const printedCalls = [];
    const createdFrames = [];
    let windowPrintCount = 0;
    let previewQueryReturn = null;

    const sandbox = vm.createContext({
        window: {
            location: { origin: 'http://localhost:4173', href: 'http://localhost:4173/notes/viewer.html?subject=dsa&type=notes' },
            print: () => { windowPrintCount += 1; },
            open: () => null
        },
        document: {
            getElementById: () => null,
            createElement: (tag) => {
                const listeners = {};
                const frame = {
                    tag,
                    id: '',
                    style: {},
                    contentWindow: {
                        focus: () => printedCalls.push({ kind: 'focus', src: frame.src }),
                        print: () => printedCalls.push({ kind: 'iframe-print', src: frame.src })
                    },
                    setAttribute() {},
                    addEventListener: (ev, fn) => { listeners[ev] = fn; },
                    _triggerLoad: () => { if (listeners.load) listeners.load(); }
                };
                createdFrames.push(frame);
                return frame;
            },
            body: {
                appendChild: (node) => {
                    setTimeout(() => node._triggerLoad && node._triggerLoad(), 5);
                }
            }
        },
        notesDocument: {
            querySelector: (sel) => (sel === '.doc-preview-body iframe' ? previewQueryReturn : null)
        },
        printBtn: { disabled: false },
        safeMediaUrl: (u) => u,
        showToast: () => {},
        fetch: async (url) => ({
            ok: true,
            status: 200,
            blob: async () => Buffer.from(`%PDF-1.4 mock ${url}`)
        }),
        Blob,
        URL: Object.assign(function MockURL(input, base) {
            return new globalThis.URL(input, base);
        }, {
            createObjectURL: () => `blob:http://localhost:4173/mock-${Math.random().toString(36).slice(2, 8)}`,
            revokeObjectURL: () => {}
        }),
        setTimeout,
        clearTimeout
    });

    vm.runInContext(viewerCode.slice(fnStart, fnEnd), sandbox);

    // 1. Cross-origin Notes PDF (Supabase storage) -> fetched to same-origin Blob iframe and printed via iframe.contentWindow.print()
    await sandbox.printActiveDocument({ name: 'Unit1_Notes.pdf', mime: 'application/pdf', url: 'https://qkasthiyysuussaxtkzi.supabase.co/storage/v1/object/public/academic-files/notes/dsa/u1.pdf' });
    assert.equal(windowPrintCount, 0);
    assert.equal(createdFrames.length, 1);
    assert.match(createdFrames[0].src, /^blob:http:\/\/localhost:4173\//);
    assert.ok(printedCalls.some(c => c.kind === 'iframe-print' && c.src === createdFrames[0].src));

    // 2. Cross-origin Question Bank PDF -> fetched to same-origin Blob iframe and printed via iframe.contentWindow.print()
    await sandbox.printActiveDocument({ name: 'Unit1_QB.pdf', mime: 'application/pdf', url: 'https://qkasthiyysuussaxtkzi.supabase.co/storage/v1/object/public/academic-files/question_bank/dsa/qb1.pdf' });
    assert.equal(windowPrintCount, 0);
    assert.equal(createdFrames.length, 2);
    assert.match(createdFrames[1].src, /^blob:http:\/\/localhost:4173\//);

    // 3. Same-origin preview iframe -> prints existing preview iframe directly
    let previewPrinted = false;
    previewQueryReturn = {
        contentWindow: {
            focus: () => {},
            print: () => { previewPrinted = true; }
        }
    };
    await sandbox.printActiveDocument({ name: 'Local.pdf', mime: 'application/pdf', url: 'http://localhost:4173/assets/local.pdf' });
    assert.equal(previewPrinted, true);
    assert.equal(windowPrintCount, 0);
});

test('catalogStore increments assignment views/downloads safely and enforces whitelist', async () => {
    const adminPath = path.join(__dirname, '../config/supabaseAdmin.js');
    const storePath = path.join(__dirname, '../utils/catalogStore.js');

    let storedCatalog = {
        schema_version: 2,
        catalog_version: 10,
        updated_at: '2026-12-13T10:00:00.000Z',
        updated_by: 'admin',
        branches: [{ code: 'CE', name: 'CE', order: 1 }],
        semesters: [{ id: 'Semester 2', name: 'Semester 2', order: 1 }],
        subjects: [],
        assignments: [
            {
                id: 'ass-dsa-1',
                subject_key: 'dsa',
                chapter_id: 'dsa-u1',
                num: 1,
                title: 'Linked List Lab Assignment',
                question_file: 'Q1.pdf',
                question_data_url: 'https://example.supabase.co/storage/v1/object/public/academic-files/q1.pdf',
                answer_file: 'A1.pdf',
                answer_data_url: 'https://example.supabase.co/storage/v1/object/public/academic-files/a1.pdf',
                views: 4,
                downloads: 2
            }
        ],
        docs: {},
        deleted_keys_global: []
    };

    const dbRow = { id: 'ass-dsa-1', subject_key: 'dsa', views: 4, downloads: 2 };
    let catalogUploadCount = 0;
    let dbUpdateCount = 0;

    require.cache[adminPath] = {
        id: adminPath,
        filename: adminPath,
        loaded: true,
        exports: {
            storage: {
                from: () => ({
                    download: async (filePath) => {
                        if (filePath.includes('catalog_meta.json')) {
                            return { data: Buffer.from(JSON.stringify({ catalog_version: storedCatalog.catalog_version, updated_at: storedCatalog.updated_at, updated_by: storedCatalog.updated_by })), error: null };
                        }
                        if (filePath.includes('catalog.json')) {
                            return { data: Buffer.from(JSON.stringify(storedCatalog)), error: null };
                        }
                        return { data: null, error: { message: 'not found' } };
                    },
                    upload: async (filePath, buf) => {
                        if (filePath.includes('catalog.json')) {
                            catalogUploadCount += 1;
                            storedCatalog = JSON.parse(buf.toString('utf8'));
                        }
                        return { error: null };
                    }
                })
            },
            from: (table) => ({
                select: () => ({
                    eq: (col, val) => ({
                        maybeSingle: async () => ({
                            data: table === 'assignments' && val === dbRow.id ? { ...dbRow } : null,
                            error: null
                        })
                    }),
                    then: (resolve) => resolve({ data: table === 'assignments' ? [{ ...dbRow }] : [], error: null })
                }),
                update: (patch) => ({
                    eq: async (col, val) => {
                        if (table === 'assignments' && val === dbRow.id) {
                            dbUpdateCount += 1;
                            if (typeof patch.views === 'number') dbRow.views = patch.views;
                            if (typeof patch.downloads === 'number') dbRow.downloads = patch.downloads;
                        }
                        return { error: null };
                    }
                })
            })
        }
    };

    delete require.cache[storePath];
    const catalogStore = require(storePath);
    catalogStore.resetForTests();

    const vRes = await catalogStore.incrementAssignmentMetric({ id: 'ass-dsa-1', metric: 'view' });
    assert.equal(vRes.views, 5);
    assert.equal(vRes.downloads, 2);

    const dRes1 = await catalogStore.incrementAssignmentMetric({ id: 'ass-dsa-1', metric: 'download' });
    const dRes2 = await catalogStore.incrementAssignmentMetric({ id: 'ass-dsa-1', metric: 'download' });
    assert.equal(dRes2.views, 5);
    assert.equal(dRes2.downloads, 4);
    assert.equal(dRes1.downloads, 3);
    assert.equal(catalogUploadCount, 0, 'DB-only metric increments must never rewrite catalog.json in Storage');
    assert.equal(dbUpdateCount, 3, 'Each metric increment should do 1 lightweight DB update');
    assert.equal(dbRow.views, 5);
    assert.equal(dbRow.downloads, 4);

    // Non-metric fields stay untouched
    assert.equal(storedCatalog.assignments[0].title, 'Linked List Lab Assignment');

    const badMetric = await catalogStore.incrementAssignmentMetric({ id: 'ass-dsa-1', metric: 'title' });
    assert.ok(badMetric.validationError);

    const missing = await catalogStore.incrementAssignmentMetric({ id: 'ass-missing', metric: 'view' });
    assert.equal(missing.notFound, true);

    const metricsMap = await catalogStore.getAssignmentMetrics(['dsa']);
    assert.deepEqual(metricsMap['ass-dsa-1'], { views: 5, downloads: 4 });
});

test('Assignments page renders real PDF iframes, mobile Open PDF card, 3 view modes, slim toolbar & single filename', () => {
    const assJs = fs.readFileSync(path.join(__dirname, '../../assignments/assignments.js'), 'utf8');
    const assCss = fs.readFileSync(path.join(__dirname, '../../assignments/assignments.css'), 'utf8');

    assert.equal(assJs.includes('file-name-bar'), false, 'bottom duplicate .file-name-bar must be removed');
    assert.equal(assJs.includes('<iframe src="${escapeHtml(safeUrl)}" loading="lazy"'), true);
    assert.equal(assJs.includes('mobile-pdf-fallback-card'), true);
    assert.equal(assJs.includes('Open PDF'), true);
    assert.equal(assJs.includes('data-mode="normal"'), true);
    assert.equal(assJs.includes('data-mode="fullsite"'), true);
    assert.equal(assJs.includes('data-mode="fullscreen"'), true);
    assert.equal(assJs.includes('/api/assignments/metric'), true);
    assert.equal(assJs.includes('/api/assignments/metrics'), true);
    assert.equal(assJs.includes('downloadDebounceMap'), true);
    assert.equal(assCss.includes('clamp(420px, 55vh, 620px)'), true);
    assert.equal(assCss.includes('clamp(480px, 62vh, 700px)'), true);
    assert.equal(assCss.includes('clamp(380px, 52vh, 560px)'), true);
    assert.equal(assCss.includes('max-width: 1440px;'), true);
    assert.equal(assCss.includes('white-space: normal;'), true);
    assert.equal(assCss.includes('2px solid #0284c7'), false, 'heavy dark neon question border should be removed');
    assert.equal(assCss.includes('2px solid #16a34a'), false, 'heavy dark neon answer border should be removed');
});

test('catalogStore publish sync keeps max(DB, catalog) so views/downloads never decrease (DB=20, catalog=14 -> 20)', async () => {
    const adminPath = path.join(__dirname, '../config/supabaseAdmin.js');
    const storePath = path.join(__dirname, '../utils/catalogStore.js');

    let storedCatalog = {
        schema_version: 2,
        catalog_version: 5,
        updated_at: '2026-12-13T10:00:00.000Z',
        updated_by: 'admin',
        branches: [{ code: 'CE', name: 'CE', order: 1 }],
        semesters: [{ id: 'Semester 2', name: 'Semester 2', order: 1 }],
        subjects: [
            {
                id: 'dsa',
                code: 'CE25PCC-202',
                title: 'Data Structure [DS]',
                branches: ['CE'],
                semester: 'Semester 2',
                chapters: []
            }
        ],
        assignments: [
            {
                id: 'ass-dsa-1',
                subject_key: 'dsa',
                chapter_id: 'dsa-u1',
                num: 1,
                title: 'Linked List Lab Assignment',
                question_file: 'Q1.pdf',
                question_data_url: 'https://example.supabase.co/storage/v1/object/public/academic-files/q1.pdf',
                answer_file: '',
                answer_data_url: '',
                views: 14,
                downloads: 3
            }
        ],
        docs: {},
        deleted_keys_global: []
    };

    let dbRow = {
        id: 'ass-dsa-1',
        subject_key: 'dsa',
        chapter_id: 'dsa-u1',
        title: 'Linked List Lab Assignment',
        question_file: 'Q1.pdf',
        question_data_url: 'https://example.supabase.co/storage/v1/object/public/academic-files/q1.pdf',
        views: 20,
        downloads: 9
    };

    const upsertedRows = [];

    require.cache[adminPath] = {
        id: adminPath,
        filename: adminPath,
        loaded: true,
        exports: {
            storage: {
                from: () => ({
                    download: async (filePath) => {
                        if (filePath.includes('catalog_meta.json')) {
                            return { data: Buffer.from(JSON.stringify({ catalog_version: storedCatalog.catalog_version, updated_at: storedCatalog.updated_at, updated_by: storedCatalog.updated_by })), error: null };
                        }
                        if (filePath.includes('catalog.json')) {
                            return { data: Buffer.from(JSON.stringify(storedCatalog)), error: null };
                        }
                        return { data: null, error: { message: 'not found' } };
                    },
                    upload: async (filePath, buf) => {
                        if (filePath.includes('catalog.json')) {
                            storedCatalog = JSON.parse(buf.toString('utf8'));
                        }
                        return { error: null };
                    }
                })
            },
            from: (table) => ({
                select: () => ({
                    eq: (col, val) => ({
                        maybeSingle: async () => ({
                            data: table === 'assignments' && val === dbRow.id ? { ...dbRow } : null,
                            error: null
                        })
                    }),
                    then: (resolve) => resolve({ data: table === 'assignments' ? [{ ...dbRow }] : [], error: null })
                }),
                upsert: async (row) => {
                    if (table === 'assignments' && row && row.id === dbRow.id) {
                        upsertedRows.push({ ...row });
                        dbRow = { ...dbRow, ...row };
                    }
                    return { error: null };
                },
                delete: () => ({
                    in: async () => ({ error: null })
                })
            })
        }
    };

    delete require.cache[storePath];
    const catalogStore = require(storePath);
    catalogStore.resetForTests();

    const publishRes = await catalogStore.saveCatalogState({
        data: {
            ...storedCatalog,
            assignments: [
                {
                    ...storedCatalog.assignments[0],
                    title: 'Linked List Lab Assignment (Updated)',
                    views: 14,
                    downloads: 3
                }
            ]
        },
        expectedVersion: 5,
        updatedBy: 'admin'
    });

    assert.equal(publishRes.conflict, false);
    assert.equal(dbRow.views, 20);
    assert.equal(dbRow.downloads, 9);
    assert.equal(upsertedRows.length, 1);
    assert.equal(upsertedRows[0].views, 20);
    assert.equal(upsertedRows[0].downloads, 9);
    assert.equal(publishRes.catalog.assignments[0].views, 20);
    assert.equal(publishRes.catalog.assignments[0].downloads, 9);
    assert.equal(storedCatalog.assignments[0].views, 20);
    assert.equal(storedCatalog.assignments[0].downloads, 9);

    // Also test upsertAssignmentInCatalog keeps higher existing/DB counts when payload carries stale lower numbers
    const upsertRes = await catalogStore.upsertAssignmentInCatalog({
        id: 'ass-dsa-1',
        subject_key: 'dsa',
        chapter_id: 'dsa-u1',
        title: 'Linked List Lab Assignment (Re-saved)',
        question_file: 'Q1.pdf',
        question_data_url: 'https://example.supabase.co/storage/v1/object/public/academic-files/q1.pdf',
        views: 1,
        downloads: 0
    }, { updatedBy: 'admin' });

    assert.equal(upsertRes.catalog.assignments[0].views, 20);
    assert.equal(upsertRes.catalog.assignments[0].downloads, 9);
    assert.equal(dbRow.views, 20);
    assert.equal(dbRow.downloads, 9);
});

test('Public comments, admin moderation, whitelist, burst metric dedupe & spam-protection settings work end-to-end', async () => {
    const adminPath = path.join(__dirname, '../config/supabaseAdmin.js');
    const storePath = path.join(__dirname, '../utils/catalogStore.js');
    const authMwPath = path.join(__dirname, '../middleware/authMiddleware.js');
    const tokenUtilsPath = path.join(__dirname, '../utils/tokenUtils.js');
    const assRoutesPath = path.join(__dirname, '../routes/assignmentRoutes.js');
    const catRoutesPath = path.join(__dirname, '../routes/catalogRoutes.js');
    const Module = require('module');

    let storedCatalog = {
        schema_version: 2,
        catalog_version: 7,
        updated_at: '2026-12-13T10:00:00.000Z',
        updated_by: 'admin',
        branches: [{ code: 'CE', name: 'CE', order: 1 }],
        semesters: [{ id: 'Semester 2', name: 'Semester 2', order: 1 }],
        subjects: [{ id: 'dsa', code: 'CE25PCC-202', title: 'Data Structure [DS]', branches: ['CE'], semester: 'Semester 2', chapters: [] }],
        assignments: [
            {
                id: 'ass-dsa-1',
                subject_key: 'dsa',
                chapter_id: 'dsa-u1',
                num: 1,
                title: 'Original Protected Title',
                question_file: 'Q1.pdf',
                question_data_url: 'https://example.supabase.co/storage/v1/object/public/academic-files/q1.pdf',
                views: 10,
                downloads: 2,
                comments: []
            }
        ],
        docs: {},
        deleted_keys_global: [],
        settings: {
            comments: {
                enabled: true,
                slowModeSeconds: 0,
                maxPerUserPerAssignmentPerDay: 5,
                holdForReview: false,
                hideExistingWhenOff: false
            }
        }
    };

    const dbRow = {
        id: 'ass-dsa-1',
        subject_key: 'dsa',
        title: 'Original Protected Title',
        views: 10,
        downloads: 2,
        comments: []
    };

    require.cache[adminPath] = {
        id: adminPath,
        filename: adminPath,
        loaded: true,
        exports: {
            storage: {
                from: () => ({
                    download: async (filePath) => {
                        if (filePath.includes('catalog_meta.json')) {
                            return { data: Buffer.from(JSON.stringify({ catalog_version: storedCatalog.catalog_version, updated_at: storedCatalog.updated_at, updated_by: storedCatalog.updated_by })), error: null };
                        }
                        if (filePath.includes('catalog.json')) {
                            return { data: Buffer.from(JSON.stringify(storedCatalog)), error: null };
                        }
                        return { data: null, error: { message: 'not found' } };
                    },
                    upload: async (filePath, buf) => {
                        if (filePath.includes('catalog.json')) {
                            storedCatalog = JSON.parse(buf.toString('utf8'));
                        }
                        return { error: null };
                    }
                })
            },
            from: (table) => ({
                select: () => ({
                    eq: (col, val) => ({
                        maybeSingle: async () => ({
                            data: table === 'assignments' && val === dbRow.id ? { ...dbRow, comments: [...dbRow.comments] } : null,
                            error: null
                        }),
                        then: (resolve) => resolve({
                            data: table === 'users' && val === 'admin' ? [{ username: 'admin', is_admin: true }] : [],
                            error: null
                        })
                    }),
                    then: (resolve) => resolve({
                        data: table === 'assignments' ? [{ ...dbRow, comments: [...dbRow.comments] }] : [],
                        error: null
                    })
                }),
                update: (patch) => ({
                    eq: async (col, val) => {
                        if (table === 'assignments' && val === dbRow.id) {
                            if (typeof patch.views === 'number') dbRow.views = patch.views;
                            if (typeof patch.downloads === 'number') dbRow.downloads = patch.downloads;
                            if (Array.isArray(patch.comments)) dbRow.comments = patch.comments;
                        }
                        return { error: null };
                    }
                }),
                upsert: async () => ({ error: null }),
                delete: () => ({ in: async () => ({ error: null }) })
            })
        }
    };

    require.cache[tokenUtilsPath] = {
        id: tokenUtilsPath,
        filename: tokenUtilsPath,
        loaded: true,
        exports: {
            verifyToken: (tok) => (tok === 'admin-jwt' ? { username: 'admin', is_admin: true } : null)
        }
    };

    require.cache[authMwPath] = {
        id: authMwPath,
        filename: authMwPath,
        loaded: true,
        exports: {
            protect: (req, res, next) => {
                if (req.headers.authorization === 'Bearer admin-jwt') {
                    req.user = { username: 'admin', is_admin: true };
                    return next();
                }
                return res.status(401).json({ success: false, message: 'Unauthorized' });
            },
            requireAdmin: (req, res, next) => {
                if (req.user && req.user.is_admin) return next();
                return res.status(403).json({ success: false, message: 'Admin required' });
            }
        }
    };

    function createMiniRouter() {
        const routes = [];
        const add = (method, routePath, handlers) => routes.push({ method, path: routePath, handlers });
        return {
            routes,
            get: (p, ...h) => add('GET', p, h),
            post: (p, ...h) => add('POST', p, h),
            put: (p, ...h) => add('PUT', p, h)
        };
    }

    const origLoad = Module._load;
    Module._load = function (request, parent, isMain) {
        if (request === 'express') {
            return { Router: createMiniRouter };
        }
        if (request === 'multer') {
            const fn = () => ({ single: () => (req, res, next) => next() });
            fn.memoryStorage = () => ({});
            return fn;
        }
        return origLoad.apply(this, arguments);
    };

    let assRouter;
    let catRouter;
    let catalogStore;
    try {
        delete require.cache[storePath];
        delete require.cache[assRoutesPath];
        delete require.cache[catRoutesPath];
        catalogStore = require(storePath);
        catalogStore.resetForTests();
        assRouter = require(assRoutesPath);
        catRouter = require(catRoutesPath);
    } finally {
        Module._load = origLoad;
    }

    async function invokeRoute(router, method, routePath, { body = {}, query = {}, headers = {}, ip = '10.0.0.5' } = {}) {
        const route = router.routes.find(r => r.method === method && r.path === routePath);
        assert.ok(route, `Route ${method} ${routePath} should exist`);
        const req = { method, path: routePath, body, query, headers, ip };
        let resolved = false;
        const result = { statusCode: 200, headers: {}, jsonBody: null };
        const res = {
            set(k, v) {
                if (typeof k === 'object') Object.assign(result.headers, k);
                else result.headers[k] = v;
                return res;
            },
            status(code) { result.statusCode = code; return res; },
            json(payload) { result.jsonBody = payload; resolved = true; return res; },
            end() { resolved = true; return res; }
        };
        for (const fn of route.handlers) {
            if (resolved) break;
            let nextCalled = false;
            await fn(req, res, (err) => {
                if (err) throw err;
                nextCalled = true;
            });
            if (!nextCalled && !resolved) break;
        }
        return result;
    }

    // 1. Metric burst test: 20 rapid POSTs deduped cleanly (+1 once, rest deduped)
    let dedupedCount = 0;
    for (let i = 0; i < 20; i++) {
        const r = await invokeRoute(assRouter, 'POST', '/metric', {
            body: { id: 'ass-dsa-1', metric: 'download', slot: 'question', sessionId: 'burst-sess' }
        });
        assert.equal(r.statusCode, 200);
        if (r.jsonBody.deduped) dedupedCount++;
    }
    assert.equal(dbRow.downloads, 3, '20 rapid identical downloads should increment once (+1)');
    assert.equal(dedupedCount, 19);

    // 2. Whitelist & oversized comment rejections (400), content unchanged
    const extraFieldRes = await invokeRoute(assRouter, 'POST', '/comment', {
        body: { id: 'ass-dsa-1', name: 'Student', text: 'Hi', title: 'Hacked Title' }
    });
    assert.equal(extraFieldRes.statusCode, 400);

    const oversizedRes = await invokeRoute(assRouter, 'POST', '/comment', {
        body: { id: 'ass-dsa-1', name: 'Student', text: 'x'.repeat(501) }
    });
    assert.equal(oversizedRes.statusCode, 400);

    // 3. Logged-out student posts comment -> persists -> second device GETs it -> admin deletes it
    const postStudent = await invokeRoute(assRouter, 'POST', '/comment', {
        body: { id: 'ass-dsa-1', name: 'Aarav', text: 'Question 2 PDF is crystal clear!', sessionId: 'stu-1' }
    });
    assert.equal(postStudent.statusCode, 201);
    assert.equal(postStudent.jsonBody.pending, false);
    const postedId = postStudent.jsonBody.comment.id;

    const getSecondDevice = await invokeRoute(assRouter, 'GET', '/comments', { query: { subject: 'dsa' } });
    assert.equal(getSecondDevice.statusCode, 200);
    assert.equal(getSecondDevice.jsonBody.commentsByAssignment['ass-dsa-1'].length, 1);
    assert.equal(getSecondDevice.jsonBody.commentsByAssignment['ass-dsa-1'][0].text, 'Question 2 PDF is crystal clear!');

    // Student cannot delete comment (401)
    const studentDeleteAttempt = await invokeRoute(assRouter, 'POST', '/comment/delete', {
        body: { id: 'ass-dsa-1', commentId: postedId }
    });
    assert.equal(studentDeleteAttempt.statusCode, 401);

    // Admin deletes comment -> gone
    const adminDelete = await invokeRoute(assRouter, 'POST', '/comment/delete', {
        headers: { authorization: 'Bearer admin-jwt' },
        body: { id: 'ass-dsa-1', commentId: postedId }
    });
    assert.equal(adminDelete.statusCode, 200);
    assert.equal(adminDelete.jsonBody.comments.length, 0);

    // Title & media files untouched throughout
    assert.equal(storedCatalog.assignments[0].title, 'Original Protected Title');

    // 4. Admin turns Comments OFF -> student blocked (403); non-admin cannot change settings (401)
    const nonAdminSet = await invokeRoute(catRouter, 'POST', '/settings', {
        body: { comments: { enabled: false } }
    });
    assert.equal(nonAdminSet.statusCode, 401);

    const disableComments = await invokeRoute(catRouter, 'POST', '/settings', {
        headers: { authorization: 'Bearer admin-jwt' },
        body: { comments: { enabled: false, hideExistingWhenOff: false } }
    });
    assert.equal(disableComments.statusCode, 200);
    assert.equal(disableComments.jsonBody.settings.comments.enabled, false);

    const blockedPost = await invokeRoute(assRouter, 'POST', '/comment', {
        body: { id: 'ass-dsa-1', name: 'Riya', text: 'Should be blocked', sessionId: 'stu-2' }
    });
    assert.equal(blockedPost.statusCode, 403);
    assert.equal(blockedPost.jsonBody.code, 'COMMENTS_DISABLED');

    // 5. Slow mode set to 30s -> 1st succeeds, 2nd rapid blocked with 429 wait message, after waiting succeeds
    const setSlow = await invokeRoute(catRouter, 'POST', '/settings', {
        headers: { authorization: 'Bearer admin-jwt' },
        body: { comments: { enabled: true, slowModeSeconds: 30, holdForReview: false, maxPerUserPerAssignmentPerDay: 5 } }
    });
    assert.equal(setSlow.statusCode, 200);

    const origNow = Date.now;
    let fakeTime = 1800000000000;
    Date.now = () => fakeTime;
    try {
        const c1 = await invokeRoute(assRouter, 'POST', '/comment', {
            ip: '10.0.0.9',
            body: { id: 'ass-dsa-1', name: 'Neha', text: 'First slow-mode comment', sessionId: 'slow-sess' }
        });
        assert.equal(c1.statusCode, 201);

        fakeTime += 5000; // +5s (< 30s)
        const c2 = await invokeRoute(assRouter, 'POST', '/comment', {
            ip: '10.0.0.9',
            body: { id: 'ass-dsa-1', name: 'Neha', text: 'Too fast!', sessionId: 'slow-sess' }
        });
        assert.equal(c2.statusCode, 429);
        assert.equal(c2.jsonBody.code, 'SLOW_MODE');
        assert.ok(c2.jsonBody.retryAfterSeconds >= 20);

        fakeTime += 26000; // +31s total (> 30s)
        const c3 = await invokeRoute(assRouter, 'POST', '/comment', {
            ip: '10.0.0.9',
            body: { id: 'ass-dsa-1', name: 'Neha', text: 'After 30s wait!', sessionId: 'slow-sess' }
        });
        assert.equal(c3.statusCode, 201);
    } finally {
        Date.now = origNow;
    }

    // 6. Hold-for-review ON -> pending hidden from public, visible to admin, public after approval
    await invokeRoute(catRouter, 'POST', '/settings', {
        headers: { authorization: 'Bearer admin-jwt' },
        body: { comments: { enabled: true, slowModeSeconds: 0, holdForReview: true } }
    });

    const pendingPost = await invokeRoute(assRouter, 'POST', '/comment', {
        body: { id: 'ass-dsa-1', name: 'Karan', text: 'Held until approved', sessionId: 'stu-hold' }
    });
    assert.equal(pendingPost.statusCode, 201);
    assert.equal(pendingPost.jsonBody.pending, true);
    const heldId = pendingPost.jsonBody.comment.id;

    const pubViewBefore = await invokeRoute(assRouter, 'GET', '/comments', { query: { id: 'ass-dsa-1' } });
    assert.equal(pubViewBefore.jsonBody.commentsByAssignment['ass-dsa-1'].some(c => c.id === heldId), false);

    const adminViewBefore = await invokeRoute(assRouter, 'GET', '/comments', {
        headers: { authorization: 'Bearer admin-jwt' },
        query: { id: 'ass-dsa-1' }
    });
    assert.equal(adminViewBefore.jsonBody.commentsByAssignment['ass-dsa-1'].some(c => c.id === heldId && c.status === 'pending'), true);

    const approveRes = await invokeRoute(assRouter, 'POST', '/comment/approve', {
        headers: { authorization: 'Bearer admin-jwt' },
        body: { id: 'ass-dsa-1', commentId: heldId }
    });
    assert.equal(approveRes.statusCode, 200);

    const pubViewAfter = await invokeRoute(assRouter, 'GET', '/comments', { query: { id: 'ass-dsa-1' } });
    assert.equal(pubViewAfter.jsonBody.commentsByAssignment['ass-dsa-1'].some(c => c.id === heldId && c.status === 'approved'), true);

    // 7. Settings survive catalog re-hydration (second device / reload)
    catalogStore.resetForTests();
    const freshSettings = await invokeRoute(catRouter, 'GET', '/settings');
    assert.equal(freshSettings.statusCode, 200);
    assert.equal(freshSettings.jsonBody.settings.comments.holdForReview, true);
});
