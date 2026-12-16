/**
 * Engineering Notes Hub - Lazy Launcher for Study AI Assistant (Phase 1 UI-Only)
 * Docked in the floating bottom-right corner on Homepage, Viewer, and Assignments
 * with 88px bottom clearance on page containers so cards, PDF text, and Next/Prev
 * pagination remain unobstructed, plus an optional edge-collapse toggle.
 */
(function () {
    'use strict';

    const AI_UI_STORAGE_KEY = 'enh_ai_ui_enabled';
    const AI_DOCK_STORAGE_KEY = 'enh_ai_dock_mode'; // 'floating' | 'collapsed'
    let assetsLoaded = false;
    let loadPromise = null;

    function getAssetBase() {
        const p = (window.location && window.location.pathname) || '';
        if (p.includes('/notes/') || p.includes('/question_bank/') || p.includes('/assignments/') || p.includes('/login/')) {
            return '../assets/';
        }
        return 'assets/';
    }

    function isEnabled() {
        if (typeof window.isStudyAIAssistantEnabled === 'function') {
            return window.isStudyAIAssistantEnabled();
        }
        const cfg = window.APP_CONFIG && window.APP_CONFIG.FEATURES;
        if (cfg && cfg.AI_ASSISTANT_UI === false) return false;
        try {
            if (localStorage.getItem(AI_UI_STORAGE_KEY) === 'false') return false;
        } catch (e) {}
        return true;
    }

    function getDockMode() {
        try {
            const raw = localStorage.getItem(AI_DOCK_STORAGE_KEY);
            if (raw === 'collapsed') {
                return 'collapsed';
            }
        } catch (e) {}
        return 'floating';
    }

    function setDockMode(mode) {
        const normalized = mode === 'collapsed' ? 'collapsed' : 'floating';
        try {
            localStorage.setItem(AI_DOCK_STORAGE_KEY, normalized);
        } catch (e) {}
        syncLauncherPlacement();
        if (window.StudyAIAssistant && typeof window.StudyAIAssistant.refresh === 'function') {
            window.StudyAIAssistant.refresh();
        }
        return normalized;
    }

    function injectMinimalFabStyles() {
        if (document.getElementById('askAiLauncherStyle')) return;
        const style = document.createElement('style');
        style.id = 'askAiLauncherStyle';
        style.textContent = `
            .ask-ai-dock {
                position: fixed;
                right: 16px;
                bottom: 16px;
                display: inline-flex;
                align-items: center;
                gap: 6px;
                z-index: 1400;
                transition: transform 0.24s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.22s ease;
            }
            .ask-ai-dock.is-scroll-tucked {
                opacity: 0.42;
                transform: translateY(18px) scale(0.92);
            }
            .ask-ai-dock.is-scroll-tucked:hover,
            .ask-ai-dock.is-scroll-tucked:focus-within {
                opacity: 1;
                transform: translateY(0) scale(1);
            }
            .ask-ai-dock.is-collapsed {
                right: 0;
                bottom: 18px;
                gap: 0;
            }
            .ask-ai-fab {
                display: inline-flex;
                align-items: center;
                justify-content: center;
                gap: 8px;
                min-height: 44px;
                padding: 10px 16px;
                border-radius: 9999px;
                border: 1px solid rgba(255, 255, 255, 0.22);
                background: #0071e3;
                color: #ffffff;
                font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Plus Jakarta Sans", sans-serif;
                font-size: 0.88rem;
                font-weight: 600;
                letter-spacing: -0.01em;
                box-shadow: 0 10px 28px rgba(0, 113, 227, 0.28), 0 2px 8px rgba(0, 0, 0, 0.14);
                cursor: pointer;
                transform: translateZ(0);
                transition: transform 0.2s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.2s ease, background-color 0.2s ease;
                -webkit-tap-highlight-color: transparent;
                white-space: nowrap;
            }
            .ask-ai-dock.is-collapsed .ask-ai-fab {
                border-radius: 9999px 0 0 9999px;
                padding: 9px 12px 9px 14px;
                min-height: 42px;
                border-right: none;
                box-shadow: -4px 4px 16px rgba(0, 113, 227, 0.24);
            }
            .ask-ai-dock.is-collapsed .ask-ai-fab-label,
            .ask-ai-dock.is-collapsed .ask-ai-fab-pill {
                display: none;
            }
            .ask-ai-fab:hover {
                transform: translateY(-2px);
                background: #0066cc;
            }
            .ask-ai-fab:active {
                transform: scale(0.96);
            }
            .ask-ai-fab:focus-visible,
            .ask-ai-collapse-btn:focus-visible {
                outline: 2px solid #0071e3;
                outline-offset: 2px;
            }
            .ask-ai-fab-pill {
                font-size: 0.64rem;
                font-weight: 700;
                text-transform: uppercase;
                letter-spacing: 0.04em;
                padding: 2px 7px;
                border-radius: 9999px;
                background: rgba(255, 255, 255, 0.22);
                color: #ffffff;
            }
            .ask-ai-collapse-btn {
                display: inline-flex;
                align-items: center;
                justify-content: center;
                width: 34px;
                height: 34px;
                border-radius: 9999px;
                border: 1px solid rgba(15, 23, 42, 0.14);
                background: rgba(255, 255, 255, 0.94);
                color: #1d1d1f;
                cursor: pointer;
                box-shadow: 0 4px 12px rgba(0, 0, 0, 0.12);
                transition: transform 0.18s ease, background-color 0.18s ease;
                padding: 0;
            }
            .ask-ai-collapse-btn:hover {
                background: #f2f2f7;
                transform: scale(1.04);
            }
            .ask-ai-dock.is-collapsed .ask-ai-collapse-btn {
                display: none;
            }
            html[data-theme="dark"] .ask-ai-fab,
            body[data-theme="dark"] .ask-ai-fab {
                background: #0a84ff;
                border-color: rgba(255, 255, 255, 0.18);
                box-shadow: 0 10px 28px rgba(10, 132, 255, 0.32), 0 2px 10px rgba(0, 0, 0, 0.45);
            }
            html[data-theme="dark"] .ask-ai-fab:hover,
            body[data-theme="dark"] .ask-ai-fab:hover {
                background: #0077ed;
            }
            html[data-theme="dark"] .ask-ai-collapse-btn,
            body[data-theme="dark"] .ask-ai-collapse-btn {
                background: #2c2c2e;
                color: #f5f5f7;
                border-color: rgba(255, 255, 255, 0.16);
            }
            /* Reserve 96px bottom clearance on scrollable content containers so cards, PDF text, and Next/Prev clear Ask AI */
            body.ask-ai-floating-active .main-content,
            body.ask-ai-floating-active .assignments-main,
            body.ask-ai-floating-active .preview-panel {
                padding-bottom: 96px !important;
            }
            @media (max-width: 640px) {
                body.ask-ai-floating-active footer.footer {
                    padding: 16px 164px 16px 20px;
                    text-align: left;
                }
                body.ask-ai-floating-active footer.footer .developers {
                    justify-content: flex-start;
                }
                .ask-ai-dock {
                    right: 12px;
                    bottom: 12px;
                }
                .ask-ai-dock.is-collapsed {
                    right: 0;
                    bottom: 14px;
                }
                .ask-ai-fab {
                    padding: 9px 14px;
                    min-height: 44px;
                    font-size: 0.84rem;
                }
            }
            @media (prefers-reduced-motion: reduce) {
                .ask-ai-fab,
                .ask-ai-collapse-btn { transition: none !important; }
                .ask-ai-fab:hover { transform: none !important; }
            }
        `;
        document.head.appendChild(style);
    }

    function loadAssistantAssets() {
        if (assetsLoaded) return Promise.resolve();
        if (loadPromise) return loadPromise;

        const base = getAssetBase();
        loadPromise = new Promise((resolve, reject) => {
            if (!document.getElementById('studyAiAssistantStyles')) {
                const link = document.createElement('link');
                link.id = 'studyAiAssistantStyles';
                link.rel = 'stylesheet';
                link.href = `${base}ai-assistant.css?v=4.6`;
                document.head.appendChild(link);
            }

            if (window.StudyAIAssistant && typeof window.StudyAIAssistant.open === 'function') {
                assetsLoaded = true;
                resolve();
                return;
            }

            const script = document.createElement('script');
            script.id = 'studyAiAssistantScript';
            script.src = `${base}ai-assistant.js?v=4.5`;
            script.onload = () => {
                assetsLoaded = true;
                resolve();
            };
            script.onerror = (err) => {
                loadPromise = null;
                reject(err);
            };
            document.body.appendChild(script);
        });

        return loadPromise;
    }

    async function openAssistantPanel(initialAction = null) {
        const fab = document.getElementById('askAiFloatingBtn');
        if (fab) fab.setAttribute('aria-busy', 'true');
        try {
            await loadAssistantAssets();
            if (window.StudyAIAssistant && typeof window.StudyAIAssistant.open === 'function') {
                window.StudyAIAssistant.open(initialAction);
            }
        } catch (err) {
            console.warn('[StudyAI Launcher] Failed to lazy-load UI module:', err);
        } finally {
            if (fab) fab.removeAttribute('aria-busy');
        }
    }

    function syncLauncherPlacement() {
        const dock = document.getElementById('askAiDock');
        const btn = document.getElementById('askAiFloatingBtn');
        const collapseBtn = document.getElementById('askAiCollapseBtn');
        if (!dock || !btn) return;

        const mode = getDockMode();
        dock.classList.remove('is-floating', 'is-collapsed');
        if (dock.parentElement !== document.body) {
            document.body.appendChild(dock);
        }

        if (mode === 'collapsed') {
            dock.classList.add('is-collapsed');
            document.body.classList.remove('ask-ai-floating-active');
            btn.title = 'Expand & Open Study AI';
        } else {
            dock.classList.add('is-floating');
            document.body.classList.add('ask-ai-floating-active');
            btn.title = 'Ask Study AI (Coming soon — UI Preview)';
            if (collapseBtn) collapseBtn.title = 'Collapse Ask AI pill to right edge';
        }
    }

    function syncLauncherVisibility() {
        const existingDock = document.getElementById('askAiDock');
        const enabled = isEnabled();
        if (!enabled) {
            if (existingDock) existingDock.remove();
            document.body.classList.remove('ask-ai-floating-active');
            return;
        }
        if (existingDock) {
            syncLauncherPlacement();
            return;
        }

        injectMinimalFabStyles();
        const dock = document.createElement('div');
        dock.id = 'askAiDock';
        dock.className = 'ask-ai-dock is-floating';

        const btn = document.createElement('button');
        btn.id = 'askAiFloatingBtn';
        btn.type = 'button';
        btn.className = 'ask-ai-fab';
        btn.setAttribute('aria-label', 'Ask Study AI Assistant (Preview)');
        btn.setAttribute('aria-haspopup', 'dialog');
        btn.innerHTML = `
            <i class="fa-solid fa-wand-magic-sparkles" aria-hidden="true"></i>
            <span class="ask-ai-fab-label">Ask AI</span>
            <span class="ask-ai-fab-pill">Soon</span>
        `;
        btn.addEventListener('click', () => {
            if (getDockMode() === 'collapsed') {
                setDockMode('floating');
            }
            openAssistantPanel();
        });

        const collapseBtn = document.createElement('button');
        collapseBtn.id = 'askAiCollapseBtn';
        collapseBtn.type = 'button';
        collapseBtn.className = 'ask-ai-collapse-btn';
        collapseBtn.setAttribute('aria-label', 'Minimize Ask AI button to edge');
        collapseBtn.innerHTML = '<i class="fa-solid fa-chevron-right" aria-hidden="true"></i>';
        collapseBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            setDockMode('collapsed');
        });

        dock.appendChild(btn);
        dock.appendChild(collapseBtn);
        document.body.appendChild(dock);
        syncLauncherPlacement();

        let scrollTuckTimer = null;
        let lastScrollY = window.scrollY || 0;
        const onReaderScroll = (evt) => {
            const currentDock = document.getElementById('askAiDock');
            if (!currentDock || getDockMode() === 'collapsed') return;
            const target = evt && evt.target;
            const panelTop = (target && typeof target.scrollTop === 'number') ? target.scrollTop : (window.scrollY || 0);
            const isScrollingDown = panelTop > lastScrollY + 4;
            lastScrollY = panelTop;
            if (isScrollingDown) {
                currentDock.classList.add('is-scroll-tucked');
            }
            if (scrollTuckTimer) clearTimeout(scrollTuckTimer);
            scrollTuckTimer = setTimeout(() => {
                currentDock.classList.remove('is-scroll-tucked');
            }, 900);
        };
        window.addEventListener('scroll', onReaderScroll, { passive: true });
        const previewPanel = document.getElementById('previewPanel');
        if (previewPanel) {
            previewPanel.addEventListener('scroll', onReaderScroll, { passive: true });
        }
    }

    window.openStudyAI = openAssistantPanel;
    window.syncStudyAILauncher = syncLauncherVisibility;
    window.getStudyAIDockMode = getDockMode;
    window.setStudyAIDockMode = setDockMode;

    document.addEventListener('DOMContentLoaded', syncLauncherVisibility);
    window.addEventListener('enh_ai_flag_changed', syncLauncherVisibility);
    window.addEventListener('storage', (e) => {
        if (e && (e.key === AI_UI_STORAGE_KEY || e.key === AI_DOCK_STORAGE_KEY)) syncLauncherVisibility();
    });
})();
