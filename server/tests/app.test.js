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
            return {
                select() { return this; },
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
        async upsert() { return { data: null, error: null }; },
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
    const allowedRes = await fetch(`${baseUrl}/api/health`, {
        headers: { Origin: 'https://todkarrohit.github.io' }
    });
    assert.equal(allowedRes.status, 200);
    assert.equal(allowedRes.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(allowedRes.headers.get('access-control-allow-origin'), 'https://todkarrohit.github.io');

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
    assert.equal(v0Json.catalog_version, 0);

    // 2. Admin publishes v1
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
    assert.equal(pub1Json.catalog_version, 1);
    assert.ok(pub1Json.updated_at);

    // 3. Public GET /api/catalog returns v1 and ETag supports 304
    const cat1 = await fetch(`${baseUrl}/api/catalog`);
    assert.equal(cat1.status, 200);
    assert.equal(cat1.headers.get('etag'), '"v1"');
    const cat1Json = await cat1.json();
    assert.equal(cat1Json.catalog_version, 1);

    const cat304 = await fetch(`${baseUrl}/api/catalog`, {
        headers: { 'If-None-Match': '"v1"' }
    });
    assert.equal(cat304.status, 304);

    // 4. Admin publishes v2 cleanly with expectedVersion: 1
    const pub2 = await fetch(`${baseUrl}/api/assignments/publish-state`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${adminToken}`
        },
        body: JSON.stringify({
            expectedVersion: 1,
            data: { deleted_branches_list: '[]', modified_subjects_data: JSON.stringify({ dsa: { id: 'dsa', title: 'Data Structure' } }) }
        })
    });
    assert.equal(pub2.status, 200);
    const pub2Json = await pub2.json();
    assert.equal(pub2Json.catalog_version, 2);

    // 5. Stale admin publishing with expectedVersion: 1 gets 409 VERSION_CONFLICT without overwriting v2
    const stalePub = await fetch(`${baseUrl}/api/assignments/publish-state`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${adminToken}`
        },
        body: JSON.stringify({
            expectedVersion: 1,
            data: { deleted_branches_list: '["CSE"]' }
        })
    });
    assert.equal(stalePub.status, 409);
    const staleJson = await stalePub.json();
    assert.equal(staleJson.code, 'VERSION_CONFLICT');
    assert.equal(staleJson.serverVersion, 2);

    // Confirm v2 data stayed intact
    const verifyCat = await fetch(`${baseUrl}/api/catalog`);
    const verifyJson = await verifyCat.json();
    assert.equal(verifyJson.catalog_version, 2);
    assert.equal(verifyJson.data.deleted_branches_list, '[]');
});
