'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const http = require('node:http');
const bcrypt = require('bcryptjs');

process.env.JWT_SECRET = process.env.JWT_SECRET || crypto.randomBytes(32).toString('hex');
process.env.NODE_ENV = 'test';

const usersByKey = new Map();
let uploadedFiles = [];

const supabaseAdmin = require('../config/supabaseAdmin');
supabaseAdmin.from = (table) => {
    const query = {
        _filters: [],
        _limit: null,
        select() { return this; },
        eq(col, val) { this._filters.push({ col, val }); return this; },
        ilike(col, val) { this._filters.push({ col, val: String(val).toLowerCase(), ci: true }); return this; },
        limit(n) { this._limit = n; return this; },
        _runSelect() {
            if (table !== 'users') return [];
            const matched = [];
            for (const u of usersByKey.values()) {
                const ok = this._filters.every((f) => {
                    const raw = u[f.col];
                    return f.ci ? String(raw || '').toLowerCase() === f.val : raw === f.val;
                });
                if (ok) matched.push({ ...u });
            }
            return this._limit ? matched.slice(0, this._limit) : matched;
        },
        then(resolve, reject) {
            return Promise.resolve({ data: this._runSelect(), error: null }).then(resolve, reject);
        },
        async maybeSingle() {
            const rows = this._runSelect();
            return { data: rows[0] || null, error: null };
        },
        async single() {
            const rows = this._runSelect();
            return { data: rows[0] || null, error: rows[0] ? null : { message: 'Not found' } };
        },
        insert(payload) {
            const row = Array.isArray(payload) ? payload[0] : payload;
            const created = { id: row.id || `user_${usersByKey.size + 1}`, ...row };
            if (table === 'users') usersByKey.set(created.username, created);
            const resultObj = { data: [{ ...created }], error: null };
            return {
                select() {
                    return {
                        then(resolve, reject) {
                            return Promise.resolve(resultObj).then(resolve, reject);
                        },
                        async single() { return { data: { ...created }, error: null }; }
                    };
                },
                then(resolve, reject) {
                    return Promise.resolve(resultObj).then(resolve, reject);
                },
                async single() { return { data: { ...created }, error: null }; }
            };
        },
        update(patch) {
            return {
                async eq(col, val) {
                    if (table === 'users') {
                        for (const [k, u] of usersByKey.entries()) {
                            if (u[col] === val) usersByKey.set(k, { ...u, ...patch });
                        }
                    }
                    return { data: null, error: null };
                }
            };
        },
        upsert(payload) {
            const rows = Array.isArray(payload) ? payload : (payload ? [payload] : []);
            const resObj = { data: rows, error: null };
            return {
                select() {
                    return Promise.resolve(resObj);
                },
                then(resolve, reject) {
                    return Promise.resolve(resObj).then(resolve, reject);
                }
            };
        },
        delete() {
            return {
                async eq() { return { data: null, error: null }; }
            };
        }
    };
    return query;
};

const storageBlobs = new Map();
supabaseAdmin.storage = {
    from() {
        return {
            async upload(path, buf, opts) {
                uploadedFiles.push({ path, opts });
                storageBlobs.set(path, Buffer.from(buf));
                return { data: { path }, error: null };
            },
            async download(pathWithQuery) {
                const cleanPath = String(pathWithQuery || '').split('?')[0];
                const buf = storageBlobs.get(cleanPath);
                if (!buf) return { data: null, error: { message: 'Not found' } };
                return { data: buf, error: null };
            },
            getPublicUrl(path) {
                return { data: { publicUrl: `https://example.supabase.co/storage/v1/object/public/academic-files/${path}` } };
            },
            async remove() {
                return { data: [], error: null };
            }
        };
    }
};

const { app } = require('../server');
const catalogStore = require('../utils/catalogStore');
const { generateToken, verifyToken } = require('../utils/tokenUtils');

let server;
let baseUrl;

