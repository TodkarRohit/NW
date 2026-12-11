/**
 * Engineering Notes Hub - Lazy Launcher for Study AI Assistant (Phase 1 UI-Only)
 * Dockable + Collapsible launcher: docks cleanly inside .header-right-actions by default
 * (zero card/PDF/pagination/footer overlap) and supports collapsible floating corner mode
 * with reserved bottom spacing and full clickability at footer and Assignments page.
 */
(function () {
    'use strict';

    const AI_UI_STORAGE_KEY = 'enh_ai_ui_enabled';
    const AI_DOCK_STORAGE_KEY = 'enh_ai_dock_mode'; // 'header' | 'floating' | 'collapsed'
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
            if (raw === 'floating' || raw === 'collapsed' || raw === 'header') {
                return raw;
            }
        } catch (e) {}
        return 'header';
    }

    function setDockMode(mode) {
        const normalized = (mode === 'floating' || mode === 'collapsed') ? mode : 'header';
        try {
            localStorage.setItem(AI_DOCK_STORAGE_KEY, normalized);
        } catch (e) {}
        syncLauncherPlacement();
        if (window.StudyAIAssistant && typeof window.StudyAIAssistant.refresh === 'function') {
            window.StudyAIAssistant.refresh();
        }
        return normalized;
    }

    function getHeaderDockContainer() {
        return document.querySelector('.hub-header .header-right-actions, .viewer-header .header-right-actions, .assignments-header .header-right-actions, .header-right-actions');
    }

    function injectMinimalFabStyles() {
        if (document.getElementById('askAiLauncherStyle')) return;
        const style = document.createElement('style');
        style.id = 'askAiLauncherStyle';
        style.textContent = `
            .ask-ai-dock {
                display: inline-flex;
                align-items: center;
                gap: 6px;
                z-index: 1400;
            }
            .ask-ai-dock.is-floating {
                position: fixed;
                right: 18px;
                bottom: 18px;
                z-index: 1400;
            }
            .ask-ai-dock.is-collapsed {
                position: fixed;
                right: 0;
                bottom: 20px;
                z-index: 1400;
                gap: 0;
            }
            .ask-ai-fab {
                display: inline-flex;
                align-items: center;
                justify-content: center;
                gap: 7px;
                min-height: 40px;
                padding: 8px 14px;
                border-radius: 9999px;
                border: 1px solid rgba(255, 255, 255, 0.22);
                background: #0071e3;
                color: #ffffff;
                font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Plus Jakarta Sans", sans-serif;
                font-size: 0.85rem;
                font-weight: 600;
                letter-spacing: -0.01em;
                box-shadow: 0 4px 14px rgba(0, 113, 227, 0.24);
                cursor: pointer;
                transform: translateZ(0);
                transition: transform 0.2s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.2s ease, background-color 0.2s ease;
                -webkit-tap-highlight-color: transparent;
                white-space: nowrap;
            }
            .ask-ai-dock.is-floating .ask-ai-fab {
                min-height: 44px;
                padding: 10px 16px;
                box-shadow: 0 10px 28px rgba(0, 113, 227, 0.28), 0 2px 8px rgba(0, 0, 0, 0.14);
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
                transform: translateY(-1px);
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
                padding: 2px 6px;
                border-radius: 9999px;
                background: rgba(255, 255, 255, 0.22);
                color: #ffffff;
            }
            .ask-ai-dock.is-header-docked .ask-ai-fab-pill {
                display: none;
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
            .ask-ai-dock.is-header-docked .ask-ai-collapse-btn {
                display: none;
            }
            .ask-ai-dock.is-collapsed .ask-ai-collapse-btn {
                border-radius: 0;
                display: none;
            }
            html[data-theme="dark"] .ask-ai-fab,
            body[data-theme="dark"] .ask-ai-fab {
                background: #0a84ff;
                border-color: rgba(255, 255, 255, 0.18);
                box-shadow: 0 6px 20px rgba(10, 132, 255, 0.3);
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
            /* Reserve bottom clearance whenever floating corner mode is active */
            body.ask-ai-floating-active .home-main,
            body.ask-ai-floating-active .assignments-main,
            body.ask-ai-floating-active .content-panel {
                padding-bottom: 88px !important;
            }
            body.ask-ai-floating-active footer {
                padding-bottom: 72px !important;
            }
            @media (max-width: 820px) {
                .ask-ai-dock.is-header-docked .ask-ai-fab {
                    min-height: 36px;
                    padding: 6px 10px;
                    font-size: 0.78rem;
                    gap: 5px;
                }
            }
            @media (max-width: 640px) {
                .ask-ai-dock.is-floating {
                    right: 12px;
                    bottom: 12px;
                }
                .ask-ai-dock.is-floating .ask-ai-fab {
                    padding: 9px 14px;
                    min-height: 42px;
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
                link.href = `${base}ai-assistant.css?v=4.1`;
                document.head.appendChild(link);
            }

            if (window.StudyAIAssistant && typeof window.StudyAIAssistant.open === 'function') {
                assetsLoaded = true;
                resolve();
                return;
            }

            const script = document.createElement('script');
            script.id = 'studyAiAssistantScript';
            script.src = `${base}ai-assistant.js?v=4.1`;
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
        const headerContainer = getHeaderDockContainer();
        const canDockInHeader = Boolean(headerContainer);

        dock.classList.remove('is-header-docked', 'is-floating', 'is-collapsed');
        document.body.classList.remove('ask-ai-floating-active');

        if (mode === 'header' && canDockInHeader) {
            dock.classList.add('is-header-docked');
            if (dock.parentElement !== headerContainer) {
                headerContainer.insertBefore(dock, headerContainer.firstElementChild);
            }
            btn.title = 'Ask Study AI (Coming soon — UI Preview)';
            if (collapseBtn) collapseBtn.title = 'Collapse floating Ask AI button';
        } else if (mode === 'collapsed') {
            dock.classList.add('is-collapsed');
            if (dock.parentElement !== document.body) {
                document.body.appendChild(dock);
            }
            btn.title = 'Expand & Open Study AI';
        } else {
            dock.classList.add('is-floating');
            document.body.classList.add('ask-ai-floating-active');
            if (dock.parentElement !== document.body) {
                document.body.appendChild(dock);
            }
            btn.title = 'Ask Study AI (Coming soon — UI Preview)';
            if (collapseBtn) collapseBtn.title = 'Dock Ask AI to header';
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
        dock.className = 'ask-ai-dock';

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
            const current = getDockMode();
            setDockMode(current === 'floating' ? 'collapsed' : 'header');
        });

        dock.appendChild(btn);
        dock.appendChild(collapseBtn);
        document.body.appendChild(dock);
        syncLauncherPlacement();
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
