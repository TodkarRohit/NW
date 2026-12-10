# Issue #8 — Study AI Assistant: Phase 1 UI & Phase 2 Architecture Contract

## 1. Phase 1 Scope (Implemented Now — UI-Only)
- **Zero AI backend calls, zero API keys, zero provider signups, zero DB migrations, zero cost.**
- Lazy-loaded UI architecture:
  - Initial pages (`login/index.html`, `notes/viewer.html`, `assignments/assignments.html`) load only `assets/ai-launcher.js` (~2 KB) plus a tiny `APP_CONFIG.FEATURES` flag in `assets/config.js`.
  - Clicking **Ask AI** dynamically loads `assets/ai-assistant.css` and `assets/ai-assistant.js` on demand with zero impact on initial homepage or PDF viewer paint speed.
- Honest **Coming soon — AI not connected yet (Phase 2)** banner and response cards; zero fabricated AI answers or citations.
- Dynamic context resolution (`window.StudyAIContract.resolveStudyContext()`): detects active branch, semester, subject (`id`/`code`/`title`), active unit/chapter, and resource type (`Study Notes` / `Question Banks` / `Assignments`).

## 2. Phase 2 Frontend <-> Backend Interface Contract (No Secrets)

All AI API keys reside exclusively in Render server environment variables (never in frontend bundles or git). Frontend authenticates via JWT (`Authorization: Bearer <token>`) to Express routes under `/api/ai/*`:

- `POST /api/ai/chat`
  - **Request**: `{ branch, semester, subjectId, unitId, unitTitle, resourceType, mode, prompt, history[] }`
  - **Response**: `{ success, reply, mode, sources: [{ unitId, fileName, pageRange, snippet }], cached, remainingDailyQuota }`
- `POST /api/ai/flashcards`
  - **Request**: `{ subjectId, unitId, resourceType, count }`
  - **Response**: `{ success, deckId, cards: [{ front, back, sourceLabel }], cached }`
- `POST /api/ai/quiz`
  - **Request**: `{ subjectId, unitId, resourceType, difficulty, count }`
  - **Response**: `{ success, quizId, questions: [{ id, prompt, options, correctIndex, explanation, sourceLabel }] }`
- `GET /api/ai/history` & `DELETE /api/ai/history/:id` (Authenticated logged-in user saved decks/doubts)
- `POST /api/ai/config` (Admin-only kill switch & per-subject enable/disable + usage counters)

## 3. Proposed Server Env Variables (Phase 2 Only — Names Only)
- `AI_ENABLED` (`false` until approved)
- `AI_PROVIDER` (`gemini` | `groq` | `openrouter` via pluggable adapter)
- `AI_MODEL`
- `AI_API_KEY` (Render server env only)
- `AI_DAILY_LIMIT_PER_USER`
- `AI_MAX_COST_GUARD_ENABLED`