test.before(async () => {
    await new Promise((resolve) => {
        server = http.createServer(app);
        server.listen(0, '127.0.0.1', () => {
            const addr = server.address();
            baseUrl = `http://127.0.0.1:${addr.port}`;
            resolve();
        });
    });

    const userPassHash = await bcrypt.hash('StudentPass123!', 10);
    const adminPassHash = await bcrypt.hash('AdminPass1234!', 10);
    usersByKey.set('student1', {
        id: 'u_student_1',
        username: 'student1',
        email: 'student1@example.com',
        name: 'Student One',
        password_hash: userPassHash,
        is_admin: false
    });
    usersByKey.set('admin1', {
        id: 'u_admin_1',
        username: 'admin1',
        email: 'admin1@example.com',
        name: 'Admin One',
        password_hash: adminPassHash,
        is_admin: true
    });
});

test.after(async () => {
    if (server) {
        await new Promise((resolve) => server.close(resolve));
    }
});

test('JWT tokens round-trip and reject tampered tokens', () => {
    const token = generateToken({ id: 'u_student_1', username: 'student1' });
    const decoded = verifyToken(token);
    assert.equal(decoded.username, 'student1');
    assert.throws(() => verifyToken(`${token}tamper`));
});

test('Security headers & CORS origin filtering', async () => {
    const cfRes = await fetch(`${baseUrl}/api/health`, {
        headers: { Origin: 'https://notes.nmietworks.workers.dev' }
    });
    assert.equal(cfRes.status, 200);
    assert.equal(cfRes.headers.get('access-control-allow-origin'), 'https://notes.nmietworks.workers.dev');
    assert.equal(cfRes.headers.get('access-control-allow-credentials'), 'true');
    assert.notEqual(cfRes.headers.get('access-control-allow-origin'), '*');

    const cfPreflight = await fetch(`${baseUrl}/api/auth/register`, {
        method: 'OPTIONS',
        headers: {
            Origin: 'https://notes.nmietworks.workers.dev',
            'Access-Control-Request-Method': 'POST',
            'Access-Control-Request-Headers': 'Content-Type'
        }
    });
    assert.ok(cfPreflight.status === 200 || cfPreflight.status === 204);
    assert.equal(cfPreflight.headers.get('access-control-allow-origin'), 'https://notes.nmietworks.workers.dev');
    assert.equal(cfPreflight.headers.get('access-control-allow-credentials'), 'true');

    const ghRes = await fetch(`${baseUrl}/api/health`, {
        headers: { Origin: 'https://todkarrohit.github.io' }
    });
    assert.equal(ghRes.status, 200);
    assert.equal(ghRes.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(ghRes.headers.get('access-control-allow-origin'), 'https://todkarrohit.github.io');
    assert.equal(ghRes.headers.get('access-control-allow-credentials'), 'true');

    const blockedRes = await fetch(`${baseUrl}/api/health`, {
        headers: { Origin: 'https://evil-site.example' }
    });
    assert.equal(blockedRes.headers.get('access-control-allow-origin'), null);
});

test('Auth validation & bcrypt login/register flows', async () => {
    const badReg = await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            username: 'newuser_1',
            email: 'newuser@example.com',
            name: 'New User',
            password: 'short',
            confirmPassword: 'short'
        })
    });
    assert.equal(badReg.status, 400);

    const okReg = await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            username: 'newuser_1',
            email: 'newuser@example.com',
            name: 'New User',
            password: 'StrongPass123!',
            confirmPassword: 'StrongPass123!'
        })
    });
    assert.equal(okReg.status, 201);
    const regJson = await okReg.json();
    assert.equal(regJson.success, true);
    assert.equal(regJson.user.is_admin, false);
    assert.ok(regJson.token);

    const wrongLogin = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'student1', password: 'WrongPassword1!' })
    });
    assert.equal(wrongLogin.status, 401);

    const okLogin = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'student1', password: 'StudentPass123!' })
    });
    assert.equal(okLogin.status, 200);
    const loginJson = await okLogin.json();
    assert.equal(loginJson.success, true);
    assert.ok(loginJson.token);
});

