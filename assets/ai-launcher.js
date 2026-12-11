/**
 * Engineering Notes Hub - Lazy Launcher for Study AI Assistant (Phase 1 UI-Only)
 * Injects only the lightweight floating "Ask AI" trigger on initial load.
 * Defers loading assets/ai-assistant.css and assets/ai-assistant.js until clicked.
 */
(function () {
    'use strict';

    const AI_UI_STORAGE_KEY = 'enh_ai_ui_enabled';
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

    function injectMinimalFabStyles() {
        if (document.getElementById('askAiLauncherStyle')) return;
        const style = document.createElement('style');
        style.id = 'askAiLauncherStyle';
        style.textContent = `
            .ask-ai-fab {
                position: fixed;
                right: 20px;
                bottom: 20px;
                z-index: 1400;
                display: inline-flex;
                align-items: center;
                gap: 8px;
                min-height: 46px;
                padding: 10px 18px;
                border-radius: 9999px;
                border: 1px solid rgba(255, 255, 255, 0.22);
                background: #0071e3;
                color: #ffffff;
                font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Plus Jakarta Sans", sans-serif;
                font-size: 0.9rem;
                font-weight: 600;
                letter-spacing: -0.01em;
                box-shadow: 0 10px 28px rgba(0, 113, 227, 0.28), 0 2px 8px rgba(0, 0, 0, 0.12);
                cursor: pointer;
                transform: translateZ(0);
                will-change: transform, opacity;
                transition: transform 0.2s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.2s ease, background-color 0.2s ease;
                -webkit-tap-highlight-color: transparent;
            }
            .ask-ai-fab:hover {
                transform: translateY(-2px);
                background: #0066cc;
            }
            .ask-ai-fab:active {
                transform: scale(0.96);
            }
            .ask-ai-fab.is-tucked {
                opacity: 0 !important;
                pointer-events: none !important;
                transform: translateY(16px) scale(0.92) !important;
            }
            .ask-ai-fab:focus-visible {
                outline: 2px solid #0071e3;
                outline-offset: 3px;
            }
            .ask-ai-fab-pill {
                font-size: 0.66rem;
                font-weight: 700;
                text-transform: uppercase;
                letter-spacing: 0.04em;
                padding: 2px 7px;
                border-radius: 9999px;
                background: rgba(255, 255, 255, 0.2);
                color: #ffffff;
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
            @media (max-width: 640px) {
                .ask-ai-fab {
                    right: 14px;
                    bottom: 14px;
                    padding: 10px 15px;
                    min-height: 44px;
                    font-size: 0.86rem;
                }
            }
            @media (prefers-reduced-motion: reduce) {
                .ask-ai-fab { transition: none !important; }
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
                link.href = `${base}ai-assistant.css?v=3.8`;
                document.head.appendChild(link);
            }

            if (window.StudyAIAssistant && typeof window.StudyAIAssistant.open === 'function') {
                assetsLoaded = true;
                resolve();
                return;
            }

            const script = document.createElement('script');
            script.id = 'studyAiAssistantScript';
            script.src = `${base}ai-assistant.js?v=3.8`;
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

    function updateFabOverlapState() {
        const fab = document.getElementById('askAiFloatingBtn');
        if (!fab) return;
        const navTargets = document.querySelectorAll('.chapter-pagination, .page-btn, footer');
        if (!navTargets || navTargets.length === 0) {
            fab.classList.remove('is-tucked');
            return;
        }
        const fabRect = fab.getBoundingClientRect();
        const vh = window.innerHeight || document.documentElement.clientHeight;
        let overlaps = false;
        navTargets.forEach((el) => {
            if (!el || el.offsetParent === null) return;
            const r = el.getBoundingClientRect();
            const verticallyNear = r.top < vh - 8 && r.bottom > vh - 96;
            const horizontallyNear = r.right > Math.max(0, (window.innerWidth || 390) - fabRect.width - 42);
            if (verticallyNear && horizontallyNear) {
                overlaps = true;
            }
        });
        fab.classList.toggle('is-tucked', overlaps);
    }

    function syncLauncherVisibility() {
        const existing = document.getElementById('askAiFloatingBtn');
        const enabled = isEnabled();
        if (!enabled) {
            if (existing) existing.remove();
            return;
        }
        if (existing) {
            updateFabOverlapState();
            return;
        }

        injectMinimalFabStyles();
        const btn = document.createElement('button');
        btn.id = 'askAiFloatingBtn';
        btn.type = 'button';
        btn.className = 'ask-ai-fab';
        btn.setAttribute('aria-label', 'Ask Study AI Assistant (Preview)');
        btn.setAttribute('aria-haspopup', 'dialog');
        btn.setAttribute('title', 'Ask Study AI (Coming soon — UI Preview)');
        btn.innerHTML = `
            <i class="fa-solid fa-wand-magic-sparkles" aria-hidden="true"></i>
            <span>Ask AI</span>
            <span class="ask-ai-fab-pill">Soon</span>
        `;
        btn.addEventListener('click', () => openAssistantPanel());
        document.body.appendChild(btn);
        updateFabOverlapState();
    }

    let fabScrollRaf = null;
    function scheduleFabOverlapCheck() {
        if (fabScrollRaf) return;
        fabScrollRaf = requestAnimationFrame(() => {
            fabScrollRaf = null;
            updateFabOverlapState();
        });
    }

    window.openStudyAI = openAssistantPanel;
    window.syncStudyAILauncher = syncLauncherVisibility;

    document.addEventListener('DOMContentLoaded', syncLauncherVisibility);
    window.addEventListener('scroll', scheduleFabOverlapCheck, { passive: true });
    window.addEventListener('resize', scheduleFabOverlapCheck, { passive: true });
    window.addEventListener('academicStateRefreshed', scheduleFabOverlapCheck);
    window.addEventListener('enh_ai_flag_changed', syncLauncherVisibility);
    window.addEventListener('storage', (e) => {
        if (e && e.key === AI_UI_STORAGE_KEY) syncLauncherVisibility();
    });
})();
