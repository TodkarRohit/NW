# Engineering Notes Hub

[![Live Site](https://img.shields.io/badge/Live-notes.nmietworks.workers.dev-F38020?style=flat-square&logo=cloudflare)](https://notes.nmietworks.workers.dev/)
[![Backend Health](https://img.shields.io/badge/Backend-Render_Live-blue?style=flat-square&logo=render)](https://nw-o9m7.onrender.com/api/health)
[![Database](https://img.shields.io/badge/Database-Supabase-3FCF8E?style=flat-square&logo=supabase)](https://supabase.com)

Full-stack academic resource portal for engineering students to browse, preview, and download unit-wise Study Notes, Question Banks, and Assignments with Questions & Solutions.

- **Live Site (Cloudflare Workers)**: [https://notes.nmietworks.workers.dev/](https://notes.nmietworks.workers.dev/)
- **Backend API (Render)**: [https://nw-o9m7.onrender.com](https://nw-o9m7.onrender.com) (`GET /api/health`)

---

## Current Features

- **Dynamic Catalog & Draft/Publish**: Admin-managed branches, semesters, subjects, units/chapters, Coming Soon toggles, and ordered resources backed by Supabase. Edits save locally as drafts and go live via explicit **Publish Changes** with server version-conflict protection.
- **Fast Multi-Device Sync**: Version polling (`catalog_version`), tab-focus/online refetch, and live `Synced` indicator propagate admin updates across devices without code pushes or hard reloads.
- **Semester & Branch Filters**: Synchronized Semester and Branch selectors across the desktop/mobile sidebar and search bar, plus live search with subject aliases.
- **Notes & Question Bank Viewer**: Split-panel chapter viewer supporting PDF/image inline previews, mobile PDF cards, PDF-only Print mode, and direct downloads.
- **Assignments Portal**: Side-by-side Question and Solution inline PDF previews (`Normal`, `Full width`, `Full screen`), mobile Open PDF cards, and persistent per-assignment **views** and **downloads** counters.
- **Separate Question & Solution Comments**: Independent `Question Discussion` and `Solution Discussion` threads & counts per assignment, admin moderation (`Approve` / `Delete`, pending review badges), and **Admin Settings** (global comments ON/OFF, slow mode cooldown, per-assignment daily limit, hold-for-review, hide existing when off).
- **Ask AI UI (Phase 1)**: Floating bottom-right launcher and chat/quiz preview drawer on homepage, viewer, and assignments pages (**UI preview only — AI backend not connected yet**; see [`docs/AI_STUDY_ASSISTANT_CONTRACT.md`](docs/AI_STUDY_ASSISTANT_CONTRACT.md)).

---

## Security Notes

- **Public View & Download by Design**: Anyone can browse subjects, preview documents, post/view public assignment comments (subject to admin settings), and download files without logging in.
- **Admin-Only Edits**: All content mutations, file uploads/deletions, moderation, and catalog settings require a verified JWT (`Authorization: Bearer <token>`) paired with a database check confirming `is_admin = true` in `public.users`.
- **Supabase Row-Level Security (RLS)**: [`docs/sql/supabase_rls_setup.sql`](docs/sql/supabase_rls_setup.sql) enforces `SELECT`-only public read policies on `public.subjects`, `public.assignments`, and `storage.objects` (`academic-files`), with zero public/anon policies on `public.users`. All writes execute server-side via `SUPABASE_SERVICE_ROLE_KEY`.
- **Backend Hardening**: Required `JWT_SECRET` startup check, `bcryptjs` password hashing, `helmet` headers, origin-checked CORS allowlist, magic-byte/MIME upload verification (PDF, PNG, JPG, WEBP up to 10 MB), and strict comment/metric payload whitelists.

---

## Architecture & Deployment

- **Frontend**: Static HTML5 / CSS3 / ES6 JS served from repository root via **Cloudflare Workers Static Assets** (`wrangler.jsonc`, `.assetsignore`, `_headers`).
- **Backend**: Node.js + Express REST API deployed on **Render** (`server/server.js`).
- **Database & Storage**: **Supabase PostgreSQL** (`users`, `subjects`, `assignments`, `catalog_meta`) and public read-only **Supabase Storage** (`academic-files` bucket).

```text
NW/
├── assets/                     # Shared styles, design tokens, auth, catalog sync, viewer & Ask AI UI
├── assignments/                # Assignments page, PDF preview modes & per-slot comments UI
├── login/                      # Main homepage, Semester/Branch filters & Admin UI
├── notes/                      # Notes & Question Bank split-panel viewer
├── question_bank/              # Redirect to canonical viewer
├── docs/
│   ├── AI_STUDY_ASSISTANT_CONTRACT.md
│   └── sql/                    # Supabase setup scripts (schema, storage, RLS)
│       ├── setup_assignments_db.sql
│       ├── setup_storage.sql
│       └── supabase_rls_setup.sql
├── server/
│   ├── config/                 # Supabase service-role client
│   ├── controllers/            # Auth controller
│   ├── middleware/             # JWT/admin auth, validation & error handlers
│   ├── routes/                 # /api/auth, /api/catalog, /api/subjects, /api/assignments
│   ├── utils/                  # catalogSchema, catalogStore, tokenUtils & admin helpers
│   ├── tests/
│   │   ├── app.test.js
│   │   └── client_sync.test.js
│   └── server.js               # Express entry point
├── wrangler.jsonc / _headers / .assetsignore
└── README.md
```

---

## Local Development

1. **Install backend dependencies & configure env** (`server/.env` based on `server/.env.example`):
   ```bash
   cd server
   npm install
   ```
   Required env vars: `PORT`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `JWT_SECRET`, optional `CORS_ORIGIN`.

2. **Database setup** (run SQL scripts in [`docs/sql/`](docs/sql/) in Supabase SQL Editor when initializing a fresh project):
   - `docs/sql/setup_assignments_db.sql`
   - `docs/sql/setup_storage.sql`
   - `docs/sql/supabase_rls_setup.sql`

3. **Run backend & static frontend**:
   ```bash
   cd server && npm start
   # In a second terminal from repo root:
   npx serve .
   ```

4. **Run tests**:
   ```bash
   node --test server/tests/client_sync.test.js
   # With server/node_modules installed:
   cd server && npm test
   ```