test('Admin-only routes reject anonymous (401) and non-admin (403)', async () => {
    const studentToken = generateToken({ id: 'u_student_1', username: 'student1' });
    const protectedEndpoints = [
        '/api/assignments/upsert',
        '/api/assignments/delete',
        '/api/assignments/delete-file',
        '/api/assignments/publish-state',
        '/api/subjects/upsert',
        '/api/subjects/delete'
    ];

    for (const ep of protectedEndpoints) {
        const anonRes = await fetch(`${baseUrl}${ep}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({})
        });
        assert.equal(anonRes.status, 401, `${ep} should require auth`);

        const userRes = await fetch(`${baseUrl}${ep}`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${studentToken}`
            },
            body: JSON.stringify({})
        });
        assert.equal(userRes.status, 403, `${ep} should reject non-admin`);
    }
});

test('Upload route rejects non-PDF/spoofed files and accepts real PDF for admin', async () => {
    const adminToken = generateToken({ id: 'u_admin_1', username: 'admin1' });
    uploadedFiles = [];

    const badForm = new FormData();
    badForm.append('file', new Blob(['<script>alert(1)</script>'], { type: 'application/pdf' }), 'fake.pdf');
    const badRes = await fetch(`${baseUrl}/api/assignments/upload`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` },
        body: badForm
    });
    assert.equal(badRes.status, 400);

    const goodForm = new FormData();
    goodForm.append('file', new Blob(['%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF'], { type: 'application/pdf' }), 'unit1.pdf');
    goodForm.append('subject', 'dsa');
    goodForm.append('unit', 'dsa-u1');
    const goodRes = await fetch(`${baseUrl}/api/assignments/upload`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` },
        body: goodForm
    });
    assert.equal(goodRes.status, 200);
    const pdfUploads = uploadedFiles.filter((f) => !f.path.startsWith('published_state/'));
    assert.equal(pdfUploads.length, 1);
    assert.equal(pdfUploads[0].opts.upsert, false);
});

