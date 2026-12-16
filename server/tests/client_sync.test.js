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
        assignments: [{ id: 'ads-a1' }],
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
        chapters: [{ id: 'os-u1' }],
        assignments: [{ id: 'os-a1' }],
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
        questionBanks: [{ id: 'qb-1' }],
        assignments: [{ id: 'qb-a1' }],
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
        chapters: [{ id: 'dsa-u1' }],
        questionBanks: [{ id: 'dsa-qb1' }],
        assignments: [{ id: 'dsa-a1' }],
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
    assert.match(soonCard.render(true), /btn-soon-pill btn-soon-admin-pill">SOON</);
    assert.match(soonCard.render(false), /btn-soon-pill">SOON</);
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
    assert.equal(metricsMap['ass-dsa-1'].views, 5);
    assert.equal(metricsMap['ass-dsa-1'].downloads, 4);
});

test('Assignments page renders real PDF iframes, mobile Open PDF card, 3 view modes, slim toolbar & single filename', () => {
    const assJs = fs.readFileSync(path.join(__dirname, '../../assignments/assignments.js'), 'utf8');
    const assCss = fs.readFileSync(path.join(__dirname, '../../assignments/assignments.css'), 'utf8');

    assert.equal(assJs.includes('file-name-bar'), false, 'bottom duplicate .file-name-bar must be removed');
    assert.equal(assJs.includes('<iframe src="${escapeHtml(iframeSrc)}" loading="lazy"'), true);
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

test('Review #34 fixes: 500 on comment/metric errors, catalog_version bump, draft publish preserves comments+settings, IP rate-limit across sessionId rotation & restart survival without DB row', async () => {
    const adminPath = path.join(__dirname, '../config/supabaseAdmin.js');
    const storePath = path.join(__dirname, '../utils/catalogStore.js');
    const authMwPath = path.join(__dirname, '../middleware/authMiddleware.js');
    const tokenUtilsPath = path.join(__dirname, '../utils/tokenUtils.js');
    const assRoutesPath = path.join(__dirname, '../routes/assignmentRoutes.js');
    const catRoutesPath = path.join(__dirname, '../routes/catalogRoutes.js');
    const Module = require('module');

    let storedCatalog = {
        schema_version: 2,
        catalog_version: 10,
        updated_at: '2026-12-14T10:00:00.000Z',
        updated_by: 'admin',
        branches: [{ code: 'CE', name: 'CE', order: 1 }],
        semesters: [{ id: 'Semester 2', name: 'Semester 2', order: 1 }],
        subjects: [{ id: 'dsa', code: 'CE25PCC-202', title: 'Data Structure [DS]', branches: ['CE'], semester: 'Semester 2', chapters: [] }],
        assignments: [
            {
                id: 'ass-db-1',
                subject_key: 'dsa',
                chapter_id: 'dsa-u1',
                num: 1,
                title: 'With DB Row',
                question_file: 'Q1.pdf',
                question_data_url: 'https://example.supabase.co/storage/v1/object/public/academic-files/q1.pdf',
                views: 5,
                downloads: 1,
                comments: []
            },
            {
                id: 'ass-cat-only',
                subject_key: 'dsa',
                chapter_id: 'dsa-u2',
                num: 2,
                title: 'Catalog Only No DB Row',
                question_file: '',
                question_data_url: '',
                views: 10,
                downloads: 3,
                comments: []
            }
        ],
        docs: {},
        deleted_keys_global: [],
        settings: {
            comments: {
                enabled: true,
                slowModeSeconds: 0,
                maxPerUserPerAssignmentPerDay: 2,
                holdForReview: false,
                hideExistingWhenOff: false
            }
        }
    };

    const dbRow = {
        id: 'ass-db-1',
        subject_key: 'dsa',
        chapter_id: 'dsa-u1',
        title: 'With DB Row',
        question_file: 'Q1.pdf',
        question_data_url: 'https://example.supabase.co/storage/v1/object/public/academic-files/q1.pdf',
        views: 5,
        downloads: 1,
        comments: []
    };

    let failDbUpdate = false;
    let failStorageUpload = false;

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
                        if (failStorageUpload) {
                            return { error: { message: 'Mock storage upload failure' } };
                        }
                        if (filePath.includes('catalog.json')) {
                            storedCatalog = JSON.parse(buf.toString('utf8'));
                        } else if (filePath.includes('catalog_meta.json')) {
                            const meta = JSON.parse(buf.toString('utf8'));
                            storedCatalog.catalog_version = meta.catalog_version;
                            storedCatalog.updated_at = meta.updated_at;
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
                        if (failDbUpdate) {
                            return { error: { message: 'Mock DB update failed' } };
                        }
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
        return { routes, get: (p, ...h) => add('GET', p, h), post: (p, ...h) => add('POST', p, h), put: (p, ...h) => add('PUT', p, h) };
    }

    const origLoad = Module._load;
    Module._load = function (request) {
        if (request === 'express') return { Router: createMiniRouter };
        if (request === 'multer') {
            const fn = () => ({ single: () => (req, res, next) => next() });
            fn.memoryStorage = () => ({});
            return fn;
        }
        return origLoad.apply(this, arguments);
    };

    let assRouter, catRouter, catalogStore;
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

    async function invokeRoute(router, method, routePath, { body = {}, query = {}, headers = {}, ip = '10.0.0.50' } = {}) {
        const route = router.routes.find(r => r.method === method && r.path === routePath);
        assert.ok(route);
        const req = { method, path: routePath, body, query, headers, ip };
        let resolved = false;
        const result = { statusCode: 200, headers: {}, jsonBody: null };
        const res = {
            set(k, v) { if (typeof k === 'object') Object.assign(result.headers, k); else result.headers[k] = v; return res; },
            status(code) { result.statusCode = code; return res; },
            json(payload) { result.jsonBody = payload; resolved = true; return res; },
            end() { resolved = true; return res; }
        };
        for (const fn of route.handlers) {
            if (resolved) break;
            let nextCalled = false;
            await fn(req, res, (err) => { if (err) throw err; nextCalled = true; });
            if (!nextCalled && !resolved) break;
        }
        return result;
    }

    // (A) DB/Storage error on comment persist fails with 500; success bumps catalog_version on add/approve/delete
    failDbUpdate = true;
    const dbErrComment = await invokeRoute(assRouter, 'POST', '/comment', {
        ip: '10.0.1.1',
        body: { id: 'ass-db-1', name: 'S1', text: 'Should fail on DB error', sessionId: 's-err-1' }
    });
    assert.equal(dbErrComment.statusCode, 500);
    failDbUpdate = false;

    failStorageUpload = true;
    const storageErrComment = await invokeRoute(assRouter, 'POST', '/comment', {
        ip: '10.0.1.2',
        body: { id: 'ass-db-1', name: 'S2', text: 'Should fail on Storage error', sessionId: 's-err-2' }
    });
    assert.equal(storageErrComment.statusCode, 500);
    failStorageUpload = false;

    // Comment add bumps catalog_version (10 -> 11)
    await invokeRoute(catRouter, 'POST', '/settings', {
        headers: { authorization: 'Bearer admin-jwt' },
        body: { comments: { enabled: true, slowModeSeconds: 0, maxPerUserPerAssignmentPerDay: 2, holdForReview: true } }
    });
    const verBeforeAdd = storedCatalog.catalog_version;
    const okAdd = await invokeRoute(assRouter, 'POST', '/comment', {
        ip: '10.0.1.3',
        body: { id: 'ass-db-1', name: 'Maya', text: 'Bumps catalog_version!', sessionId: 's-maya' }
    });
    assert.equal(okAdd.statusCode, 201);
    assert.equal(okAdd.jsonBody.catalog_version, verBeforeAdd + 1);
    const addedId = okAdd.jsonBody.comment.id;

    // Approve bumps catalog_version (+1)
    const okApprove = await invokeRoute(assRouter, 'POST', '/comment/approve', {
        headers: { authorization: 'Bearer admin-jwt' },
        body: { id: 'ass-db-1', commentId: addedId }
    });
    assert.equal(okApprove.statusCode, 200);
    assert.equal(okApprove.jsonBody.catalog_version, verBeforeAdd + 2);

    // (B) Publishing an older draft AFTER student comment & settings update keeps server comments (server wins) + settings
    const studentKeep = await invokeRoute(assRouter, 'POST', '/comment', {
        ip: '10.0.1.4',
        body: { id: 'ass-db-1', name: 'Dev', text: 'Must survive draft publish', sessionId: 's-dev' }
    });
    assert.equal(studentKeep.statusCode, 201);
    const devCommentId = studentKeep.jsonBody.comment.id;

    const staleDraftPayload = {
        ...JSON.parse(JSON.stringify(storedCatalog)),
        settings: {
            comments: {
                enabled: false,
                slowModeSeconds: 99,
                maxPerUserPerAssignmentPerDay: 99,
                holdForReview: false,
                hideExistingWhenOff: true
            }
        },
        assignments: [
            {
                ...storedCatalog.assignments[0],
                title: 'Updated By Admin Draft',
                // Older draft has stale status 'pending' for addedId and is completely missing studentKeep!
                comments: [
                    { id: addedId, name: 'Maya', text: 'Bumps catalog_version!', date: 'Today', status: 'pending' }
                ]
            },
            storedCatalog.assignments[1]
        ]
    };

    const pubRes = await catalogStore.saveCatalogState({
        data: staleDraftPayload,
        forceOverwrite: true,
        updatedBy: 'admin'
    });
    assert.equal(pubRes.conflict, false);
    const pubAss = pubRes.catalog.assignments.find(a => a.id === 'ass-db-1');
    assert.equal(pubAss.title, 'Updated By Admin Draft');
    // Server approved status wins & student's newer comment is preserved!
    assert.equal(pubAss.comments.find(c => c.id === addedId).status, 'approved');
    assert.ok(pubAss.comments.some(c => c.id === devCommentId && c.text === 'Must survive draft publish'));
    // Server settings preserved (NOT overwritten by stale draft!)
    assert.equal(pubRes.catalog.settings.comments.enabled, true);
    assert.equal(pubRes.catalog.settings.comments.maxPerUserPerAssignmentPerDay, 2);
    assert.equal(pubRes.catalog.settings.comments.holdForReview, true);

    // Delete bumps catalog_version (+1)
    const verBeforeDelete = storedCatalog.catalog_version;
    const okDelete = await invokeRoute(assRouter, 'POST', '/comment/delete', {
        headers: { authorization: 'Bearer admin-jwt' },
        body: { id: 'ass-db-1', commentId: devCommentId }
    });
    assert.equal(okDelete.statusCode, 200);
    assert.equal(okDelete.jsonBody.catalog_version, verBeforeDelete + 1);

    // (C) Rotating sessionId from one IP still hits slow-mode 429 & daily-limit 429
    await invokeRoute(catRouter, 'POST', '/settings', {
        headers: { authorization: 'Bearer admin-jwt' },
        body: { comments: { enabled: true, slowModeSeconds: 30, maxPerUserPerAssignmentPerDay: 2, holdForReview: false } }
    });
    const origNow = Date.now;
    let fakeTime = 1850000000000;
    Date.now = () => fakeTime;
    try {
        const r1 = await invokeRoute(assRouter, 'POST', '/comment', {
            ip: '10.0.9.9',
            body: { id: 'ass-db-1', name: 'Spammer', text: 'Msg 1', sessionId: 'rot-sess-1' }
        });
        assert.equal(r1.statusCode, 201);

        // Rotate sessionId from SAME IP within 30s -> blocked by slow mode (429)
        fakeTime += 2000;
        const r2 = await invokeRoute(assRouter, 'POST', '/comment', {
            ip: '10.0.9.9',
            body: { id: 'ass-db-1', name: 'Spammer', text: 'Msg 2 rotated', sessionId: 'rot-sess-2' }
        });
        assert.equal(r2.statusCode, 429);
        assert.equal(r2.jsonBody.code, 'SLOW_MODE');

        // Wait past 30s -> Msg 2 succeeds (2/2 daily limit for IP 10.0.9.9)
        fakeTime += 31000;
        const r3 = await invokeRoute(assRouter, 'POST', '/comment', {
            ip: '10.0.9.9',
            body: { id: 'ass-db-1', name: 'Spammer', text: 'Msg 2 after wait', sessionId: 'rot-sess-2' }
        });
        assert.equal(r3.statusCode, 201);

        // Wait past 30s again and rotate sessionId -> hits daily limit (429 DAILY_LIMIT)
        fakeTime += 31000;
        const r4 = await invokeRoute(assRouter, 'POST', '/comment', {
            ip: '10.0.9.9',
            body: { id: 'ass-db-1', name: 'Spammer', text: 'Msg 3 over daily limit', sessionId: 'rot-sess-3' }
        });
        assert.equal(r4.statusCode, 429);
        assert.equal(r4.jsonBody.code, 'DAILY_LIMIT');
    } finally {
        Date.now = origNow;
    }

    // (D) incrementAssignmentMetric checks DB update errors (500) AND survives restart for assignment with NO DB row
    failDbUpdate = true;
    const metricErrRes = await invokeRoute(assRouter, 'POST', '/metric', {
        ip: '10.0.2.1',
        body: { id: 'ass-db-1', metric: 'view', slot: 'default', sessionId: 'm-err-1' }
    });
    assert.equal(metricErrRes.statusCode, 500);
    failDbUpdate = false;

    const catOnlyMetric = await invokeRoute(assRouter, 'POST', '/metric', {
        ip: '10.0.2.2',
        body: { id: 'ass-cat-only', metric: 'view', slot: 'default', sessionId: 'm-cat-1' }
    });
    assert.equal(catOnlyMetric.statusCode, 200);
    assert.equal(catOnlyMetric.jsonBody.views, 11);

    // Simulate process restart: wipe in-memory cache + overlay and confirm count survives
    catalogStore.resetForTests();
    const afterRestartMetrics = await catalogStore.getAssignmentMetrics(['dsa']);
    assert.equal(afterRestartMetrics['ass-cat-only'].views, 11);

    // (E) Admin bypass on comments OFF + rapid admin posts not rate-limited; student remains blocked (403)
    const offRes = await invokeRoute(catRouter, 'POST', '/settings', {
        headers: { authorization: 'Bearer admin-jwt' },
        body: { comments: { enabled: false, hideExistingWhenOff: false, slowModeSeconds: 60, maxPerUserPerAssignmentPerDay: 1, holdForReview: true } }
    });
    assert.equal(offRes.statusCode, 200);

    const stuBlockedOff = await invokeRoute(assRouter, 'POST', '/comment', {
        ip: '10.0.8.8',
        body: { id: 'ass-db-1', name: 'Student', text: 'Should get 403 when comments OFF', sessionId: 'stu-off-1' }
    });
    assert.equal(stuBlockedOff.statusCode, 403);
    assert.equal(stuBlockedOff.jsonBody.code, 'COMMENTS_DISABLED');

    const adminPostOff = await invokeRoute(assRouter, 'POST', '/comment', {
        ip: '10.0.8.1',
        headers: { authorization: 'Bearer admin-jwt' },
        body: { id: 'ass-db-1', name: 'Admin', text: 'Official admin note while comments OFF', sessionId: 'adm-off-1' }
    });
    assert.equal(adminPostOff.statusCode, 201);
    assert.equal(adminPostOff.jsonBody.pending, false);
    assert.ok(adminPostOff.jsonBody.comments.some(c => c.id === adminPostOff.jsonBody.comment.id && c.status === 'approved'));

    // Visible on GET /comments (public when hideExistingWhenOff is false, and admin)
    const pubCheckOff = await invokeRoute(assRouter, 'GET', '/comments', { query: { id: 'ass-db-1' } });
    assert.equal(pubCheckOff.statusCode, 200);
    assert.ok(pubCheckOff.jsonBody.commentsByAssignment['ass-db-1'].some(c => c.id === adminPostOff.jsonBody.comment.id));

    // Rapid subsequent admin posts from same IP & sessionId bypass slowModeSeconds=60 and maxPerUserPerAssignmentPerDay=1
    for (let k = 1; k <= 3; k++) {
        const rapidAdm = await invokeRoute(assRouter, 'POST', '/comment', {
            ip: '10.0.8.1',
            headers: { authorization: 'Bearer admin-jwt' },
            body: { id: 'ass-db-1', name: 'Admin', text: `Rapid admin announcement #${k}`, sessionId: 'adm-off-1' }
        });
        assert.equal(rapidAdm.statusCode, 201);
        assert.equal(rapidAdm.jsonBody.pending, false);
    }
});

test('CORS preflight OPTIONS allows X-Client-Session and all frontend custom request headers', async () => {
    const http = require('node:http');
    const Module = require('module');
    const serverPath = path.join(__dirname, '../server.js');
    const dotenvStub = { config: () => ({ parsed: {} }) };
    const helmetStub = () => (_req, _res, next) => next && next();
    const routerNoop = (_req, _res, next) => next && next();

    let capturedCorsOptions = null;
    const middlewares = [];
    const expressStub = () => ({
        set() {},
        use(fn) {
            if (typeof fn === 'function') middlewares.push(fn);
        },
        get() {}
    });
    expressStub.json = () => (_req, _res, next) => next && next();
    expressStub.urlencoded = () => (_req, _res, next) => next && next();

    const corsStub = (opts) => {
        capturedCorsOptions = opts;
        const allowedList = Array.isArray(opts.allowedHeaders) ? opts.allowedHeaders : [];
        const allowedLower = new Set(allowedList.map(h => String(h).toLowerCase()));
        return (req, res, next) => {
            const origin = req.headers.origin;
            opts.origin(origin, (err, allowed) => {
                if (err || !allowed) {
                    res.statusCode = 403;
                    res.end();
                    return;
                }
                if (origin) res.setHeader('Access-Control-Allow-Origin', origin);
                if (opts.credentials) res.setHeader('Access-Control-Allow-Credentials', 'true');
                if (req.method === 'OPTIONS') {
                    const reqHeaders = String(req.headers['access-control-request-headers'] || '')
                        .split(',')
                        .map(h => h.trim().toLowerCase())
                        .filter(Boolean);
                    const missing = reqHeaders.filter(h => !allowedLower.has(h));
                    if (opts.methods) res.setHeader('Access-Control-Allow-Methods', opts.methods.join(','));
                    if (missing.length > 0) {
                        res.statusCode = 403;
                        res.end(`Disallowed CORS headers: ${missing.join(',')}`);
                        return;
                    }
                    res.setHeader('Access-Control-Allow-Headers', allowedList.join(','));
                    res.statusCode = 204;
                    res.end();
                    return;
                }
                if (next) next();
            });
        };
    };

    const origLoad = Module._load;
    const origJwtSecret = process.env.JWT_SECRET;
    process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-cors-jwt-secret';

    const cachedKeysToClear = [
        serverPath,
        path.join(__dirname, '../routes/authRoutes.js'),
        path.join(__dirname, '../routes/assignmentRoutes.js'),
        path.join(__dirname, '../routes/subjectRoutes.js'),
        path.join(__dirname, '../routes/catalogRoutes.js'),
        path.join(__dirname, '../middleware/errorMiddleware.js')
    ];
    for (const k of cachedKeysToClear) delete require.cache[k];

    Module._load = function (request, parent, isMain) {
        if (request === 'dotenv') return dotenvStub;
        if (request === 'express') return expressStub;
        if (request === 'cors') return corsStub;
        if (request === 'helmet') return helmetStub;
        if (parent && parent.filename === serverPath) {
            if (request.startsWith('./routes/')) return routerNoop;
            if (request === './middleware/errorMiddleware') {
                return { notFoundHandler: routerNoop, errorHandler: routerNoop };
            }
        }
        return origLoad.apply(this, arguments);
    };

    try {
        require(serverPath);
    } finally {
        Module._load = origLoad;
        if (origJwtSecret === undefined) delete process.env.JWT_SECRET;
        else process.env.JWT_SECRET = origJwtSecret;
        for (const k of cachedKeysToClear) delete require.cache[k];
    }

    assert.ok(capturedCorsOptions, 'server.js should pass corsOptions to cors()');
    const configuredLower = capturedCorsOptions.allowedHeaders.map(h => h.toLowerCase());
    assert.ok(configuredLower.includes('x-client-session'), 'corsOptions.allowedHeaders must include X-Client-Session');
    assert.ok(configuredLower.includes('authorization'), 'corsOptions.allowedHeaders must include Authorization');
    assert.ok(configuredLower.includes('content-type'), 'corsOptions.allowedHeaders must include Content-Type');

    // Also audit every custom header sent via fetch() across frontend JS files
    const frontendDirs = ['assets', 'login', 'assignments'];
    const sentHeaderNames = new Set();
    for (const dir of frontendDirs) {
        const absDir = path.join(__dirname, '../..', dir);
        for (const entry of fs.readdirSync(absDir)) {
            if (!entry.endsWith('.js')) continue;
            const src = fs.readFileSync(path.join(absDir, entry), 'utf8');
            for (const m of src.matchAll(/headers\s*:\s*\{([\s\S]*?)\}/g)) {
                for (const keyMatch of m[1].matchAll(/['"]([A-Za-z0-9-]+)['"]\s*:/g)) {
                    sentHeaderNames.add(keyMatch[1].toLowerCase());
                }
            }
            for (const m of src.matchAll(/headers\[['"]([A-Za-z0-9-]+)['"]\]\s*=/g)) {
                sentHeaderNames.add(m[1].toLowerCase());
            }
        }
    }
    for (const hdr of sentHeaderNames) {
        assert.ok(configuredLower.includes(hdr), `Frontend header "${hdr}" must be present in server.js CORS allowedHeaders`);
    }

    // Exercise actual OPTIONS preflight HTTP request through captured CORS middleware
    const srv = http.createServer((req, res) => {
        let i = 0;
        const step = () => {
            if (i < middlewares.length) {
                middlewares[i++](req, res, step);
            } else {
                res.statusCode = 200;
                res.end('ok');
            }
        };
        step();
    });

    await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve));
    try {
        const { port } = srv.address();
        for (const endpoint of ['/api/assignments/comment', '/api/assignments/metric']) {
            const preflightRes = await fetch(`http://127.0.0.1:${port}${endpoint}`, {
                method: 'OPTIONS',
                headers: {
                    Origin: 'https://notes.nmietworks.workers.dev',
                    'Access-Control-Request-Method': 'POST',
                    'Access-Control-Request-Headers': 'content-type,x-client-session'
                }
            });
            assert.equal(preflightRes.status, 204);
            assert.equal(preflightRes.headers.get('access-control-allow-origin'), 'https://notes.nmietworks.workers.dev');
            const allowHeaders = String(preflightRes.headers.get('access-control-allow-headers') || '').toLowerCase();
            assert.ok(allowHeaders.split(',').map(s => s.trim()).includes('x-client-session'),
                `Expected Access-Control-Allow-Headers on ${endpoint} preflight to contain x-client-session, got "${allowHeaders}"`);
            assert.ok(allowHeaders.split(',').map(s => s.trim()).includes('content-type'),
                `Expected Access-Control-Allow-Headers on ${endpoint} preflight to contain content-type, got "${allowHeaders}"`);
        }
    } finally {
        await new Promise((resolve) => srv.close(resolve));
    }
});

test('Slot comments (question/solution): isolated threads, legacy fallback, daily limit per assignment, admin moderation & publish preservation', async () => {
    const adminPath = path.join(__dirname, '../config/supabaseAdmin.js');
    const storePath = path.join(__dirname, '../utils/catalogStore.js');
    const authMwPath = path.join(__dirname, '../middleware/authMiddleware.js');
    const tokenUtilsPath = path.join(__dirname, '../utils/tokenUtils.js');
    const assRoutesPath = path.join(__dirname, '../routes/assignmentRoutes.js');
    const catRoutesPath = path.join(__dirname, '../routes/catalogRoutes.js');
    const Module = require('module');

    let storedCatalog = {
        schema_version: 2,
        catalog_version: 20,
        updated_at: '2026-12-15T04:00:00.000Z',
        updated_by: 'admin',
        branches: [{ code: 'CE', name: 'CE', order: 1 }],
        semesters: [{ id: 'Semester 2', name: 'Semester 2', order: 1 }],
        subjects: [{ id: 'dsa', code: 'CE25PCC-202', title: 'Data Structure [DS]', branches: ['CE'], semester: 'Semester 2', chapters: [] }],
        assignments: [
            {
                id: 'ass-slot-1',
                subject_key: 'dsa',
                chapter_id: 'dsa-u1',
                num: 1,
                title: 'Slot Comment Assignment',
                question_file: 'Q1.pdf',
                answer_file: 'S1.pdf',
                question_data_url: 'https://example.supabase.co/storage/v1/object/public/academic-files/q1.pdf',
                answer_data_url: 'https://example.supabase.co/storage/v1/object/public/academic-files/s1.pdf',
                views: 12,
                downloads: 4,
                comments: [
                    {
                        id: 'cmt_legacy_noslot',
                        name: 'Legacy Student',
                        text: 'Old comment saved before slot field existed',
                        date: 'Dec 10, 2026',
                        createdAt: '2026-12-10T10:00:00.000Z',
                        status: 'approved'
                    }
                ]
            }
        ],
        docs: {},
        deleted_keys_global: [],
        settings: {
            comments: {
                enabled: true,
                slowModeSeconds: 0,
                maxPerUserPerAssignmentPerDay: 50,
                holdForReview: false,
                hideExistingWhenOff: false
            }
        }
    };

    const dbRow = {
        id: 'ass-slot-1',
        subject_key: 'dsa',
        title: 'Slot Comment Assignment',
        views: 12,
        downloads: 4,
        comments: JSON.parse(JSON.stringify(storedCatalog.assignments[0].comments))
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
                            return {
                                data: Buffer.from(JSON.stringify({
                                    catalog_version: storedCatalog.catalog_version,
                                    updated_at: storedCatalog.updated_at,
                                    updated_by: storedCatalog.updated_by
                                })),
                                error: null
                            };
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
                            data: table === 'assignments' && val === dbRow.id
                                ? { ...dbRow, comments: JSON.parse(JSON.stringify(dbRow.comments)) }
                                : null,
                            error: null
                        })
                    }),
                    then: (resolve) => {
                        if (table === 'assignments') {
                            return resolve({ data: [{ ...dbRow, comments: JSON.parse(JSON.stringify(dbRow.comments)) }], error: null });
                        }
                        return resolve({ data: [], error: null });
                    }
                }),
                update: (patch) => ({
                    eq: async (col, val) => {
                        if (table === 'assignments' && val === dbRow.id) {
                            Object.assign(dbRow, patch);
                        }
                        return { error: null };
                    }
                }),
                upsert: async (row) => {
                    if (table === 'assignments' && row && row.id === dbRow.id) {
                        Object.assign(dbRow, row);
                    }
                    return { error: null };
                },
                delete: () => ({ in: async () => ({ error: null }) })
            })
        }
    };

    delete require.cache[storePath];
    delete require.cache[assRoutesPath];
    delete require.cache[catRoutesPath];
    delete require.cache[authMwPath];
    delete require.cache[tokenUtilsPath];

    require.cache[authMwPath] = {
        id: authMwPath,
        filename: authMwPath,
        loaded: true,
        exports: {
            protect: (req, res, next) => {
                if (req.headers && req.headers.authorization === 'Bearer admin-jwt') {
                    req.user = { username: 'admin', isAdmin: true };
                    return next();
                }
                return res.status(401).json({ success: false, message: 'Unauthorized' });
            },
            requireAdmin: (req, res, next) => {
                if (req.user && req.user.isAdmin) return next();
                return res.status(403).json({ success: false, message: 'Forbidden' });
            }
        }
    };
    require.cache[tokenUtilsPath] = {
        id: tokenUtilsPath,
        filename: tokenUtilsPath,
        loaded: true,
        exports: {
            verifyToken: (tok) => tok === 'admin-jwt' ? { username: 'admin', isAdmin: true } : null
        }
    };

    const origLoad = Module._load;
    const makeFakeExpress = () => {
        const exp = () => ({});
        exp.Router = () => {
            const r = { routes: [] };
            ['get', 'post', 'put', 'delete'].forEach((method) => {
                r[method] = (p, ...handlers) => r.routes.push({ method: method.toUpperCase(), path: p, handlers });
            });
            return r;
        };
        return exp;
    };
    let catalogStore, assRouter, catRouter;
    Module._load = function (request, parent, isMain) {
        if (request === 'express') return makeFakeExpress();
        if (request === 'multer') {
            const m = () => ({ single: () => (_req, _res, next) => next() });
            m.memoryStorage = () => ({});
            return m;
        }
        return origLoad.apply(this, arguments);
    };
    try {
        catalogStore = require(storePath);
        catalogStore.resetForTests();
        assRouter = require(assRoutesPath);
        catRouter = require(catRoutesPath);
    } finally {
        Module._load = origLoad;
    }

    async function invokeRoute(router, method, routePath, { body = {}, query = {}, headers = {}, ip = '10.20.30.40' } = {}) {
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

    // 1. Legacy comment without slot resolves to 'question'; Solution count = 0
    const initialGet = await invokeRoute(assRouter, 'GET', '/comments', { query: { id: 'ass-slot-1' } });
    assert.equal(initialGet.statusCode, 200);
    assert.equal(initialGet.jsonBody.commentsByAssignment['ass-slot-1'].length, 1);
    assert.equal(initialGet.jsonBody.commentsByAssignment['ass-slot-1'][0].slot, 'question');
    assert.equal(initialGet.jsonBody.commentsBySlot['ass-slot-1'].question.length, 1);
    assert.equal(initialGet.jsonBody.commentsBySlot['ass-slot-1'].solution.length, 0);

    // 2. Invalid slot on POST /comment -> 400
    const badSlotPost = await invokeRoute(assRouter, 'POST', '/comment', {
        body: { id: 'ass-slot-1', name: 'Bad', text: 'Invalid slot', slot: 'notes', sessionId: 's-bad' }
    });
    assert.equal(badSlotPost.statusCode, 400);

    // 3. Post Question comment -> only Q thread increases; S remains 0
    const postQ = await invokeRoute(assRouter, 'POST', '/comment', {
        ip: '10.20.30.1',
        body: { id: 'ass-slot-1', name: 'Riya', text: 'Clarify step 2 in Q1', slot: 'question', sessionId: 's-q1' }
    });
    assert.equal(postQ.statusCode, 201);
    assert.equal(postQ.jsonBody.slot, 'question');
    assert.equal(postQ.jsonBody.comment.slot, 'question');
    assert.equal(postQ.jsonBody.commentsBySlot.question.length, 2);
    assert.equal(postQ.jsonBody.commentsBySlot.solution.length, 0);

    // 4. Post Solution comment -> only S thread increases; Q remains 2
    const postS = await invokeRoute(assRouter, 'POST', '/comment', {
        ip: '10.20.30.2',
        body: { id: 'ass-slot-1', name: 'Aman', text: 'Complexity in Solution should be O(n)', slot: 'solution', sessionId: 's-s1' }
    });
    assert.equal(postS.statusCode, 201);
    assert.equal(postS.jsonBody.slot, 'solution');
    assert.equal(postS.jsonBody.comment.slot, 'solution');
    assert.equal(postS.jsonBody.commentsBySlot.question.length, 2);
    assert.equal(postS.jsonBody.commentsBySlot.solution.length, 1);

    // 5. Legacy client POST without slot -> defaults to 'question'
    const postDefault = await invokeRoute(assRouter, 'POST', '/comment', {
        ip: '10.20.30.3',
        body: { id: 'ass-slot-1', name: 'OldClient', text: 'Posted without slot field', sessionId: 's-old' }
    });
    assert.equal(postDefault.statusCode, 201);
    assert.equal(postDefault.jsonBody.slot, 'question');
    assert.equal(postDefault.jsonBody.commentsBySlot.question.length, 3);
    assert.equal(postDefault.jsonBody.commentsBySlot.solution.length, 1);

    // 6. Simulate reload + verify GET ?slot=question & GET ?slot=solution filtering
    catalogStore.resetForTests();
    const afterReloadQ = await invokeRoute(assRouter, 'GET', '/comments', { query: { id: 'ass-slot-1', slot: 'question' } });
    assert.equal(afterReloadQ.statusCode, 200);
    assert.equal(afterReloadQ.jsonBody.commentsByAssignment['ass-slot-1'].length, 3);
    assert.ok(afterReloadQ.jsonBody.commentsByAssignment['ass-slot-1'].every(c => c.slot === 'question'));
    assert.equal(afterReloadQ.jsonBody.commentsBySlot['ass-slot-1'].question.length, 3);
    assert.equal(afterReloadQ.jsonBody.commentsBySlot['ass-slot-1'].solution.length, 1);

    const afterReloadS = await invokeRoute(assRouter, 'GET', '/comments', { query: { id: 'ass-slot-1', slot: 'solution' } });
    assert.equal(afterReloadS.statusCode, 200);
    assert.equal(afterReloadS.jsonBody.commentsByAssignment['ass-slot-1'].length, 1);
    assert.equal(afterReloadS.jsonBody.commentsByAssignment['ass-slot-1'][0].slot, 'solution');
    assert.equal(afterReloadS.jsonBody.commentsByAssignment['ass-slot-1'][0].text, 'Complexity in Solution should be O(n)');

    // 7. Admin settings: daily limit counts per assignment total (NOT per slot) + slow mode spans slots
    await invokeRoute(catRouter, 'POST', '/settings', {
        headers: { authorization: 'Bearer admin-jwt' },
        body: { comments: { enabled: true, slowModeSeconds: 0, maxPerUserPerAssignmentPerDay: 2, holdForReview: false } }
    });
    const limQ = await invokeRoute(assRouter, 'POST', '/comment', {
        ip: '10.20.99.9',
        body: { id: 'ass-slot-1', name: 'CounterUser', text: 'First Q within daily limit', slot: 'question', sessionId: 'lim-sess-1' }
    });
    assert.equal(limQ.statusCode, 201);
    const limS = await invokeRoute(assRouter, 'POST', '/comment', {
        ip: '10.20.99.9',
        body: { id: 'ass-slot-1', name: 'CounterUser', text: 'Second comment on S counts toward assignment total', slot: 'solution', sessionId: 'lim-sess-1' }
    });
    assert.equal(limS.statusCode, 201);
    const limOver = await invokeRoute(assRouter, 'POST', '/comment', {
        ip: '10.20.99.9',
        body: { id: 'ass-slot-1', name: 'CounterUser', text: 'Third attempt on S must hit DAILY_LIMIT', slot: 'solution', sessionId: 'lim-sess-2' }
    });
    assert.equal(limOver.statusCode, 429);
    assert.equal(limOver.jsonBody.code, 'DAILY_LIMIT');

    // 8. Admin moderation per slot (holdForReview ON -> approve S pending, delete Q pending)
    await invokeRoute(catRouter, 'POST', '/settings', {
        headers: { authorization: 'Bearer admin-jwt' },
        body: { comments: { enabled: true, slowModeSeconds: 0, maxPerUserPerAssignmentPerDay: 20, holdForReview: true } }
    });
    const pendQRes = await invokeRoute(assRouter, 'POST', '/comment', {
        ip: '10.20.50.1',
        body: { id: 'ass-slot-1', name: 'ModTest', text: 'Pending Q comment to delete', slot: 'question', sessionId: 'mod-q' }
    });
    const pendSRes = await invokeRoute(assRouter, 'POST', '/comment', {
        ip: '10.20.50.2',
        body: { id: 'ass-slot-1', name: 'ModTest', text: 'Pending S comment to approve', slot: 'solution', sessionId: 'mod-s' }
    });
    assert.equal(pendQRes.jsonBody.pending, true);
    assert.equal(pendSRes.jsonBody.pending, true);
    const pendQId = pendQRes.jsonBody.comment.id;
    const pendSId = pendSRes.jsonBody.comment.id;

    // Public should NOT see pending items in either slot yet (Q=4 approved, S=2 approved)
    const pubBeforeMod = await invokeRoute(assRouter, 'GET', '/comments', { query: { id: 'ass-slot-1' } });
    assert.equal(pubBeforeMod.jsonBody.commentsBySlot['ass-slot-1'].question.length, 4);
    assert.equal(pubBeforeMod.jsonBody.commentsBySlot['ass-slot-1'].solution.length, 2);

    // Admin approves Solution pending comment
    const appS = await invokeRoute(assRouter, 'POST', '/comment/approve', {
        headers: { authorization: 'Bearer admin-jwt' },
        body: { id: 'ass-slot-1', commentId: pendSId }
    });
    assert.equal(appS.statusCode, 200);
    // Admin deletes Question pending comment
    const delQ = await invokeRoute(assRouter, 'POST', '/comment/delete', {
        headers: { authorization: 'Bearer admin-jwt' },
        body: { id: 'ass-slot-1', commentId: pendQId }
    });
    assert.equal(delQ.statusCode, 200);

    const pubAfterMod = await invokeRoute(assRouter, 'GET', '/comments', { query: { id: 'ass-slot-1' } });
    assert.equal(pubAfterMod.jsonBody.commentsBySlot['ass-slot-1'].question.length, 4);
    assert.equal(pubAfterMod.jsonBody.commentsBySlot['ass-slot-1'].solution.length, 3);
    assert.ok(pubAfterMod.jsonBody.commentsBySlot['ass-slot-1'].solution.some(c => c.id === pendSId && c.status === 'approved'));
    assert.equal(pubAfterMod.jsonBody.commentsBySlot['ass-slot-1'].question.some(c => c.id === pendQId), false);

    // 9. Publish older draft AFTER comments -> preserves both Question and Solution slot comments
    const staleDraft = JSON.parse(JSON.stringify(storedCatalog));
    staleDraft.assignments[0].title = 'Published Updated Title';
    staleDraft.assignments[0].comments = []; // stale draft without post-open comments
    const pubRes = await invokeRoute(catRouter, 'POST', '/publish', {
        headers: { authorization: 'Bearer admin-jwt' },
        body: { data: staleDraft, expectedVersion: storedCatalog.catalog_version }
    });
    assert.equal(pubRes.statusCode, 200);
    const afterPublish = await invokeRoute(assRouter, 'GET', '/comments', { query: { id: 'ass-slot-1' } });
    assert.equal(afterPublish.jsonBody.commentsBySlot['ass-slot-1'].question.length, 4);
    assert.equal(afterPublish.jsonBody.commentsBySlot['ass-slot-1'].solution.length, 3);
    assert.ok(afterPublish.jsonBody.commentsBySlot['ass-slot-1'].question.some(c => c.id === 'cmt_legacy_noslot' && c.slot === 'question'));
    assert.ok(afterPublish.jsonBody.commentsBySlot['ass-slot-1'].solution.some(c => c.id === pendSId && c.slot === 'solution'));
});

