# Engineering Notes Hub

[![Cloudflare Frontend](https://img.shields.io/badge/Frontend-Cloudflare_Workers-F38020?style=flat-square&logo=cloudflare)](https://notes.nmietworks.workers.dev/)
[![GitHub Pages](https://img.shields.io/badge/Mirror-GitHub_Pages-brightgreen?style=flat-square&logo=github)](https://todkarrohit.github.io/NW/)
[![Backend Health](https://img.shields.io/badge/Backend-Render_Live-blue?style=flat-square&logo=render)](https://nw-o9m7.onrender.com/api/health)
[![Database](https://img.shields.io/badge/Database-Supabase_PostgreSQL-3FCF8E?style=flat-square&logo=supabase)](https://supabase.com)
[![Status](https://img.shields.io/badge/Status-Active-blue?style=flat-square)](#17-project-status)

A comprehensive, full-stack academic web platform built for engineering students to centralize, view, download, and manage academic resources such as unit-wise lecture notes, question banks, and model answer solutions.

---

## 1. Project Overview

**Engineering Notes Hub** is a web-based academic resource repository designed specifically for engineering students and educators. The platform provides a centralized hub for accessing organized, subject-wise, and unit-wise study materials.

Developed with a clean separation of concerns, the application pairs a responsive HTML5/CSS3/JS frontend hosted on **GitHub Pages** with a secure Node.js/Express REST backend hosted on **Render**, backed by **Supabase PostgreSQL** for data persistence and **Supabase Storage** for academic PDF documents.

---

## 2. Problem Statement

Engineering students routinely face major challenges when attempting to prepare for coursework and semester examinations:

- **Fragmented Materials**: Academic resources (study notes, past question papers, assignment solutions) are dispersed across messaging apps, email threads, and personal cloud drives.
- **Inconsistent Access**: Students lack a single, structured portal to quickly locate specific units or chapters for individual subjects.
- **Unregulated Uploads**: Academic documents shared informally often lack verification, leading to outdated or missing content.
- **Poor Mobile Experience**: Standard file directories are difficult to navigate on mobile devices, preventing quick revision on the go.

**Engineering Notes Hub** solves these problems by delivering a unified, organized, mobile-friendly platform where verified resources are published by administrators and made instantly accessible to students on any device.

---

## 3. Objectives

The primary engineering objectives of this project are:

- **Centralized Academic Resources**: Consolidate study notes, question banks, and assignment model answers into a single structured portal.
- **Easy Student Access**: Enable quick navigation across subjects, units, and document types without unnecessary user friction.
- **Admin-Controlled Content Management**: Provide protected administrative workflows for uploading, editing, publishing, and deleting academic files.
- **Secure Authentication & Authorization**: Protect application write endpoints using JSON Web Tokens (JWT) and database-driven role checks (`is_admin`).
- **Mobile Accessibility**: Deliver an adaptive, responsive interface optimized for desktop, tablet, and mobile displays.
- **Synchronized Academic Data**: Maintain real-time data synchronization across all connected clients via a centralized REST API backend.

---

## 4. Key Features

The platform provides the following working features:

| Category | Feature Description |
| :--- | :--- |
| **Student Access** | Read-only browsing of all published study notes, question banks, and model answers. |
| **Student Authentication** | Optional user registration and login using server-side `bcryptjs` password hashing. |
| **Admin Authorization** | Elevated controls unlocked automatically when `is_admin` is set to `true` in the database. |
| **Question Bank Module** | Unit-wise question papers organized by course and chapter. |
| **Notes Module** | Chapter-wise study notes viewer with inline PDF reading capability. |
| **Subject Management** | Dynamic filtering by academic subjects (e.g., DSA, OOP, OS, MATH, COA). |
| **Unit-Wise Resources** | Clear breakdown of content into standardized academic units (Unit 1 to Unit 5). |
| **PDF Upload & Storage** | Admin PDF/image upload endpoint (up to 10 MB, magic-byte checked) backed by Supabase Storage. |
| **Inline PDF Viewing** | Custom embedded viewer supporting in-browser PDF rendering without forced downloads. |
| **PDF Downloading** | Direct download links for local offline study. |
| **Publish State Control** | Admin toggle to draft or publish resources before making them visible to students. |
| **Mobile Responsive UI** | Custom CSS layout with responsive navigation and touch-friendly modal interfaces. |
| **Multi-Device Sync** | Real-time REST API synchronization ensuring instant updates across student devices. |

---

## 5. Technology Stack

### Frontend
- **HTML5**: Semantic document markup and accessible UI components.
- **CSS3**: Custom CSS design system using CSS variables, Flexbox, Grid, and Glassmorphism aesthetics.
- **JavaScript (ES6+)**: Vanilla client-side script for dynamic DOM rendering, async API calls (`fetch`), and modal state management.

### Backend
- **Node.js**: JavaScript runtime environment.
- **Express.js**: Web server framework for handling RESTful API requests, CORS, and middleware.

### Database & Storage
- **Supabase PostgreSQL**: Relational database storing user profiles, resource metadata, and subject catalogs.
- **Supabase Storage**: S3-compliant object storage bucket (`academic-files`) storing binary PDF assets.

### Deployment & Hosting
- **Cloudflare Workers Static Assets**: Primary global static frontend hosting (`https://notes.nmietworks.workers.dev/`) configured via `wrangler.jsonc`, `.assetsignore`, and `_headers`.
- **GitHub Pages**: Static web mirror hosting (`https://todkarrohit.github.io/NW/`).
- **Render**: Deployed web service running the Node.js/Express backend API (`https://nw-o9m7.onrender.com`).

### Authentication & Security
- **Custom App Auth**: User credentials verification against Supabase `public.users`.
- **JWT (JSON Web Tokens)**: Stateless token-based session handling.
- **`bcryptjs` Password Hashing**: Server-side salted hashing (cost 12) with transparent upgrade of legacy SHA-256 hashes on login.

---

## 6. System Architecture

The following diagram illustrates the flow of data across the client, backend server, database, and object storage:

```mermaid
graph TD
    subgraph Client ["Client Tier"]
        Browser["Student / Admin Browser"]
        GHP["GitHub Pages Frontend<br/>(HTML5 / CSS3 / ES6 JS)"]
    end

    subgraph Backend ["Application Tier"]
        Render["Render Express REST API<br/>(Node.js / Express)"]
        AuthMiddleware["JWT & Admin Auth Middleware"]
    end

    subgraph Database ["Data & Storage Tier (Supabase)"]
        Postgres[(Supabase PostgreSQL<br/>public.users & public.resources)]
        Storage[(Supabase Storage<br/>academic-files bucket)]
    end

    Browser -->|HTTP/HTTPS| GHP
    GHP -->|REST API Requests / Auth Header| Render
    Render --> AuthMiddleware
    AuthMiddleware -->|Service Role DB Client| Postgres
    AuthMiddleware -->|Service Role Storage Client| Storage
```

> [!IMPORTANT]
> **Security Architecture Rule**: All sensitive backend database and storage operations use the server-side `SUPABASE_SERVICE_ROLE_KEY`. This key resides exclusively within the Render environment variables and is **never** exposed to the frontend browser application.

---

## 7. Authentication & Security

The platform adheres to robust web security practices:

- **Custom Users Table**: User accounts are stored in `public.users` in Supabase PostgreSQL.
- **Password Verification**: Passwords are hashed and verified prior to issuing access tokens.
- **JWT Authentication**: Authenticated requests carry a Bearer JWT in the `Authorization` header.
- **Admin Authorization (`is_admin`)**: Write operations (`POST`, `PUT`, `DELETE`, `PATCH`) require `is_admin = true` on the verified user account.
- **Read-Only Access for Normal Users**: Students can read published resources but cannot execute any administrative write operations.
- **Backend-Only Service Role Key**: Privileged Supabase actions are restricted to the server environment.
- **Strict CORS Policy**: API endpoints restrict cross-origin access exclusively to the official frontend origin.
- **File Upload Limits**: Uploads are capped at 10 MB and validated by MIME type, extension, and magic bytes.
- **Storage Write Protection**: Supabase Storage buckets are write-protected; direct browser mutation without backend authentication is prohibited.

---

## 8. Admin Workflow

1. **Account Registration**: An administrator registers a standard user account through the platform interface.
2. **Database Promotion**: Admin status is assigned securely in the database by setting `is_admin = true` on the user record in `public.users`.
3. **Standard Login**: The admin logs in through the primary user login modal.
4. **Role Activation**: Upon authentication, the backend returns `is_admin: true` in the user payload and JWT token.
5. **UI Elevation**: The frontend automatically unlocks admin-only features (Upload buttons, Edit triggers, Delete buttons, Publish toggles).
6. **Resource Management**: The admin uploads PDFs or manages academic resources.
7. **Read-Only Isolation**: Regular students remain restricted to read-only resource access.

> [!NOTE]
> There is no separate admin login page or hardcoded admin password. Admin privileges are determined dynamically and securely via database role flags.

---

## 9. Student Workflow

1. **Access Portal**: Student opens the GitHub Pages portal.
2. **Registration / Login**: Student registers or logs into their account (or browses published content).
3. **Select Subject**: Student selects an academic subject (e.g., Data Structures & Algorithms).
4. **Filter by Unit**: Student picks the relevant study unit (e.g., Unit 1 or Unit 2).
5. **Open Document**: Student clicks on Notes, Question Banks, or Model Answers.
6. **View & Download**: Student previews the document inline in the browser viewer or clicks Download for offline viewing.
7. **Restricted Actions**: Any attempt by a regular student to send write requests directly to the API is rejected with `403 Forbidden`.

---

## 10. API / Backend Routes

The Render Express backend (`https://nw-o9m7.onrender.com`) exposes the following core endpoints:

### Authentication Endpoints
- `POST /api/auth/register` — Register a new student account.
- `POST /api/auth/login` — Authenticate credentials and receive a JWT.
- `POST /api/auth/logout` — Revoke/close client session flow.
- `GET /api/auth/me` — Retrieve the currently verified authenticated user profile.

### Health Endpoint
- `GET /api/health` — Returns API uptime and Supabase configuration status.

### Academic Resource & Assignment Endpoints (Admin-Protected Writes)
- `POST /api/assignments/upload` — Admin-only upload of validated PDF/image assets (max 10 MB) to Supabase Storage.
- `POST /api/assignments/delete-file` — Admin-only deletion of files from Supabase Storage.
- `POST /api/assignments/upsert` — Admin-only creation/update of assignment records.
- `POST /api/assignments/delete` — Admin-only assignment deletion.
- `POST /api/assignments/publish-state` — Admin-only update of published academic state snapshot (`academic_state`).

### Subject Catalog Endpoints (Admin-Protected Writes)
- `POST /api/subjects/upsert` — Admin-only subject creation/update.
- `POST /api/subjects/delete` — Admin-only subject deletion.

---

## 11. Supabase Integration

- **PostgreSQL Database**: Serves as the primary data store for user credentials, role assignments, subjects, and resource metadata.
- **Supabase Storage (`academic-files`)**: Houses uploaded academic PDF files securely.
- **Privileged Server Mutations**: The Express backend uses `supabaseAdmin` initialized with `SUPABASE_SERVICE_ROLE_KEY` to execute uploads and deletes safely.
- **Zero Client Key Exposure**: The browser application never receives or stores the service-role key.

---

## 12. Deployment

### Live Applications

- **Primary Frontend Portal (Cloudflare Workers)**: [https://notes.nmietworks.workers.dev/](https://notes.nmietworks.workers.dev/)
- **Frontend Mirror (GitHub Pages)**: [https://todkarrohit.github.io/NW/](https://todkarrohit.github.io/NW/)
- **Backend API**: [https://nw-o9m7.onrender.com](https://nw-o9m7.onrender.com)
- **Backend Health Check**: [https://nw-o9m7.onrender.com/api/health](https://nw-o9m7.onrender.com/api/health)

### Cloudflare Workers Static Assets Configuration

Cloudflare Workers serves public frontend files cleanly from repository root (`.`) while blocking server/database/config files via `.assetsignore`:
- `wrangler.jsonc`: Sets `name: "notes"`, `workers_dev: true`, `preview_urls: true`, and `assets.directory: "."` with `html_handling: "auto-trailing-slash"` and `not_found_handling: "404-page"`.
- `.assetsignore`: Excludes `server/`, `node_modules/`, `.env*`, `*.sql`, `*.md`, `*.json`, `*.jsonc`, `.git/`, and `.github/` from public asset uploads.
- `_headers`: Configures `Cache-Control: public, max-age=0, must-revalidate` for HTML and JS/CSS entrypoints so deployments revalidate without sticky blank pages.

### Environment Variables Configuration (Render)

When deploying the Express backend on Render, configure the following environment variables:

| Variable Name | Purpose | Example / Format |
| :--- | :--- | :--- |
| `PORT` | Web server port (assigned automatically by Render) | `10000` |
| `SUPABASE_URL` | Unique Supabase project URL | `https://your-project.supabase.co` |
| `SUPABASE_SERVICE_ROLE_KEY` | Privileged Supabase service role secret | `your-supabase-service-role-key` |
| `JWT_SECRET` | Secret key used for signing JWT auth tokens | `your-secure-jwt-secret-key` |
| `CORS_ORIGIN` | Optional additional comma-separated CORS origins (defaults already include `https://notes.nmietworks.workers.dev` and `https://todkarrohit.github.io`) | `https://notes.nmietworks.workers.dev,https://todkarrohit.github.io` |

---

## 13. Local Development

### Prerequisites
- **Node.js**: v20.x or higher
- **npm**: v9.x or higher
- **Git**

### Installation

1. **Clone the repository**:
   ```bash
   git clone https://github.com/TodkarRohit/NW.git
   cd NW
   ```

2. **Setup and run the backend**:
   ```bash
   cd server
   npm install
   ```

3. **Configure Environment Variables**:
   Create a `.env` file inside the `server/` directory based on `.env.example`:
   ```env
   PORT=5000
   SUPABASE_URL=https://your-project.supabase.co
   SUPABASE_SERVICE_ROLE_KEY=your-supabase-service-role-key
   JWT_SECRET=your-jwt-secret
   CORS_ORIGIN=http://localhost:5500
   ```

4. **Start the backend server**:
   ```bash
   npm start
   ```
   The backend will start at `http://localhost:5000`.

5. **Run the Frontend**:
   Open `login/index.html` in your browser or run a simple local web server from the project root:
   ```bash
   npx serve .
   ```

---

## 14. Project Structure

```
NW/
├── assets/
│   ├── auth-modal.js           # Shared login & registration modal logic
│   ├── auth.js                 # Authentication client & JWT session manager
│   ├── config.js               # Shared Supabase public config & API base URL
│   ├── data.js                 # Course syllabus, subjects catalog & navigation helpers
│   ├── loading-content.js      # Loading screen study facts & quotes provider
│   ├── logo1.png               # Site logo graphic
│   ├── styles.css              # Global design tokens, homepage & shared modal CSS
│   ├── viewer.css              # Shared notes & question bank viewer styles
│   └── viewer.js               # Shared notes & question bank viewer script
├── assignments/
│   ├── assignments.css         # Assignment layout & modal styles
│   ├── assignments.html        # Assignments portal interface
│   └── assignments.js          # Assignment Q&A viewer & admin upload logic
├── images/
│   └── engineering-notes.png   # Favicon / header artwork asset
├── login/
│   ├── index.html              # Main homepage & subject directory
│   └── script.js               # Homepage branch filters, search & admin management
├── notes/
│   └── viewer.html             # Canonical split-panel notes & question bank viewer
├── question_bank/
│   └── viewer.html             # Backward-compatible redirect to canonical viewer
├── server/
│   ├── config/
│   │   └── supabaseAdmin.js    # Supabase service-role client initialization
│   ├── controllers/
│   │   └── authController.js   # Registration, login (bcryptjs) & session lookup
│   ├── middleware/
│   │   ├── authMiddleware.js   # JWT & admin role verification
│   │   ├── errorMiddleware.js  # Global & upload error handler
│   │   └── validationMiddleware.js # Request payload validation
│   ├── routes/
│   │   ├── assignmentRoutes.js # Validated upload, delete & academic state routes
│   │   ├── authRoutes.js       # Rate-limited auth routes
│   │   └── subjectRoutes.js    # Subject management routes
│   ├── tests/
│   │   ├── app.test.js         # Automated backend node:test suite
│   │   ├── test_isolated_verifications.js
│   │   ├── test_security_verification.js
│   │   └── test_suite.js       # Legacy manual verification scripts
│   ├── utils/
│   │   ├── cleanupTestData.js
│   │   ├── driveValidator.js
│   │   ├── promoteAdmin.js
│   │   └── tokenUtils.js       # Required JWT_SECRET & token signing helpers
│   ├── package.json            # Backend dependencies & startup scripts
│   └── server.js               # Express application entry point (Helmet + CORS)
├── 404.html                    # Custom GitHub Pages 404 page
├── favicon.png                 # Compressed site favicon
├── index.html                  # Root entrance redirect
├── SRS_DOCUMENT.md             # Software Requirements Specification
├── setup_assignments_db.sql    # Database schema script
├── setup_storage.sql           # Storage configuration script
├── supabase_rls_setup.sql      # Row-Level Security policies for tables & storage
└── README.md                   # Project documentation
```

---

## 15. Security Architecture Notes

Security controls implemented in the backend and database policies include:

- **JWT Verification**: Tokens signed with required `JWT_SECRET` environment variable (server refuses to start if missing).
- **Admin Authorization**: Admin-only write routes verify `is_admin = true` from the database on every request.
- **CORS & Security Headers**: Express configured with `helmet` and origin-checked CORS allowlist.
- **Upload Validation**: `/api/assignments/upload` checks file extension, MIME type, 10 MB max size, and file magic bytes (`%PDF-`, PNG, JPEG, WEBP).
- **Supabase RLS**: `supabase_rls_setup.sql` restricts `public.users` from direct `anon`/`authenticated` browser reads and keeps service-role keys strictly on the backend.

---

## 16. Future Enhancements

The following features are planned for future iterations of the platform:

- **Resource Analytics Dashboard**: Visual statistics for document views, downloads, and popular topics.
- **Automated PDF Thumbnail Generation**: Automatic rendering of PDF cover page previews.
- **Multi-College Departmental Support**: Expanding role-based access control to support multiple academic departments.

---

## 17. Project Status

- **Status**: **Active Maintenance** (see deployment & security setup checklist before going live).

---

## 19. License

This repository is maintained for academic and educational reference for NMIET Engineering students. License terms may be formally assigned in a future update.