test('Catalog versioning, no-store/ETag caching, and conflict protection (409)', async () => {
    catalogStore.resetForTests();
    storageBlobs.clear();
    const adminToken = generateToken({ id: 'u_admin_1', username: 'admin1' });

    // 1. Public GET /api/catalog/version works without login with no-store
    const v0Res = await fetch(`${baseUrl}/api/catalog/version`);
    assert.equal(v0Res.status, 200);
    assert.match(v0Res.headers.get('cache-control') || '', /no-store/);
    const v0Json = await v0Res.json();
    const startVer = v0Json.catalog_version;
    assert.ok(startVer >= 1);

    // 2. Admin publishes next version
    const pub1 = await fetch(`${baseUrl}/api/assignments/publish-state`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${adminToken}`
        },
        body: JSON.stringify({
            data: { modified_subjects_data: JSON.stringify({ dsa: { id: 'dsa', title: 'Data Structure' } }) }
        })
    });
    assert.equal(pub1.status, 200);
    const pub1Json = await pub1.json();
    assert.equal(pub1Json.catalog_version, startVer + 1);
    assert.ok(pub1Json.updated_at);

    // 3. Public GET /api/catalog returns new version and ETag supports 304
    const cat1 = await fetch(`${baseUrl}/api/catalog`);
    assert.equal(cat1.status, 200);
    assert.equal(cat1.headers.get('etag'), `"v${startVer + 1}"`);
    const cat1Json = await cat1.json();
    assert.equal(cat1Json.catalog_version, startVer + 1);

    const cat304 = await fetch(`${baseUrl}/api/catalog`, {
        headers: { 'If-None-Match': `"v${startVer + 1}"` }
    });
    assert.equal(cat304.status, 304);

    // 4. Admin publishes next version cleanly with expectedVersion
    const pub2 = await fetch(`${baseUrl}/api/assignments/publish-state`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${adminToken}`
        },
        body: JSON.stringify({
            expectedVersion: startVer + 1,
            data: { modified_subjects_data: JSON.stringify({ dsa: { id: 'dsa', title: 'Data Structure' } }) }
        })
    });
    assert.equal(pub2.status, 200);
    const pub2Json = await pub2.json();
    assert.equal(pub2Json.catalog_version, startVer + 2);

    // 5. Stale admin publishing with older expectedVersion gets 409 VERSION_CONFLICT without overwriting
    const stalePub = await fetch(`${baseUrl}/api/assignments/publish-state`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${adminToken}`
        },
        body: JSON.stringify({
            expectedVersion: startVer + 1,
            data: { modified_subjects_data: JSON.stringify({ dsa: { id: 'dsa', title: 'Wrong Overwrite' } }) }
        })
    });
    assert.equal(stalePub.status, 409);
    const staleJson = await stalePub.json();
    assert.equal(staleJson.code, 'VERSION_CONFLICT');
    assert.equal(staleJson.serverVersion, startVer + 2);

    // Confirm data stayed intact
    const verifyCat = await fetch(`${baseUrl}/api/catalog`);
    const verifyJson = await verifyCat.json();
    assert.equal(verifyJson.catalog_version, startVer + 2);
    assert.equal(verifyJson.catalog.subjects[0].title, 'Data Structure');
});

test('Dynamic catalog v2 CRUD, Reorder, Coming Soon, Stable ID/Aliases, File Attach, and RBAC', async () => {
    catalogStore.resetForTests();
    storageBlobs.clear();
    const adminToken = generateToken({ id: 'u_admin_1', username: 'admin1' });
    const studentToken = generateToken({ id: 'u_stu_1', username: 'student1' });
    usersByKey.set('student1', {
        id: 'u_stu_1',
        username: 'student1',
        role: 'student',
        password_hash: bcrypt.hashSync('StudentPass123!', 10)
    });

    // 1. Anon and student users are blocked from all catalog v2 mutations (401 / 403)
    const anonRes = await fetch(`${baseUrl}/api/catalog/branches`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: 'MECH', name: 'Mechanical' })
    });
    assert.equal(anonRes.status, 401);

    const stuRes = await fetch(`${baseUrl}/api/catalog/subjects`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${studentToken}`
        },
        body: JSON.stringify({ id: 'dbms', title: 'DBMS' })
    });
    assert.equal(stuRes.status, 403);

    // 2. Admin saves and reorders branches
    const brRes = await fetch(`${baseUrl}/api/catalog/branches`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${adminToken}`
        },
        body: JSON.stringify({ code: 'CSE', name: 'Computer Science Engineering' })
    });
    assert.equal(brRes.status, 200);
    const brJson = await brRes.json();
    assert.ok(brJson.catalog_version >= 2);
    assert.equal(brJson.updated_by, 'admin1');
    assert.ok(brJson.catalog.branches.some(b => b.code === 'CSE'));

    // 3. Admin creates semester & reorders
    const semRes = await fetch(`${baseUrl}/api/catalog/semesters`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${adminToken}`
        },
        body: JSON.stringify({ name: 'Semester 2' })
    });
    assert.equal(semRes.status, 200);

    // 4. Admin creates subject with stable id/slug, aliases, and renames it without breaking id/slug
    const subjCreate = await fetch(`${baseUrl}/api/catalog/subjects`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${adminToken}`
        },
        body: JSON.stringify({
            id: 'ce25pcc-202',
            slug: 'ce25pcc-202',
            code: 'CE25PCC-202',
            title: 'Data Stracture [DS]',
            aliases: ['dsa', 'ds', 'data structure'],
            semester: 'Semester 2',
            branches: ['CE', 'CSE'],
            comingSoon: false
        })
    });
    assert.equal(subjCreate.status, 200);

    const subjRename = await fetch(`${baseUrl}/api/catalog/subjects`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${adminToken}`
        },
        body: JSON.stringify({
            id: 'ce25pcc-202',
            code: 'CE25PCC-202',
            title: 'Data Structure',
            aliases: ['dsa', 'ds', 'data structure'],
            semester: 'Semester 2',
            branches: ['CE', 'CSE', 'IT'],
            comingSoon: false
        })
    });
    assert.equal(subjRename.status, 200);
    const subjRenameJson = await subjRename.json();
    const savedSubj = subjRenameJson.catalog.subjects.find(s => s.id === 'ce25pcc-202');
    assert.equal(savedSubj.slug, 'ce25pcc-202');
    assert.equal(savedSubj.title, 'Data Structure');
    assert.deepEqual(savedSubj.branches, ['CE', 'CSE', 'IT']);

    // 5. Admin adds chapter, marks comingSoon, reorders chapters, and attaches/removes file
    const ch1Res = await fetch(`${baseUrl}/api/catalog/chapters`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${adminToken}`
        },
        body: JSON.stringify({
            subjectId: 'ce25pcc-202',
            resourceType: 'notes',
            chapter: { id: 'u1', title: 'Unit 1: Arrays & Linked Lists', comingSoon: true }
        })
    });
    assert.equal(ch1Res.status, 200);
    const ch2Res = await fetch(`${baseUrl}/api/catalog/chapters`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${adminToken}`
        },
        body: JSON.stringify({
            subjectId: 'ce25pcc-202',
            resourceType: 'notes',
            chapter: { id: 'u2', title: 'Unit 2: Stacks & Queues', comingSoon: false }
        })
    });
    assert.equal(ch2Res.status, 200);

    const reordRes = await fetch(`${baseUrl}/api/catalog/chapters/reorder`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${adminToken}`
        },
        body: JSON.stringify({
            subjectId: 'ce25pcc-202',
            resourceType: 'notes',
            orderedIds: ['u2', 'u1']
        })
    });
    assert.equal(reordRes.status, 200);
    const reordJson = await reordRes.json();
    const reordSubj = reordJson.catalog.subjects.find(s => s.id === 'ce25pcc-202');
    assert.deepEqual(reordSubj.chapters.map(c => c.id), ['u2', 'u1']);
    assert.equal(reordSubj.chapters.find(c => c.id === 'u1').comingSoon, true);

    const fileAttachRes = await fetch(`${baseUrl}/api/catalog/files`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${adminToken}`
        },
        body: JSON.stringify({
            action: 'attach',
            subjectId: 'ce25pcc-202',
            resourceType: 'notes',
            chapterId: 'u2',
            view: 'notes',
            file: {
                name: 'stacks.pdf',
                url: 'https://example.supabase.co/storage/v1/object/public/academic-files/notes/ce25pcc-202/u2/stacks.pdf',
                size: 2048,
                mime: 'application/pdf'
            }
        })
    });
    assert.equal(fileAttachRes.status, 200);
    const fileAttachJson = await fileAttachRes.json();
    const attachSubj = fileAttachJson.catalog.subjects.find(s => s.id === 'ce25pcc-202');
    assert.equal(attachSubj.chapters.find(c => c.id === 'u2').files.notes.name, 'stacks.pdf');

    const fileRemoveRes = await fetch(`${baseUrl}/api/catalog/files`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${adminToken}`
        },
        body: JSON.stringify({
            action: 'remove',
            subjectId: 'ce25pcc-202',
            resourceType: 'notes',
            chapterId: 'u2',
            view: 'notes'
        })
    });
    assert.equal(fileRemoveRes.status, 200);
    const fileRemoveJson = await fileRemoveRes.json();
    const removeSubj = fileRemoveJson.catalog.subjects.find(s => s.id === 'ce25pcc-202');
    assert.equal(removeSubj.chapters.find(c => c.id === 'u2').files.notes, undefined);

    // Public catalog remains readable without login
    const pubCatRes = await fetch(`${baseUrl}/api/catalog`);
    assert.equal(pubCatRes.status, 200);
    const pubCatJson = await pubCatRes.json();
    assert.equal(pubCatJson.catalog.subjects[0].title, 'Data Structure');
});

test('Missing resource flags normalize cleanly and assignment reorder enforces RBAC', async () => {
    catalogStore.resetForTests();
    storageBlobs.clear();
    const adminToken = generateToken({ id: 'u_admin_1', username: 'admin1' });
    const studentToken = generateToken({ id: 'u_student_1', username: 'student1' });

    // Create subject omitting resources.assignments and comingSoon: true
    const createSubj = await fetch(`${baseUrl}/api/catalog/subjects`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${adminToken}`
        },
        body: JSON.stringify({
            id: 'legacy-os',
            code: 'PCC-301',
            title: 'Operating System',
            branches: ['CSE', 'IT'],
            semester: 'Semester 3',
            comingSoon: false,
            resources: { notes: true, qb: true }
        })
    });
    assert.equal(createSubj.status, 200);
    const createJson = await createSubj.json();
    const osSubj = createJson.catalog.subjects.find(s => s.id === 'legacy-os');
    assert.deepEqual(osSubj.resources, { notes: true, qb: true, assignments: true });

    // Explicitly disable assignments -> stays false in catalog while backend stays queryable
    const disableAss = await fetch(`${baseUrl}/api/catalog/subjects`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${adminToken}`
        },
        body: JSON.stringify({
            id: 'legacy-os',
            code: 'PCC-301',
            title: 'Operating System',
            branches: ['CSE', 'IT'],
            semester: 'Semester 3',
            comingSoon: true,
            resources: { notes: true, qb: true, assignments: false }
        })
    });
    assert.equal(disableAss.status, 200);
    const disJson = await disableAss.json();
    const disSubj = disJson.catalog.subjects.find(s => s.id === 'legacy-os');
    assert.equal(disSubj.comingSoon, true);
    assert.equal(disSubj.resources.assignments, false);

    // Upsert two assignments and verify reorder RBAC + ordering
    for (const [id, num, title] of [['ass-1', 1, 'Process Scheduling'], ['ass-2', 2, 'Memory Paging']]) {
        const upRes = await fetch(`${baseUrl}/api/assignments/upsert`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${adminToken}`
            },
            body: JSON.stringify({ id, subject_key: 'legacy-os', chapter_id: 'unit-1', num, title })
        });
        assert.equal(upRes.status, 200);
    }

    const anonReorder = await fetch(`${baseUrl}/api/assignments/reorder`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ subjectKey: 'legacy-os', orderedIds: ['ass-2', 'ass-1'] })
    });
    assert.equal(anonReorder.status, 401);

    const userReorder = await fetch(`${baseUrl}/api/assignments/reorder`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${studentToken}`
        },
        body: JSON.stringify({ subjectKey: 'legacy-os', orderedIds: ['ass-2', 'ass-1'] })
    });
    assert.equal(userReorder.status, 403);

    const adminReorder = await fetch(`${baseUrl}/api/assignments/reorder`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${adminToken}`
        },
        body: JSON.stringify({ subjectKey: 'legacy-os', orderedIds: ['ass-2', 'ass-1'] })
    });
    assert.equal(adminReorder.status, 200);
    const reorderJson = await adminReorder.json();
    assert.deepEqual(reorderJson.catalog.assignments.map(a => a.id), ['ass-2', 'ass-1']);
});