test('Popup layering z-index hierarchy and admin-only header Settings gear across all pages', () => {
    const stylesCss = fs.readFileSync(path.join(__dirname, '../../assets/styles.css'), 'utf8');
    const viewerCss = fs.readFileSync(path.join(__dirname, '../../assets/viewer.css'), 'utf8');
    const assCss = fs.readFileSync(path.join(__dirname, '../../assignments/assignments.css'), 'utf8');
    const aiCss = fs.readFileSync(path.join(__dirname, '../../assets/ai-assistant.css'), 'utf8');
    const loginHtml = fs.readFileSync(path.join(__dirname, '../../index.html'), 'utf8');
    const viewerHtml = fs.readFileSync(path.join(__dirname, '../../notes/viewer.html'), 'utf8');
    const assHtml = fs.readFileSync(path.join(__dirname, '../../assignments/assignments.html'), 'utf8');

    // 1. Consistent global z-index stacking invariants:
    //    page/drawers (<=1900) < modals (3000..3200) < confirm dialogs (4000) < toasts (5000)
    assert.ok(!/z-index:\s*99999\s*;/.test(stylesCss), 'styles.css must not use legacy z-index: 99999 on modals');
    assert.ok(!/z-index:\s*10000\s*!important/.test(stylesCss), 'mobile home-sidebar must sit below modals, not 10000');
    assert.ok(!/z-index:\s*99999/.test(viewerCss), 'viewer.css full-site preview must not use z-index: 99999 above modals');
    assert.ok(!/z-index:\s*100000/.test(viewerCss), 'viewer.css floating pill must not sit above modals/toasts');

    // Drawers/panels <= 1900
    assert.ok(/\.study-ai-backdrop[\s\S]*?z-index:\s*1900/.test(aiCss));
    assert.ok(/\.comment-modal-backdrop[\s\S]*?z-index:\s*1800/.test(assCss));

    // Modals 3000..3200
    assert.ok(/\.admin-upload-backdrop[\s\S]*?z-index:\s*3000/.test(stylesCss));
    assert.ok(/\.admin-login-backdrop[\s\S]*?z-index:\s*3200/.test(stylesCss));
    assert.ok(/\.modal-backdrop[\s\S]*?z-index:\s*3000/.test(viewerCss));
    assert.ok(/\.admin-upload-backdrop[\s\S]*?z-index:\s*3000/.test(assCss));
    assert.ok(/\.full-view-backdrop[\s\S]*?z-index:\s*3000/.test(assCss));

    // Confirm dialogs 4000 (above all modals including Manage Semesters)
    assert.ok(/#confirmModalBackdrop[\s\S]*?z-index:\s*4000\s*!important/.test(stylesCss));
    assert.ok(/#confirmModalBackdrop[\s\S]*?z-index:\s*4000\s*!important/.test(viewerCss));
    assert.ok(/#confirmModalBackdrop[\s\S]*?z-index:\s*4000\s*!important/.test(assCss));
    assert.equal(viewerHtml.includes('id="confirmModalBackdrop" role="dialog" aria-modal="true" style="display:none; z-index: 2000;"'), false,
        'viewer.html must not hardcode inline z-index: 2000 on confirmModalBackdrop');
    assert.ok(loginHtml.includes('confirm-backdrop-overlay" id="confirmModalBackdrop"'));

    // Confirm modal sits after semester modal in DOM as well
    const semPos = loginHtml.indexOf('id="semesterModalBackdrop"');
    const confPos = loginHtml.indexOf('id="confirmModalBackdrop"');
    assert.ok(semPos > 0 && confPos > semPos, 'confirmModalBackdrop must follow semesterModalBackdrop in index.html');

    // Toasts 5000 (highest overlay)
    assert.ok(/#toast[\s\S]*?z-index:\s*5000\s*!important/.test(stylesCss));
    assert.ok(/\.toast[\s\S]*?z-index:\s*5000\s*!important/.test(viewerCss));
    assert.ok(/\.toast-notification[\s\S]*?z-index:\s*5000\s*!important/.test(assCss));

    // 2. Single header Admin Settings gear button present across Homepage, Viewer & Assignments (hidden by default)
    for (const [name, html] of [['login/index.html', loginHtml], ['notes/viewer.html', viewerHtml], ['assignments/assignments.html', assHtml]]) {
        assert.ok(html.includes('id="headerAdminSettingsBtn"'), `${name} must include headerAdminSettingsBtn`);
        assert.ok(html.includes('id="headerAdminSettingsBtn" class="header-settings-btn" style="display: none;"'),
            `${name} headerAdminSettingsBtn must start hidden for public/logged-out users`);
    }
    assert.equal(loginHtml.includes('id="openAdminSettingsBtn"'), false,
        'legacy subjects-header openAdminSettingsBtn must be removed so there is only one entry point');
    assert.equal(loginHtml.includes('id="adminSettingsModalBackdrop"'), false,
        'adminSettingsModalBackdrop should be injected once via shared auth-modal.js');

    // 3. authService.updateHeaderUI hides gear for logged-out/student and shows inline-flex ONLY for admin
    const settingsBtnMock = { id: 'headerAdminSettingsBtn', style: { display: 'none' }, setAttribute() {}, querySelector() {} };
    const adminToggleMock = { id: 'adminToggleBtn', classList: { add() {}, remove() {} }, setAttribute() {} };
    let currentMockUser = null;
    let currentMockToken = null;
    const headerDocMock = {
        readyState: 'complete',
        visibilityState: 'visible',
        addEventListener: () => {},
        querySelector: (sel) => (sel === '.header-right-actions' ? { insertBefore() {}, appendChild() {} } : null),
        querySelectorAll: () => [],
        getElementById: (id) => {
            if (id === 'headerAdminSettingsBtn') return settingsBtnMock;
            if (id === 'adminToggleBtn') return adminToggleMock;
            return null;
        },
        createElement: () => ({ style: {}, classList: { add() {}, remove() {} }, setAttribute() {} })
    };
    const sandboxWin = {
        location: { hostname: 'localhost', pathname: '/login/index.html', origin: 'http://localhost:4173' },
        navigator: { onLine: true },
        localStorage: {
            getItem: (k) => {
                if (k === 'enh_auth_token') return currentMockToken;
                if (k === 'enh_auth_user') return currentMockUser ? JSON.stringify(currentMockUser) : null;
                return null;
            },
            setItem: () => {},
            removeItem: () => {}
        },
        sessionStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
        addEventListener: () => {},
        dispatchEvent: () => {},
        CustomEvent: function CustomEvent(t, i) { this.type = t; this.detail = i && i.detail; },
        API_BASE_URL: 'http://localhost:5000',
        getApiUrl: (ep) => `http://localhost:5000${ep}`
    };
    sandboxWin.window = sandboxWin;
    const ctx = vm.createContext({
        window: sandboxWin,
        document: headerDocMock,
        localStorage: sandboxWin.localStorage,
        sessionStorage: sandboxWin.sessionStorage,
        navigator: sandboxWin.navigator,
        fetch: async () => ({ ok: true, status: 200, json: async () => ({}) }),
        AbortController: globalThis.AbortController,
        CustomEvent: sandboxWin.CustomEvent,
        setTimeout, clearTimeout, setInterval: () => 1, clearInterval: () => {}, console
    });
    vm.runInContext(fs.readFileSync(path.join(__dirname, '../../assets/auth.js'), 'utf8'), ctx, { filename: 'assets/auth.js' });

    // Logged out -> hidden
    sandboxWin.authService.updateHeaderUI();
    assert.equal(settingsBtnMock.style.display, 'none');

    // Spoofed localStorage is_admin without verified server session -> hidden
    currentMockToken = 'stu.jwt';
    currentMockUser = { username: 'student1', is_admin: true };
    sandboxWin.authService.updateHeaderUI();
    assert.equal(settingsBtnMock.style.display, 'none');

    // Non-admin verified student -> hidden
    sandboxWin.authService.saveSession('stu.jwt', { username: 'student1', is_admin: false });
    assert.equal(settingsBtnMock.style.display, 'none');

    // Verified Admin -> visible
    sandboxWin.authService.saveSession('adm.jwt', { username: 'admin', is_admin: true });
    assert.equal(settingsBtnMock.style.display, 'inline-flex');
});

test('Assignments Question and Solution panels both show admin Update in Download/Share/Comment/Update order and update their own slot PDF', async () => {
    const assJs = fs.readFileSync(path.join(__dirname, '../../assignments/assignments.js'), 'utf8');

    // Verify adminUpdateBtnHtml applies to both Question and Solution panels (not gated by isAnswer)
    assert.equal(assJs.includes('isAdmin && isAnswer && hasMedia'), false,
        'Update button must not be restricted to isAnswer only');
    assert.ok(assJs.includes('admin-update-pdf-btn admin-upload-solution-btn'),
        'Both Question and Solution panels should render .admin-update-pdf-btn');
    assert.ok(assJs.includes('data-slot="${escapeHtml(commentSlot)}" title="${isAnswer ? \'Replace Solution PDF\' : \'Replace Question PDF\'}"'),
        'Each panel Update button must carry its own slot and Replace title');

    // Verify action-btn-group renders buttons in exact order: Download -> Share -> Comment -> Update
    const groupMatch = assJs.match(/<div class="action-btn-group">([\s\S]*?)<\/div>/);
    assert.ok(groupMatch, 'action-btn-group markup must exist in buildAssignmentPanelHtml');
    const groupBody = groupMatch[1];
    const dlIdx = groupBody.indexOf('${primaryDownloadBtnHtml}');
    const shIdx = groupBody.indexOf('share-btn');
    const cmtIdx = groupBody.indexOf('${commentControlsHtml}');
    const updIdx = groupBody.indexOf('${adminUpdateBtnHtml}');
    assert.ok(dlIdx >= 0 && shIdx > dlIdx && cmtIdx > shIdx && updIdx > cmtIdx,
        'Button order in action-btn-group must be Download, Share, Comment, Update');

    // Simulate DOM + updatePanelPdf behavior for public vs admin on both Question & Solution panels
    const panelStart = assJs.indexOf('function buildAssignmentPanelHtml(');
    const panelEnd = assJs.indexOf('function syncCardViewModeClasses(');
    assert.ok(panelStart >= 0 && panelEnd > panelStart, 'buildAssignmentPanelHtml function should exist');
    const panelSrc = assJs.slice(panelStart, panelEnd);

    const updStart = assJs.indexOf('async updatePanelPdf(');
    const updEnd = assJs.indexOf('async updateSolution(');
    assert.ok(updStart >= 0 && updEnd > updStart, 'updatePanelPdf method should exist');
    const updSrc = assJs.slice(updStart, updEnd);

    const sandbox = {
        commentsSettingsState: { enabled: true, hideExistingWhenOff: false },
        escapeHtml: (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'),
        escapeHTML: (s) => String(s || ''),
        safeMediaUrl: (u) => u || '',
        getDisplayFileName: (f, _u, d) => f || d,
        getMediaKind: () => 'pdf',
        isMobilePdfFallbackBrowser: () => false,
        buildPanelMediaHtml: ({ safeUrl }) => `<iframe src="${safeUrl}"></iframe>`,
        normalizeCommentSlot: (raw) => (String(raw || '').toLowerCase() === 'solution' || String(raw || '').toLowerCase() === 'answer') ? 'solution' : 'question',
        formatFileSize: (b) => `${b} B`,
        requireAdmin: () => true,
        StorageManager: {
            uploadWithFallback: async (_bucket, storagePath) => `https://example.supabase.co/storage/v1/object/public/academic-files/${storagePath}`
        },
        window: { catalogDraft: { upsertAssignment() {} } }
    };
    vm.createContext(sandbox);
    vm.runInContext(panelSrc, sandbox);
    vm.runInContext(`var MockAssMgr = class { constructor(item) { this.subjectKey = 'dsa'; this.dbAssignments = [item]; this.saved = 0; } saveLocalCache() { this.saved++; } ${updSrc} }`, sandbox);

    const commonArgs = {
        assId: 'ass-dsa-1',
        assNum: 1,
        unitTag: 'Unit 1',
        assTitle: 'Linked List Assignment',
        chapterId: 'dsa-u1',
        counts: { views: 5, downloads: 2, pendingComments: 0 },
        commentsCount: 1
    };

    // Public/logged-out sees NO Update button on either panel
    const pubQ = sandbox.buildAssignmentPanelHtml({ ...commonArgs, slot: 'question', rawFile: 'Q1.pdf', rawUrl: 'https://x/q.pdf', isAdmin: false });
    const pubS = sandbox.buildAssignmentPanelHtml({ ...commonArgs, slot: 'answer', rawFile: 'S1.pdf', rawUrl: 'https://x/s.pdf', isAdmin: false });
    assert.equal(pubQ.includes('admin-update-pdf-btn'), false, 'Public must not see Update on Question panel');
    assert.equal(pubS.includes('admin-update-pdf-btn'), false, 'Public must not see Update on Solution panel');
    assert.equal(pubQ.includes('> Update') || pubQ.includes('</i> Update'), false);
    assert.equal(pubS.includes('> Update') || pubS.includes('</i> Update'), false);

    // Admin sees Update button on BOTH panels in exact order: Download, Share, Comment, Update
    const admQ = sandbox.buildAssignmentPanelHtml({ ...commonArgs, slot: 'question', rawFile: 'Q1.pdf', rawUrl: 'https://x/q.pdf', isAdmin: true });
    const admS = sandbox.buildAssignmentPanelHtml({ ...commonArgs, slot: 'answer', rawFile: 'S1.pdf', rawUrl: 'https://x/s.pdf', isAdmin: true });
    for (const [label, html, expectedSlot, expectedTitle] of [
        ['Question', admQ, 'data-slot="question"', 'Replace Question PDF'],
        ['Solution', admS, 'data-slot="solution"', 'Replace Solution PDF']
    ]) {
        assert.ok(html.includes('admin-update-pdf-btn'), `Admin must see Update on ${label} panel`);
        assert.ok(html.includes(expectedSlot), `${label} panel Update button must include ${expectedSlot}`);
        assert.ok(html.includes(expectedTitle), `${label} panel Update button must include "${expectedTitle}"`);
        const dPos = html.indexOf('download-btn');
        const sPos = html.indexOf('share-btn');
        const cPos = html.indexOf('comment-btn');
        const uPos = html.indexOf('admin-update-pdf-btn');
        assert.ok(dPos >= 0 && sPos > dPos && cPos > sPos && uPos > cPos,
            `${label} panel action buttons must be ordered Download, Share, Comment, Update`);
    }

    // Slot-specific update flow updates ONLY that slot's PDF
    const item = {
        id: 'ass-dsa-1',
        questionFile: 'Q1.pdf',
        questionDataUrl: 'https://x/q1.pdf',
        answerFile: 'S1.pdf',
        answerDataUrl: 'https://x/s1.pdf'
    };
    const mgr = new sandbox.MockAssMgr(item);
    await mgr.updatePanelPdf('ass-dsa-1', 'dsa-u1', { name: 'New_Question.pdf', size: 2048 }, 'question');
    assert.equal(item.questionFile, 'New_Question.pdf');
    assert.ok(item.questionDataUrl.includes('/questions/'));
    assert.equal(item.answerFile, 'S1.pdf', 'Question update must not modify Solution file');
    assert.equal(item.answerDataUrl, 'https://x/s1.pdf');

    await mgr.updatePanelPdf('ass-dsa-1', 'dsa-u1', { name: 'New_Solution.pdf', size: 4096 }, 'solution');
    assert.equal(item.answerFile, 'New_Solution.pdf');
    assert.ok(item.answerDataUrl.includes('/solutions/'));
    assert.equal(item.questionFile, 'New_Question.pdf', 'Solution update must not modify Question file');
});

test('Assignments mobile cleanup: compact single-row segmented control, no Chapters/Units box, inline pills only when units exist', () => {
    const assHtml = fs.readFileSync(path.join(__dirname, '../../assignments/assignments.html'), 'utf8');
    const assCss = fs.readFileSync(path.join(__dirname, '../../assignments/assignments.css'), 'utf8');
    const assJs = fs.readFileSync(path.join(__dirname, '../../assignments/assignments.js'), 'utf8');

    // (2) Single-row segmented control (Both | Questions | Answers), no tall block or duplicate column-header-banner
    assert.equal(assHtml.includes('Both (Side-by-Side)'), false, 'Tall "Both (Side-by-Side)" label must be replaced with "Both"');
    assert.equal(assHtml.includes('id="columnHeaderBanner"'), false, 'Duplicate big QUESTIONS/ANSWERS columnHeaderBanner must be removed');
    assert.equal(assHtml.includes('chevron-divider'), false, 'Chevron divider inside segmented bar must be removed');
    assert.ok(/data-view="both"[\s\S]*?>\s*<span class="tab-label">[\s\S]*?Both<\/span>/m.test(assHtml));
    assert.ok(/data-view="questions"[\s\S]*?Questions/.test(assHtml));
    assert.ok(/data-view="answers"[\s\S]*?Answers/.test(assHtml));
    assert.ok(assCss.includes('flex-direction: row !important;'), 'Mobile segmented bar must remain a single horizontal row');
    assert.ok(assCss.includes('flex-wrap: nowrap !important;'), 'Mobile resource switcher pills must fit in a single compact row');

    // (3) No 'Chapters / Units' box, no '0 Units' badge, inline unit pills hidden when subjectChapters is empty
    assert.equal(assHtml.includes('<span>Chapters / Units</span>'), false, '"Chapters / Units" box heading must be removed');
    assert.equal(assHtml.includes('class="chapter-nav-header"'), false, '.chapter-nav-header must be removed');
    assert.equal(assHtml.includes('id="totalChaptersBadge"'), false, '"0 Units" badge must be removed');
    assert.equal(assHtml.includes('class="chapter-nav-section"'), false, 'Boxed .chapter-nav-section must be replaced');
    assert.ok(assHtml.includes('id="chapterNavSection"'), 'Lightweight inline unit bar #chapterNavSection should exist');

    // Verify renderChapterNav behavior when subjectChapters is empty vs non-empty
    const fnStart = assJs.indexOf('function renderChapterNav(');
    const fnEnd = assJs.indexOf('// 8. Update Admin Upload Section UI');
    assert.ok(fnStart >= 0 && fnEnd > fnStart);
    const fnSrc = assJs.slice(fnStart, fnEnd).replace(/\n\s*\/\/ -+\s*$/, '');

    const makeEl = () => ({ style: { display: '' }, innerHTML: '', className: '', children: [], appendChild(c) { this.children.push(c); }, addEventListener() {} });
    const chapterSectionEl = makeEl();
    const pillsContainerEl = makeEl();

    const sb = {
        chapterNavSection: chapterSectionEl,
        chapterNavPills: pillsContainerEl,
        subjectKey: 'dsa',
        subjectChapters: [],
        activeChapterId: 'all',
        getCombinedAssignments: () => [{ id: 'a1', chapterId: 'dsa-u1' }, { id: 'a2', chapterId: 'dsa-u2' }],
        isAssignmentsDisabledForPublic: () => false,
        renderAssignments() {},
        updateUploadChapterDropdown() {},
        escapeHtml: (s) => String(s || ''),
        document: { createElement: () => makeEl() }
    };
    vm.createContext(sb);
    vm.runInContext(fnSrc, sb);

    // 0 units -> hidden, 0 pills rendered (no lonely 'All Chapters' pill)
    sb.renderChapterNav();
    assert.equal(chapterSectionEl.style.display, 'none');
    assert.equal(pillsContainerEl.children.length, 0);

    // Real units -> visible, compact 'All' + unit pills rendered
    sb.subjectChapters = [
        { id: 'dsa-u1', unit: 'Unit 1', name: 'Arrays' },
        { id: 'dsa-u2', unit: 'Unit 2', name: 'Trees' }
    ];
    sb.renderChapterNav();
    assert.equal(chapterSectionEl.style.display, '');
    assert.equal(pillsContainerEl.children.length, 3);
    assert.ok(pillsContainerEl.children[0].innerHTML.includes('>All<'));
    assert.ok(pillsContainerEl.children[1].innerHTML.includes('>Unit 1<'));
    assert.ok(pillsContainerEl.children[2].innerHTML.includes('>Unit 2<'));
});

test('Subject cards, desktop grid width, mobile auth header, and assignments mobile panels follow polish specs', () => {
    const rootDir = path.join(__dirname, '..', '..');
    const scriptCode = fs.readFileSync(path.join(rootDir, 'login', 'script.js'), 'utf8');
    const stylesCss = fs.readFileSync(path.join(rootDir, 'assets', 'styles.css'), 'utf8');
    const viewerCss = fs.readFileSync(path.join(rootDir, 'assets', 'viewer.css'), 'utf8');
    const authJs = fs.readFileSync(path.join(rootDir, 'assets', 'auth.js'), 'utf8');
    const indexHtml = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');
    const viewerHtml = fs.readFileSync(path.join(rootDir, 'notes', 'viewer.html'), 'utf8');
    const assignmentsHtml = fs.readFileSync(path.join(rootDir, 'assignments', 'assignments.html'), 'utf8');
    const assignmentsJs = fs.readFileSync(path.join(rootDir, 'assignments', 'assignments.js'), 'utf8');
    const assignmentsCss = fs.readFileSync(path.join(rootDir, 'assignments', 'assignments.css'), 'utf8');

    // 1 & 2. Single-row card badges and restored centered Coming Soon rows with right-end SOON pill
    const vm = require('vm');
    const classMatch = scriptCode.match(/class SubjectCard \{[\s\S]*?\n\}/);
    const helpersMatch = scriptCode.match(/function orderSubjectResourceSpecs[\s\S]*?\n\}/);
    assert.ok(classMatch && helpersMatch, 'SubjectCard and ordering helper should exist');
    const sandbox = {
        currentUser: null,
        state: {
            catalog: { subjects: [] },
            selectedBranches: [],
            activeBranch: 'All',
            selectedSemesters: [],
            activeSemester: 'All',
            selectedSubject: '',
            selectedResourceType: ''
        },
        normalizeSubjectCode: (value) => String(value || '').trim().toUpperCase(),
        escapeHTML: (value) => String(value || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'),
        sanitizeId: (value) => String(value || '').replace(/[^a-zA-Z0-9_-]/g, '_'),
        getSubjectAssignmentsCount: () => 0,
        getSubjectBranches: (subject) => Array.isArray(subject?.branches) ? subject.branches : ['CE'],
        getEffectiveSubjectMeta: (subject) => ({
            code: subject.code,
            name: subject.name,
            branches: subject.branches || ['CE'],
            semester: subject.semester || 4,
            branchesLabel: (subject.branches || ['CE']).join(' / '),
            semesterLabel: subject.semesterLabel || `Semester ${subject.semester || 4}`
        }),
        getEffectiveChapters: (subject) => Array.isArray(subject?.chapters) ? subject.chapters : [],
        isSubjectComingSoon: (subject) => Boolean(subject?.comingSoon),
        isResourceComingSoon: (subject, type) => Boolean(subject?.comingSoon || subject?.comingSoonResources?.[type])
    };
    vm.runInNewContext(helpersMatch[0] + '\n' + classMatch[0] + '\nthis.SubjectCard = SubjectCard;', sandbox);

    const card = new sandbox.SubjectCard({
        id: 'dms',
        code: 'DMS',
        title: 'Discrete Mathematics',
        branches: ['CE', 'CSE', 'IT'],
        semester: 'Semester 4',
        chapters: [{ id: 'u1' }, { id: 'u2' }, { id: 'u3' }, { id: 'u4' }],
        questionBanks: [{ id: 'qb1' }],
        resources: { notes: true, qb: true, assignments: false }
    });
    const html = card.render(false);
    assert.match(html, /class="subject-eyebrow"[\s\S]*?>DMS<\/span>[\s\S]*?>Sem 4<\/span>[\s\S]*?>CE \+2<\/span>[\s\S]*?>4 Units<\/span>/);
    assert.match(html, /<span class="btn-label"><i class="[^"]+"><\/i> Assignments<\/span>\s*<span class="btn-soon-pill">SOON<\/span>/);
    assert.doesNotMatch(html, /Coming soon &bull; Admin/);

    const adminHtml = card.render(true);
    assert.match(adminHtml, /<div class="card-header-top">[\s\S]*?class="subject-eyebrow"[\s\S]*?class="card-admin-actions"[\s\S]*?<\/div>\s*<h2>Discrete Mathematics<\/h2>/);

    assert.match(stylesCss, /\.subject-eyebrow\s*\{[\s\S]*?flex-wrap:\s*nowrap;/);
    assert.match(stylesCss, /\.card-header-top\s*\{[\s\S]*?justify-content:\s*space-between;[\s\S]*?flex-wrap:\s*nowrap;/);
    assert.match(stylesCss, /\.subject-card h2, \.subject-card h3, \.subject-card \.subject-title\s*\{[^}]*overflow-wrap:\s*normal !important;\s*word-break:\s*normal !important;\s*hyphens:\s*none !important;/);
    assert.match(stylesCss, /\.btn-coming-soon\s+\.btn-label\s*\{[\s\S]*?text-overflow:\s*clip !important;/);

    // 3. Wide desktop grid auto-fits cleanly with ~340px card min-width
    assert.match(stylesCss, /\.home-main\s+\.container\.main-content\s*\{[\s\S]*?max-width:\s*1640px;/);
    assert.match(stylesCss, /\.subjects-grid\s*\{[\s\S]*?repeat\(auto-fit,\s*minmax\(min\(340px,\s*100%\),\s*1fr\)\)/);

    // 4. All pages keep unclipped Login label on mobile and shrink/hide sync pill first
    for (const htmlDoc of [indexHtml, viewerHtml, assignmentsHtml]) {
        assert.match(htmlDoc, /class="auth-label-full">Login \/ Register<\/span><span class="auth-label-short">Login<\/span>/);
    }
    assert.match(authJs, /<span class="auth-label-full">Login \/ Register<\/span><span class="auth-label-short">Login<\/span>/);
    for (const cssDoc of [stylesCss, viewerCss, assignmentsCss]) {
        assert.match(cssDoc, /#adminBtnText\s*\{[\s\S]*?max-width:\s*none !important;[\s\S]*?text-overflow:\s*clip !important;/);
        assert.match(cssDoc, /@media \(max-width:\s*400px\)\s*\{[\s\S]*?\.catalog-sync-pill[^{]*\{\s*display:\s*none !important;/);
    }

    // 5 & 6. Assignments mobile panels hide filename header and show compact PDF ready row
    assert.match(assignmentsCss, /@media \(max-width:\s*820px\)\s*\{[\s\S]*?\.pdf-header-controls\s*\{\s*display:\s*none !important;/);
    assert.match(assignmentsCss, /\.mobile-pdf-fallback-card\s*\{[\s\S]*?flex-direction:\s*row;[\s\S]*?justify-content:\s*space-between;/);
    assert.match(assignmentsJs, /slot === 'answer' \? 'Solution PDF' : 'Question PDF'/);
    assert.match(assignmentsJs, /<span class="mobile-pdf-badge"><i class="[^"]+"><\/i> \$\{label\}<\/span>/);
    assert.doesNotMatch(assignmentsJs, /QUESTION PDF READY|Tap Open PDF/);
});

test('Issue #53: empty resource Coming Soon enforcement, root URL routing, sync timestamp, viewer/assignments/AI/register fixes', async () => {
    const rootDir = path.join(__dirname, '..', '..');
    const rootIndexHtml = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');
    const loginStubHtml = fs.readFileSync(path.join(rootDir, 'login', 'index.html'), 'utf8');
    const dataJs = fs.readFileSync(path.join(rootDir, 'assets', 'data.js'), 'utf8');
    const authJs = fs.readFileSync(path.join(rootDir, 'assets', 'auth.js'), 'utf8');
    const authModalJs = fs.readFileSync(path.join(rootDir, 'assets', 'auth-modal.js'), 'utf8');
    const scriptJs = fs.readFileSync(path.join(rootDir, 'login', 'script.js'), 'utf8');
    const stylesCss = fs.readFileSync(path.join(rootDir, 'assets', 'styles.css'), 'utf8');
    const viewerJs = fs.readFileSync(path.join(rootDir, 'assets', 'viewer.js'), 'utf8');
    const viewerCss = fs.readFileSync(path.join(rootDir, 'assets', 'viewer.css'), 'utf8');
    const assignmentsHtml = fs.readFileSync(path.join(rootDir, 'assignments', 'assignments.html'), 'utf8');
    const assignmentsJs = fs.readFileSync(path.join(rootDir, 'assignments', 'assignments.js'), 'utf8');
    const assignmentsCss = fs.readFileSync(path.join(rootDir, 'assignments', 'assignments.css'), 'utf8');
    const aiLauncherJs = fs.readFileSync(path.join(rootDir, 'assets', 'ai-launcher.js'), 'utf8');
    const aiAssistantJs = fs.readFileSync(path.join(rootDir, 'assets', 'ai-assistant.js'), 'utf8');
    const aiAssistantCss = fs.readFileSync(path.join(rootDir, 'assets', 'ai-assistant.css'), 'utf8');
    const schemaJs = require('../utils/catalogSchema');

    // #1: Empty 0-unit QB renders Coming Soon on card even if resources.qb === true
    const vm = require('vm');
    const classMatch = scriptJs.match(/class SubjectCard \{[\s\S]*?\n\}/);
    const helperMatch = scriptJs.match(/function orderSubjectResourceSpecs[\s\S]*?\n\}/);
    const sandbox = {
        window: { getCatalogAssignments: (id) => (id === 'ads' ? [{ id: 'ads-a1', title: 'Ass 1' }] : []) },
        escapeHTML: (v) => String(v || '')
    };
    vm.runInNewContext(helperMatch[0] + '\n' + classMatch[0] + '\nthis.SubjectCard = SubjectCard;', sandbox);
    const adsEmptyQb = new sandbox.SubjectCard({
        id: 'ads',
        code: 'CE25PCC-208',
        title: 'Algorithms & Data Structures [ADS]',
        semester: 'Semester 3',
        branches: ['CE', 'CSE'],
        chapters: [],
        questionBanks: [],
        resources: { notes: true, qb: true, assignments: true }
    });
    const adsHtml = adsEmptyQb.render(false);
    assert.match(adsHtml, /class="btn btn-assignments btn-primary-row"/);
    assert.match(adsHtml, /disabled title="Question Banks coming soon"/);
    assert.match(adsHtml, /disabled title="Study Notes coming soon"/);
    assert.match(adsHtml, />0 Units<\/span>/);

    // #2: Root index.html hosts homepage; login/index.html redirects cleanly to ../
    assert.match(rootIndexHtml, /id="subjectsContainer"/);
    assert.match(loginStubHtml, /window\.location\.replace\('\.\.\/'/);
    assert.match(dataJs, /return '\.\.\/';/);

    // #3 & #4: Auth records local sync time with date and resolves syncing state on unreachable checks
    assert.match(authJs, /CATALOG_SYNCED_AT_KEY = 'enh_catalog_synced_at'/);
    assert.match(authJs, /toLocaleDateString\(/);
    assert.match(authJs, /updateSyncStatusUI\('error', 'Unable to reach catalog server'\)/);

    // #4 & #14 & #15 & #16 & #19: Viewer empty/Coming Soon gating, disabled styles, sidebar nowrap, state heading, colon cleanup
    assert.match(viewerJs, /findAdjacentAccessibleIndex/);
    assert.match(viewerJs, /statusText\.textContent = "No Content Available"/);
    assert.match(viewerJs, /viewer-state-heading/);
    assert.match(viewerCss, /#printBtn:disabled/);
    assert.match(viewerCss, /\.sidebar-title\s*\{[^}]*white-space:\s*nowrap;/);
    assert.match(viewerCss, /\.paper-section h4\.viewer-state-heading[\s\S]*?border-left:\s*none !important;/);
    assert.equal(schemaJs.formatUnitTitle('Unit 3 Question Bank :'), 'Unit 3 Question Bank');
    assert.equal(schemaJs.formatUnitTitle('Unit 3 :   Trees'), 'Unit 3: Trees');

    // #5, #7, #17: Assignments loading indicator, per-panel slot labels/metrics, single-panel mode switcher hidden & #view=FitH
    assert.match(assignmentsHtml, /class="assignments-initial-loading"/);
    assert.match(assignmentsJs, /isInitialAssignmentsLoading/);
    assert.match(assignmentsJs, /panel-slot-sub[\s\S]*?Question Paper|Model Solution/);
    assert.match(assignmentsJs, /#view=FitH/);
    assert.match(assignmentsCss, /\.assignment-card\.view-questions \.pdf-mode-switcher[\s\S]*?display:\s*none !important;/);

    // #6 & #18: Ask AI scroll-tuck + toast clearance + disabled offline input/send
    assert.match(aiLauncherJs, /is-scroll-tucked/);
    assert.match(aiLauncherJs, /padding-bottom:\s*96px !important;/);
    assert.match(stylesCss, /body\.ask-ai-floating-active #toast\s*\{[^}]*bottom:\s*78px !important;/);
    assert.match(aiAssistantJs, /CONTRACT\.backendConnected \? '' : 'disabled aria-disabled="true"'/);
    assert.match(aiAssistantCss, /\.study-ai-send-btn:disabled/);

    // #10, #11, #12, #13, #19, #20: Units badge in admin, zero-count semesters preserved, Register branch options, helper color, toast wording
    assert.doesNotMatch(stylesCss, /\.count-meta-pill\s*\{\s*display:\s*none;\s*\}/);
    assert.match(scriptJs, /window\.getAvailableSemesters\(\)/);
    assert.match(scriptJs, /Showing All Branches/);
    assert.doesNotMatch(authModalJs, /<option value="ALL">All Branches<\/option>/);
    assert.match(authModalJs, /formatBranchOptionLabel/);
    assert.match(authModalJs, /var\(--text-muted, #64748b\)/);
    assert.match(stylesCss, /\.settings-grid-2col/);
});
