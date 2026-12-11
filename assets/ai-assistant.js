/**
 * Engineering Notes Hub - Study AI Assistant (Phase 1 UI-Only)
 * Honest Coming Soon state: zero external AI calls, zero API keys, zero fake answers.
 */
(function () {
    'use strict';

    const AI_UI_STORAGE_KEY = 'enh_ai_ui_enabled';

    const QUICK_ACTIONS = [
        { id: 'explain', label: 'Explain simply', icon: 'fa-solid fa-lightbulb' },
        { id: 'flashcards', label: 'Flashcards', icon: 'fa-solid fa-layer-group', targetTab: 'flashcards' },
        { id: 'outline10', label: '10-mark answer outline', icon: 'fa-solid fa-list-ol' },
        { id: 'important', label: 'Important questions', icon: 'fa-solid fa-star' },
        { id: 'quiz', label: 'Quiz me', icon: 'fa-solid fa-circle-question', targetTab: 'quiz' },
        { id: 'summarize', label: 'Summarize unit', icon: 'fa-solid fa-align-left' }
    ];

    const CONTRACT = Object.freeze({
        version: '1.0-phase1-ui',
        backendConnected: false,
        endpoints: Object.freeze({
            chat: 'POST /api/ai/chat',
            flashcards: 'POST /api/ai/flashcards',
            quiz: 'POST /api/ai/quiz',
            history: 'GET /api/ai/history',
            config: 'POST /api/ai/config'
        }),
        envVarsServerOnly: ['AI_PROVIDER', 'AI_MODEL', 'AI_API_KEY', 'AI_DAILY_LIMIT_PER_USER', 'AI_ENABLED']
    });

    function escapeHtml(str) {
        return String(str || '').replace(/[&<>"']/g, (ch) => ({
            '&': '&amp;',
            '<': '&lt;',
            '>': '&gt;',
            '"': '&quot;',
            "'": '&#39;'
        }[ch] || ch));
    }

    function resolveStudyContext() {
        const path = (window.location && window.location.pathname) || '';
        const params = new URLSearchParams(window.location.search || '');
        const rawSubj = (params.get('subject') || '').trim();
        const typeParam = (params.get('type') || '').trim().toLowerCase();

        const subj = (rawSubj && typeof window.findCatalogSubject === 'function')
            ? window.findCatalogSubject(rawSubj)
            : null;

        let activeBranch = localStorage.getItem('user_branch') || 'ALL';
        const activeBranchEl = document.querySelector('.branch-item.active');
        if (activeBranchEl && activeBranchEl.dataset && activeBranchEl.dataset.branch) {
            activeBranch = activeBranchEl.dataset.branch;
        } else if (subj && Array.isArray(subj.branches) && subj.branches.length > 0 && activeBranch === 'ALL') {
            activeBranch = subj.branches.join(', ');
        }

        let resourceType = 'Subject Explorer';
        if (path.includes('/assignments/')) {
            resourceType = 'Assignments';
        } else if (path.includes('/viewer.html')) {
            resourceType = (typeParam === 'qb' || typeParam === 'question_bank') ? 'Question Banks' : 'Study Notes';
        }

        let unitTitle = '';
        const activeViewerUnit = document.querySelector('#chapterList .chapter-item.active .chapter-item-title');
        const activeAssUnit = document.querySelector('#chapterNavPills .chapter-pill.active .chapter-pill-title');
        if (activeViewerUnit && activeViewerUnit.textContent) {
            unitTitle = activeViewerUnit.textContent.trim();
        } else if (activeAssUnit && activeAssUnit.textContent) {
            unitTitle = activeAssUnit.textContent.trim();
        } else {
            const subEl = document.getElementById('subjectTitle');
            if (!subj && subEl && subEl.textContent) unitTitle = '';
        }

        const subjectTitle = subj ? subj.title : '';
        const subjectCode = subj ? (subj.code || '') : '';
        const semester = subj ? (subj.semester || '') : '';

        const summaryParts = [];
        if (activeBranch && activeBranch !== 'ALL') summaryParts.push(activeBranch);
        if (semester) summaryParts.push(semester);
        if (subjectTitle) summaryParts.push(subjectTitle);
        if (unitTitle) summaryParts.push(unitTitle);
        summaryParts.push(resourceType);

        return {
            branch: activeBranch || 'ALL',
            semester,
            subjectId: subj ? subj.id : rawSubj,
            subjectCode,
            subjectTitle,
            unitTitle,
            resourceType,
            summary: summaryParts.filter(Boolean).join(' • ')
        };
    }

    let state = {
        isOpen: false,
        activeTab: 'chat',
        thread: [],
        flashcardIdx: 0,
        flashcardFlipped: false,
        flashcardOrder: [0, 1, 2],
        quizIdx: 0,
        quizSelections: {}
    };

    function getPreviewFlashcards(ctx) {
        const scope = ctx.unitTitle || ctx.subjectTitle || 'Selected NMIET Unit';
        return [
            {
                front: `[UI Structure Slot 1] Key definition prompt for "${scope}"`,
                back: 'Coming soon (Phase 2): Step-by-step concept summary + verified NMIET note source citation will load here once AI backend is enabled.'
            },
            {
                front: `[UI Structure Slot 2] Time/Space or Core Formula comparison for "${scope}"`,
                back: 'Coming soon (Phase 2): Structured exam points & formulas extracted from approved unit PDFs will appear here.'
            },
            {
                front: `[UI Structure Slot 3] Common Exam Mistake / Quick Check for "${scope}"`,
                back: 'Coming soon (Phase 2): Interactive flip deck can then be saved to your logged-in student account.'
            }
        ];
    }

    function getPreviewQuiz(ctx) {
        const scope = ctx.unitTitle || ctx.subjectTitle || 'Selected Unit';
        return [
            {
                prompt: `[Quiz UI Slot 1 of 3] Sample MCQ layout for "${scope}" — Select any option to test the stepper UI:`,
                options: [
                    'A. Core concept definition option (Preview slot)',
                    'B. Alternative mechanism comparison option (Preview slot)',
                    'C. Boundary / edge-case statement (Preview slot)',
                    'D. None of the above (Preview slot)'
                ]
            },
            {
                prompt: `[Quiz UI Slot 2 of 3] Application question UI layout for "${scope}":`,
                options: [
                    'A. Step-by-step trace output 1',
                    'B. Step-by-step trace output 2',
                    'C. Complexity / derivation result 3',
                    'D. Requires uploaded PDF context in Phase 2'
                ]
            },
            {
                prompt: `[Quiz UI Slot 3 of 3] 2-Mark exam quick-check UI layout for "${scope}":`,
                options: [
                    'A. Primary property true',
                    'B. Secondary condition true',
                    'C. Both A & B hold in standard NMIET syllabus',
                    'D. Answered once Phase 2 AI backend connects'
                ]
            }
        ];
    }

    function ensureBackdrop() {
        let backdrop = document.getElementById('studyAiBackdrop');
        if (backdrop) return backdrop;

        backdrop = document.createElement('div');
        backdrop.id = 'studyAiBackdrop';
        backdrop.className = 'study-ai-backdrop';
        backdrop.setAttribute('role', 'dialog');
        backdrop.setAttribute('aria-modal', 'true');
        backdrop.setAttribute('aria-labelledby', 'studyAiPanelHeading');

        backdrop.innerHTML = `
            <div class="study-ai-panel" id="studyAiPanel">
                <header class="study-ai-header">
                    <div class="study-ai-title-wrap">
                        <div class="study-ai-avatar" aria-hidden="true">
                            <i class="fa-solid fa-wand-magic-sparkles"></i>
                        </div>
                        <div class="study-ai-title-text">
                            <h3 id="studyAiPanelHeading">Study AI Assistant <span class="study-ai-phase-pill">Coming Soon</span></h3>
                            <p id="studyAiHeaderSubtitle">Phase 1 UI Preview • Subject-aware study companion</p>
                        </div>
                    </div>
                    <div class="study-ai-header-actions">
                        <button type="button" class="study-ai-dock-btn" id="studyAiDockToggleBtn" title="Switch Ask AI between Header Dock & Floating Corner">
                            <i class="fa-solid fa-thumbtack" aria-hidden="true"></i>
                            <span id="studyAiDockToggleLabel">Float Pill</span>
                        </button>
                        <button type="button" class="study-ai-close-btn" id="studyAiCloseBtn" aria-label="Close Study AI panel">
                            <i class="fa-solid fa-xmark"></i>
                        </button>
                    </div>
                </header>

                <nav class="study-ai-tabs" aria-label="Study AI sections">
                    <button type="button" class="study-ai-tab-btn active" data-ai-tab="chat">
                        <i class="fa-solid fa-comments"></i> <span>Ask</span>
                    </button>
                    <button type="button" class="study-ai-tab-btn" data-ai-tab="flashcards">
                        <i class="fa-solid fa-layer-group"></i> <span>Cards</span>
                    </button>
                    <button type="button" class="study-ai-tab-btn" data-ai-tab="quiz">
                        <i class="fa-solid fa-circle-check"></i> <span>Quiz</span>
                    </button>
                    <button type="button" class="study-ai-tab-btn" data-ai-tab="saved">
                        <i class="fa-solid fa-bookmark"></i> <span>Saved</span>
                    </button>
                </nav>

                <div class="study-ai-status-bar" id="studyAiHonestBanner">
                    <i class="fa-solid fa-circle-info" style="margin-top:2px; flex-shrink:0;"></i>
                    <span><strong>AI not connected yet (Phase 1 UI):</strong> Explore layout, context detection &amp; study tools. Backend model integration arrives in Phase 2.</span>
                </div>

                <div class="study-ai-context-chip" id="studyAiContextChip">
                    <i class="fa-solid fa-compass"></i>
                    <span>Context:</span>
                    <span class="study-ai-context-value" id="studyAiContextValue">Detecting page context...</span>
                </div>

                <div class="study-ai-body" id="studyAiBody"></div>

                <div class="study-ai-footer-actions" id="studyAiFooterActions"></div>

                <form class="study-ai-compose" id="studyAiComposeForm">
                    <label for="studyAiPromptInput" class="sr-only">Ask a subject doubt</label>
                    <input type="text" id="studyAiPromptInput" placeholder="Ask about this subject or unit (Phase 2 preview)..." autocomplete="off">
                    <button type="submit" class="study-ai-send-btn" id="studyAiSendBtn" aria-label="Preview request">
                        <i class="fa-solid fa-arrow-up"></i>
                    </button>
                </form>
            </div>
        `;

        document.body.appendChild(backdrop);

        const closeBtn = backdrop.querySelector('#studyAiCloseBtn');
        if (closeBtn) closeBtn.addEventListener('click', closePanel);
        const dockBtn = backdrop.querySelector('#studyAiDockToggleBtn');
        if (dockBtn) {
            dockBtn.addEventListener('click', () => {
                if (typeof window.getStudyAIDockMode === 'function' && typeof window.setStudyAIDockMode === 'function') {
                    const current = window.getStudyAIDockMode();
                    const next = current === 'header' ? 'floating' : 'header';
                    window.setStudyAIDockMode(next);
                }
            });
        }
        backdrop.addEventListener('click', (e) => {
            if (e.target === backdrop) closePanel();
        });
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && state.isOpen) closePanel();
        });

        backdrop.querySelectorAll('.study-ai-tab-btn').forEach((btn) => {
            btn.addEventListener('click', () => {
                state.activeTab = btn.getAttribute('data-ai-tab') || 'chat';
                renderBody();
            });
        });

        const form = backdrop.querySelector('#studyAiComposeForm');
        const input = backdrop.querySelector('#studyAiPromptInput');
        if (form && input) {
            form.addEventListener('submit', (e) => {
                e.preventDefault();
                const q = input.value.trim();
                if (!q) return;
                input.value = '';
                queuePreviewPrompt(q, 'custom_doubt');
            });
        }

        return backdrop;
    }

    function queuePreviewPrompt(promptText, mode) {
        const ctx = resolveStudyContext();
        state.activeTab = 'chat';
        state.thread.push({
            id: `msg_${Date.now()}`,
            prompt: promptText,
            mode,
            contextSummary: ctx.summary,
            subjectId: ctx.subjectId || 'general',
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        });
        renderBody();
    }

    function renderChatTab(body, ctx) {
        const chipsHtml = QUICK_ACTIONS.map((a) => `
            <button type="button" class="study-ai-action-chip" data-action-id="${escapeHtml(a.id)}">
                <i class="${escapeHtml(a.icon)}"></i>
                <span>${escapeHtml(a.label)}</span>
            </button>
        `).join('');

        const introHtml = state.thread.length === 0 ? `
            <div class="ai-placeholder-card">
                <h4><i class="fa-solid fa-graduation-cap" style="color:var(--ai-accent);"></i> ${ctx.subjectTitle ? `Ask about ${escapeHtml(ctx.subjectTitle)}` : 'Ready for your study session'}</h4>
                <p style="margin:0; color:var(--ai-muted);">
                    ${ctx.unitTitle
                        ? `Detected <strong>${escapeHtml(ctx.unitTitle)}</strong> (${escapeHtml(ctx.resourceType)}). Pick any quick action above or type a doubt below to preview how Phase 2 will capture your syllabus context.`
                        : `Open any subject's Notes, Question Banks, or Assignments to automatically scope questions to a unit — or test quick actions below.`}
                </p>
            </div>
        ` : '';

        const threadHtml = state.thread.map((item) => `
            <div class="study-ai-msg user">${escapeHtml(item.prompt)}</div>
            <div class="study-ai-msg system">
                <div style="font-weight:700; margin-bottom:4px; display:flex; align-items:center; gap:6px;">
                    <i class="fa-solid fa-clock" style="color:var(--ai-warn-text);"></i>
                    <span>Coming Soon — AI Backend Not Connected Yet</span>
                </div>
                <div style="color:var(--ai-muted);">
                    No external AI call was sent (Phase 1 UI-only). In Phase 2, <code>POST /api/ai/chat</code> will stream a sourced explanation for <strong>${escapeHtml(item.contextSummary)}</strong> using admin-approved materials.
                </div>
                <div class="study-ai-msg-meta">
                    <span>Mode: <code>${escapeHtml(item.mode)}</code></span>
                    <span>&bull;</span>
                    <span>Subject ID: <code>${escapeHtml(item.subjectId)}</code></span>
                    <span>&bull;</span>
                    <span>${escapeHtml(item.timestamp)}</span>
                </div>
            </div>
        `).join('');

        const clearBtnHtml = state.thread.length > 0
            ? `<div style="display:flex; justify-content:flex-end;"><button type="button" class="ai-mini-btn" id="studyAiClearThreadBtn"><i class="fa-solid fa-rotate-left"></i> Clear Preview</button></div>`
            : '';

        body.innerHTML = `
            <div class="study-ai-quick-actions">${chipsHtml}</div>
            ${introHtml}
            <div class="study-ai-thread">${threadHtml}</div>
            ${clearBtnHtml}
        `;

        body.querySelectorAll('.study-ai-action-chip').forEach((chip) => {
            chip.addEventListener('click', () => {
                const action = QUICK_ACTIONS.find((x) => x.id === chip.getAttribute('data-action-id'));
                if (!action) return;
                if (action.targetTab) {
                    state.activeTab = action.targetTab;
                    renderBody();
                    return;
                }
                const subjectScope = ctx.unitTitle || ctx.subjectTitle || 'Engineering Subjects';
                queuePreviewPrompt(`${action.label} — ${subjectScope}`, action.id);
            });
        });

        const clearBtn = body.querySelector('#studyAiClearThreadBtn');
        if (clearBtn) {
            clearBtn.addEventListener('click', () => {
                state.thread = [];
                renderBody();
            });
        }
    }

    function renderFlashcardsTab(body, footerActions, ctx) {
        const cards = getPreviewFlashcards(ctx);
        const mappedIdx = state.flashcardOrder[state.flashcardIdx % cards.length] || 0;
        const card = cards[mappedIdx];
        const flipped = state.flashcardFlipped;

        body.innerHTML = `
            <div class="ai-placeholder-card">
                <h4>Flashcards Generator — Coming Soon (Phase 2)</h4>
                <p style="margin:0; color:var(--ai-muted);">Interactive UI structure preview for <strong>${escapeHtml(ctx.unitTitle || ctx.subjectTitle || 'current study unit')}</strong>. Real AI deck generation connects in Phase 2.</p>
            </div>
            <div class="ai-deck-card ${flipped ? 'is-flipped' : ''}" id="aiDeckCardBtn" tabindex="0" role="button" aria-pressed="${flipped ? 'true' : 'false'}">
                <div class="ai-deck-label">
                    ${flipped ? 'BACK • CONCEPT & SOURCE SLOT (UI PREVIEW)' : 'FRONT • PROMPT SLOT (CLICK TO FLIP PREVIEW)'}
                </div>
                <div class="ai-deck-content">${escapeHtml(flipped ? card.back : card.front)}</div>
                <div style="font-size:0.74rem; color:var(--ai-muted); display:flex; justify-content:space-between;">
                    <span>Card ${(state.flashcardIdx % cards.length) + 1} of ${cards.length}</span>
                    <span>Tap card to flip</span>
                </div>
            </div>
        `;

        if (footerActions) {
            footerActions.innerHTML = `
                <div style="display:flex; gap:6px; flex-wrap:wrap;">
                    <button type="button" class="ai-mini-btn" id="aiCardPrevBtn"><i class="fa-solid fa-chevron-left"></i> Prev</button>
                    <button type="button" class="ai-mini-btn" id="aiCardFlipBtn"><i class="fa-solid fa-rotate"></i> Flip</button>
                    <button type="button" class="ai-mini-btn" id="aiCardNextBtn">Next <i class="fa-solid fa-chevron-right"></i></button>
                </div>
                <div style="display:flex; gap:6px; flex-wrap:wrap;">
                    <button type="button" class="ai-mini-btn" id="aiCardShuffleBtn"><i class="fa-solid fa-shuffle"></i> Shuffle</button>
                    <button type="button" class="ai-mini-btn" disabled title="Requires Phase 2 backend + student login"><i class="fa-solid fa-bookmark"></i> Save Deck</button>
                </div>
            `;
            footerActions.classList.add('is-visible');
        }

        const toggleFlip = () => {
            state.flashcardFlipped = !state.flashcardFlipped;
            renderBody();
        };
        const cardBtn = body.querySelector('#aiDeckCardBtn');
        if (cardBtn) {
            cardBtn.addEventListener('click', toggleFlip);
            cardBtn.addEventListener('keydown', (e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    toggleFlip();
                }
            });
        }
        footerActions?.querySelector('#aiCardFlipBtn')?.addEventListener('click', toggleFlip);
        footerActions?.querySelector('#aiCardPrevBtn')?.addEventListener('click', () => {
            state.flashcardIdx = (state.flashcardIdx - 1 + cards.length) % cards.length;
            state.flashcardFlipped = false;
            renderBody();
        });
        footerActions?.querySelector('#aiCardNextBtn')?.addEventListener('click', () => {
            state.flashcardIdx = (state.flashcardIdx + 1) % cards.length;
            state.flashcardFlipped = false;
            renderBody();
        });
        footerActions?.querySelector('#aiCardShuffleBtn')?.addEventListener('click', () => {
            state.flashcardOrder = [...state.flashcardOrder].reverse();
            state.flashcardFlipped = false;
            renderBody();
        });
    }

    function renderQuizTab(body, footerActions, ctx) {
        const questions = getPreviewQuiz(ctx);
        const qIdx = state.quizIdx % questions.length;
        const q = questions[qIdx];
        const chosen = state.quizSelections[qIdx];

        const optsHtml = q.options.map((opt, idx) => `
            <button type="button" class="ai-quiz-option ${chosen === idx ? 'selected' : ''}" data-quiz-opt="${idx}">
                <span>${escapeHtml(opt)}</span>
            </button>
        `).join('');

        body.innerHTML = `
            <div class="ai-placeholder-card">
                <h4>Unit Practice Quiz — Coming Soon (Phase 2)</h4>
                <p style="margin:0; color:var(--ai-muted);">Interactive stepper UI for <strong>${escapeHtml(ctx.unitTitle || ctx.subjectTitle || 'selected subject')}</strong>. Answer grading connects in Phase 2.</p>
            </div>
            <div class="ai-quiz-box">
                <div style="font-size:0.74rem; font-weight:700; color:var(--ai-accent); display:flex; justify-content:space-between;">
                    <span>QUESTION ${qIdx + 1} OF ${questions.length} (UI PREVIEW)</span>
                    <span>Score: Pending Phase 2</span>
                </div>
                <div style="font-size:0.88rem; font-weight:600; line-height:1.4;">${escapeHtml(q.prompt)}</div>
                <div style="display:flex; flex-direction:column; gap:6px;">${optsHtml}</div>
            </div>
        `;

        if (footerActions) {
            footerActions.innerHTML = `
                <button type="button" class="ai-mini-btn" id="aiQuizPrevBtn" ${qIdx === 0 ? 'disabled' : ''}>Prev</button>
                <button type="button" class="ai-mini-btn" id="aiQuizCheckBtn" disabled title="Grading activates in Phase 2">Check Answer (Phase 2)</button>
                <button type="button" class="ai-mini-btn" id="aiQuizNextBtn">${qIdx === questions.length - 1 ? 'Restart Preview' : 'Next'}</button>
            `;
            footerActions.classList.add('is-visible');
        }

        body.querySelectorAll('.ai-quiz-option').forEach((btn) => {
            btn.addEventListener('click', () => {
                state.quizSelections[qIdx] = Number(btn.getAttribute('data-quiz-opt'));
                renderBody();
            });
        });
        footerActions?.querySelector('#aiQuizPrevBtn')?.addEventListener('click', () => {
            if (state.quizIdx > 0) state.quizIdx -= 1;
            renderBody();
        });
        footerActions?.querySelector('#aiQuizNextBtn')?.addEventListener('click', () => {
            state.quizIdx = (state.quizIdx + 1) % questions.length;
            renderBody();
        });
    }

    function renderSavedTab(body) {
        const user = (window.authService && typeof window.authService.getCurrentUser === 'function')
            ? window.authService.getCurrentUser()
            : null;
        const isAdmin = typeof window.checkIsAdmin === 'function' ? window.checkIsAdmin() : false;
        const isLauncherEnabled = localStorage.getItem(AI_UI_STORAGE_KEY) !== 'false';

        body.innerHTML = `
            <div class="ai-placeholder-card">
                <h4><i class="fa-solid fa-bookmark" style="color:var(--ai-accent);"></i> Saved Study Decks &amp; History</h4>
                <p style="margin:0 0 8px 0; color:var(--ai-muted);">
                    ${user
                        ? `Signed in as <strong>${escapeHtml(user.username || 'Student')}</strong>. Per-user saved flashcards, quiz scores &amp; doubt history will sync here in Phase 2.`
                        : 'Guest mode active. Login will let you save flashcards and revision history per user once Phase 2 launches.'}
                </p>
                <div style="font-size:0.78rem; padding:10px; border-radius:10px; border:1px dashed var(--ai-border); color:var(--ai-muted); text-align:center;">
                    No saved AI items yet (Phase 1 UI-only preview)
                </div>
            </div>

            <div class="ai-placeholder-card">
                <h4><i class="fa-solid fa-code" style="color:var(--ai-accent);"></i> Frontend / Backend Interface Contract</h4>
                <p style="margin:0 0 6px 0; color:var(--ai-muted);">Prepared endpoints (inactive in Phase 1; keys kept strictly on Render server env):</p>
                <div style="font-size:0.75rem; color:var(--ai-muted); display:flex; flex-direction:column; gap:3px;">
                    <code>${CONTRACT.endpoints.chat}</code>
                    <code>${CONTRACT.endpoints.flashcards}</code>
                    <code>${CONTRACT.endpoints.quiz}</code>
                    <code>${CONTRACT.endpoints.history}</code>
                    <code>${CONTRACT.endpoints.config}</code>
                </div>
            </div>

            ${isAdmin ? `
                <div class="ai-placeholder-card">
                    <h4><i class="fa-solid fa-sliders" style="color:var(--ai-accent);"></i> Admin Preview Flag Control</h4>
                    <p style="margin:0 0 8px 0; color:var(--ai-muted);">Feature flag in <code>assets/config.js</code> controls Ask AI rollout cleanly with zero cost/DB risk.</p>
                    <button type="button" class="ai-mini-btn" id="aiAdminToggleFlagBtn">
                        <i class="fa-solid ${isLauncherEnabled ? 'fa-eye-slash' : 'fa-eye'}"></i>
                        ${isLauncherEnabled ? 'Hide Ask AI Button on This Browser' : 'Enable Ask AI Button'}
                    </button>
                </div>
            ` : ''}
        `;

        const flagBtn = body.querySelector('#aiAdminToggleFlagBtn');
        if (flagBtn) {
            flagBtn.addEventListener('click', () => {
                const next = localStorage.getItem(AI_UI_STORAGE_KEY) === 'false';
                if (next) {
                    localStorage.removeItem(AI_UI_STORAGE_KEY);
                } else {
                    localStorage.setItem(AI_UI_STORAGE_KEY, 'false');
                }
                window.dispatchEvent(new CustomEvent('enh_ai_flag_changed'));
                renderBody();
            });
        }
    }

    function renderBody() {
        const backdrop = ensureBackdrop();
        const ctx = resolveStudyContext();

        const ctxVal = backdrop.querySelector('#studyAiContextValue');
        if (ctxVal) {
            ctxVal.textContent = ctx.summary;
            ctxVal.title = ctx.summary;
        }
        const subHeader = backdrop.querySelector('#studyAiHeaderSubtitle');
        if (subHeader) {
            subHeader.textContent = ctx.subjectTitle
                ? `${ctx.subjectTitle} • ${ctx.resourceType}`
                : 'Phase 1 UI Preview • Subject-aware study companion';
        }
        const input = backdrop.querySelector('#studyAiPromptInput');
        if (input) {
            input.placeholder = ctx.subjectTitle
                ? `Ask about ${ctx.subjectCode || ctx.subjectTitle} (Phase 2 preview)...`
                : 'Ask about any subject or unit (Phase 2 preview)...';
        }

        backdrop.querySelectorAll('.study-ai-tab-btn').forEach((btn) => {
            btn.classList.toggle('active', (btn.getAttribute('data-ai-tab') || 'chat') === state.activeTab);
        });

        const dockToggleLabel = backdrop.querySelector('#studyAiDockToggleLabel');
        if (dockToggleLabel && typeof window.getStudyAIDockMode === 'function') {
            dockToggleLabel.textContent = window.getStudyAIDockMode() === 'header' ? 'Float Pill' : 'Dock Header';
        }

        const composeForm = backdrop.querySelector('#studyAiComposeForm');
        if (composeForm) {
            composeForm.style.display = state.activeTab === 'chat' ? 'flex' : 'none';
        }

        const footerActions = backdrop.querySelector('#studyAiFooterActions');
        if (footerActions && state.activeTab !== 'flashcards' && state.activeTab !== 'quiz') {
            footerActions.innerHTML = '';
            footerActions.classList.remove('is-visible');
        }

        const body = backdrop.querySelector('#studyAiBody');
        if (!body) return;
        if (state.activeTab === 'flashcards') renderFlashcardsTab(body, footerActions, ctx);
        else if (state.activeTab === 'quiz') renderQuizTab(body, footerActions, ctx);
        else if (state.activeTab === 'saved') renderSavedTab(body);
        else renderChatTab(body, ctx);
    }

    function openPanel(initialAction = null) {
        if (initialAction && QUICK_ACTIONS.some((a) => a.targetTab === initialAction)) {
            state.activeTab = initialAction;
        }
        const backdrop = ensureBackdrop();
        renderBody();
        state.isOpen = true;
        backdrop.classList.add('open');
        const input = backdrop.querySelector('#studyAiPromptInput');
        if (input && state.activeTab === 'chat' && window.innerWidth > 640) {
            setTimeout(() => input.focus(), 120);
        }
    }

    function closePanel() {
        const backdrop = document.getElementById('studyAiBackdrop');
        state.isOpen = false;
        if (backdrop) backdrop.classList.remove('open');
    }

    window.addEventListener('academicStateRefreshed', () => {
        if (state.isOpen) renderBody();
    });

    window.StudyAIContract = Object.freeze({
        ...CONTRACT,
        resolveStudyContext
    });

    window.StudyAIAssistant = {
        open: openPanel,
        close: closePanel,
        refresh: () => { if (state.isOpen) renderBody(); }
    };
})();