test('Base64 bloat offloads to storage URL, AI___DS canonicalizes to AIDS, >2MB publish succeeds cleanly', async () => {
    catalogStore.resetForTests();
    storageBlobs.clear();
    uploadedFiles = [];
    const adminToken = generateToken({ id: 'u_admin_1', username: 'admin1' });

    // Simulate ~829KB & ~615KB PDFs duplicated in url + data + docs (>2.5MB total JSON)
    const pdfHeader = Buffer.from('%PDF-1.4\n1 0 obj <<>> endobj\n%%EOF\n');
    const bigBuf1 = Buffer.concat([pdfHeader, Buffer.alloc(620 * 1024, 65)]);
    const bigBuf2 = Buffer.concat([pdfHeader, Buffer.alloc(460 * 1024, 66)]);
    const b64Uri1 = `data:application/pdf;base64,${bigBuf1.toString('base64')}`;
    const b64Uri2 = `data:application/pdf;base64,${bigBuf2.toString('base64')}`;

    const inflatedPayload = {
        schema_version: 2,
        branches: [
            { code: 'CE', name: 'CE', order: 1, active: true },
            { code: 'AI___DS', name: 'AI & DS', order: 2, active: true },
            { code: 'AIDS', name: 'AI & DS', order: 3, active: true }
        ],
        semesters: [{ id: 'Semester 2', name: 'Semester 2', order: 1 }],
        subjects: [
            {
                id: 'os',
                code: 'OS',
                title: 'Operating System',
                semester: 'Semester 2',
                branches: ['AI___DS', 'CE'],
                questionBanks: [
                    {
                        id: 'os-qb-1',
                        unit: 'Unit 1',
                        name: 'Processes',
                        title: 'Unit 1: Processes',
                        files: {
                            qb_questions: { name: 'os_q.pdf', url: b64Uri1, data: b64Uri1, size: bigBuf1.length, mime: 'application/pdf' },
                            qb_answers: { name: 'os_a.pdf', url: b64Uri2, data: b64Uri2, size: bigBuf2.length, mime: 'application/pdf' }
                        }
                    }
                ]
            }
        ],
        docs: {
            doc_upload_os_qb_os_qb_1_questions: { name: 'os_q.pdf', url: b64Uri1, data: b64Uri1, size: bigBuf1.length, mime: 'application/pdf' }
        }
    };

    const rawBytes = Buffer.byteLength(JSON.stringify({ catalog: inflatedPayload }), 'utf8');
    assert.ok(rawBytes > 2 * 1024 * 1024, `Expected inflated payload >2MB, got ${rawBytes}`);

    // Previously 2MB limit returned HTTP 413; raised limit + offload must succeed with 200
    const pubRes = await fetch(`${baseUrl}/api/catalog/publish`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${adminToken}`
        },
        body: JSON.stringify({ catalog: inflatedPayload })
    });
    assert.equal(pubRes.status, 200);
    const pubJson = await pubRes.json();
    assert.equal(pubJson.success, true);

    // Check GET /api/catalog is compact (< 10KB, zero base64, zero duplicate data/docs, AI___DS -> AIDS)
    const getRes = await fetch(`${baseUrl}/api/catalog`);
    assert.equal(getRes.status, 200);
    const getText = await getRes.text();
    const getBytes = Buffer.byteLength(getText, 'utf8');
    assert.ok(getBytes < 15 * 1024, `Expected slim GET /api/catalog < 15KB, got ${getBytes} bytes`);
    assert.equal(getText.includes('data:application/pdf;base64'), false);

    const getJson = JSON.parse(getText);
    assert.deepEqual(getJson.catalog.branches.map(b => b.code), ['CE', 'AIDS']);
    const osSubj = getJson.catalog.subjects.find(s => s.id === 'os');
    assert.deepEqual(osSubj.branches, ['AIDS', 'CE']);
    const qbFiles = osSubj.questionBanks[0].files;
    assert.ok(qbFiles.qb_questions.url.startsWith('https://'));
    assert.equal(qbFiles.qb_questions.data, undefined);
    assert.ok(qbFiles.qb_answers.url.startsWith('https://'));
    assert.equal(Object.keys(getJson.catalog.docs || {}).length, 0);
});

test('File upload + attach increments catalog_version once and formats chapter colon spacing', async () => {
    catalogStore.resetForTests();
    storageBlobs.clear();
    uploadedFiles = [];
    const adminToken = generateToken({ id: 'u_admin_1', username: 'admin1' });

    const seedRes = await fetch(`${baseUrl}/api/catalog/subjects`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({
            id: 'os',
            code: 'OS',
            title: 'Operating System and Administration [OS]',
            chapters: [{ id: 'os-u1', unit: 'Unit 1', name: 'Unit 1:Processes', title: 'Unit 1:Processes' }]
        })
    });
    assert.equal(seedRes.status, 200);
    const seedJson = await seedRes.json();
    const verBefore = seedJson.catalog_version;
    assert.equal(seedJson.catalog.subjects[0].chapters[0].title, 'Unit 1: Processes');

    const upForm = new FormData();
    upForm.append('file', new Blob(['%PDF-1.4\n%%EOF'], { type: 'application/pdf' }), '1788715532774_OSA_unit1_notes.pdf');
    upForm.append('path', 'notes/os/os-u1/OSA_unit1_notes.pdf');
    const upRes = await fetch(`${baseUrl}/api/assignments/upload`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` },
        body: upForm
    });
    assert.equal(upRes.status, 200);
    const upJson = await upRes.json();
    assert.equal(upJson.catalog_version, verBefore);

    const attRes = await fetch(`${baseUrl}/api/catalog/files`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({
            action: 'attach',
            subjectId: 'os',
            resourceType: 'notes',
            chapterId: 'os-u1',
            view: 'notes',
            file: { name: '1788715532774_OSA_unit1_notes.pdf', url: upJson.publicUrl, size: 128, mime: 'application/pdf' }
        })
    });
    assert.equal(attRes.status, 200);
    const attJson = await attRes.json();
    assert.equal(attJson.catalog_version, verBefore + 1);
});
