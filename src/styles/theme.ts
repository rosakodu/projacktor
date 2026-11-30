export const THEME_STYLES = `
/* ───── Projacktor Deck Shelves Design Tokens (Sharp / No-radius) ───── */
:where(:root, .projacktor-app-root, .projacktor-modal-root) {
  --ds-surface:        rgba(255, 255, 255, 0.05);
  --ds-surface-hi:     rgba(255, 255, 255, 0.10);
  --ds-surface-card:   rgba(20, 24, 32, 0.92);
  --ds-surface-row:    rgba(255, 255, 255, 0.03);
  --ds-border:         rgba(255, 255, 255, 0.08);
  --ds-border-strong:  rgba(255, 255, 255, 0.16);
  --ds-border-focus:   #1a9fff;
  --ds-text:           #ffffff;
  --ds-text-dim:       rgba(255, 255, 255, 0.70);
  --ds-text-faint:     rgba(255, 255, 255, 0.45);
  --ds-accent:         var(--gpSystemLighterStill, #1a9fff);
  --ds-accent-soft:    rgba(26, 159, 255, 0.20);
  --ds-success:        #10b981;
  --ds-danger:         rgba(255, 90, 90, 0.95);
  --ds-danger-soft:    rgba(255, 80, 80, 0.15);
  --ds-warn:           rgba(255, 200, 90, 0.95);
  --ds-radius-sm:      4px;
  --ds-radius-md:      6px;
  --ds-radius-lg:      8px;
}

/* ───── SteamOS Native Animated Focus Ring (Constraint to Element Inset) ───── */
/* Valve's GamepadUI defines @keyframes _2o99ScTho-Rc-AQV-VR68h with '0% { outline: solid 12px; }',
   which causes the animated white focus ring to explode 12px outside element boundaries for 400ms.
   We override the keyframes to keep outline-width at 2px throughout the animation, and lock
   outline-offset: -2px so the focus ring is strictly constrained within the element's border box. */
@keyframes _2o99ScTho-Rc-AQV-VR68h {
  0% {
    outline-width: 2px !important;
  }
  100% {
    outline-width: 2px !important;
  }
}

._1wPplsegQqCoe06wXPhzKT,
[class*="_1wPplsegQqCoe06wXPhzKT"],
._3FIjYetykQsFYR08l1v7Ls > div,
[class*="_3FIjYetykQsFYR08l1v7Ls"] > div {
  outline-width: 2px !important;
  outline-offset: -2px !important;
  border-radius: var(--ds-radius-md, 6px) !important;
  box-sizing: border-box !important;
}

.projacktor-player-fullscreen:focus,
.projacktor-player-fullscreen.gpfocus,
.projacktor-player-fullscreen.gpfocuswithin {
  outline: none !important;
  border: none !important;
  box-shadow: none !important;
}


.projacktor-app-root {
  position: fixed !important;
  top: 0 !important;
  left: 0 !important;
  right: 0 !important;
  bottom: 0 !important;
  width: 100vw !important;
  height: 100vh !important;
  display: flex;
  flex-direction: column;
  background: #0b1016 !important;
  color: var(--ds-text);
  box-sizing: border-box;
  overflow: hidden !important;
  contain: strict !important;
  z-index: 10;
}

.projacktor-app-root.projacktor-app-playing,
.projacktor-app-root:has(.projacktor-player-fullscreen) {
  z-index: 99999 !important;
  contain: none !important;
}

/* Hide SteamOS Big Picture top status bar (battery/clock/Wi-Fi) and footer legend while playing video */
body:has(.projacktor-player-fullscreen) #header,
body:has(.projacktor-player-fullscreen) #Footer,
body:has(.projacktor-app-playing) #header,
body:has(.projacktor-app-playing) #Footer,
#MainNavMenu-Rest:has(.projacktor-player-fullscreen) #Footer,
#GamepadUI_Full_Root:has(.projacktor-player-fullscreen) #header {
  display: none !important;
  opacity: 0 !important;
  pointer-events: none !important;
}

/* Hide SteamOS Screensaver / Ambient Screen overlays while player is active */
body:has(.projacktor-player-fullscreen) [class*="ScreensaverPopup"],
body:has(.projacktor-player-fullscreen) [class*="screensaver_"],
body:has(.projacktor-player-fullscreen) #ScreensaverPopup,
body:has(.projacktor-player-fullscreen) [class*="AmbientScreen"],
body:has(.projacktor-app-playing) [class*="ScreensaverPopup"],
body:has(.projacktor-app-playing) [class*="screensaver_"],
body:has(.projacktor-app-playing) #ScreensaverPopup,
body:has(.projacktor-app-playing) [class*="AmbientScreen"] {
  display: none !important;
  opacity: 0 !important;
  visibility: hidden !important;
  pointer-events: none !important;
}

/* ───── Projacktor Header Container & Top Header ───── */
.projacktor-header-container {
  width: 100% !important;
  display: flex !important;
  flex-direction: column !important;
  align-items: flex-start !important;
  padding: calc(env(safe-area-inset-top, 0px) + 38px) 52px 14px 52px !important;
  box-sizing: border-box !important;
  gap: 14px !important;
  flex-shrink: 0 !important;
  z-index: 2 !important;
}

.projacktor-top-header {
  position: relative !important;
  z-index: 2 !important;
  display: flex !important;
  align-items: center !important;
  padding: 0 !important;
  flex-shrink: 0 !important;
  background: transparent !important;
  user-select: none !important;
}

.projacktor-top-header h1 {
  margin: 0 !important;
  font-size: 26px !important;
  font-weight: 800 !important;
  color: #ffffff !important;
  letter-spacing: 0.2px !important;
}

/* ───── Projacktor Nav Bar (L1 / Tabs / R1) ───── */
/* Базовые стили оптимизированы для компактных экранов (Steam Deck 854px и <= 1100px) */
.projacktor-nav-bar {
  position: relative !important;
  z-index: 2 !important;
  display: flex !important;
  align-items: center !important;
  justify-content: space-between !important;
  width: 100% !important;
  padding: 0 !important;
  gap: 10px !important;
  height: 34px !important;
  flex-shrink: 0 !important;
  user-select: none !important;
  outline: none !important;
  border: none !important;
  background: transparent !important;
  box-sizing: border-box !important;
}

.projacktor-bumper-pill {
  position: relative !important;
  z-index: 2 !important;
  display: inline-flex !important;
  align-items: center !important;
  justify-content: center !important;
  background: #ffffff !important;
  color: #0b1016 !important;
  font-weight: 800 !important;
  font-size: 12px !important;
  letter-spacing: 0.2px !important;
  padding: 0 8px !important;
  height: 30px !important;
  min-width: 38px !important;
  line-height: 30px !important;
  border-radius: 4px !important;
  border: none !important;
  cursor: pointer !important;
  user-select: none !important;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.4) !important;
  flex-shrink: 0 !important;
  margin: 0 !important;
  box-sizing: border-box !important;
  transition: background 0.12s ease, transform 0.08s ease !important;
}

.projacktor-bumper-pill.l1 {
  border-radius: 8px 4px 4px 4px !important;
}

.projacktor-bumper-pill.r1 {
  border-radius: 4px 8px 4px 4px !important;
}

.projacktor-bumper-pill:hover,
.projacktor-bumper-pill:active {
  background: #e2e8f0 !important;
  color: #000000 !important;
  transform: scale(0.97) !important;
}

.projacktor-tabs-track {
  flex: 1 1 auto !important;
  display: flex !important;
  align-items: center !important;
  justify-content: flex-start !important;
  gap: 16px !important;
  height: 34px !important;
  min-width: 0 !important;
  padding: 0 20px !important;
  scroll-padding: 0 20px !important;
  outline: none !important;
  border-bottom: none !important;
  position: relative !important;
  box-sizing: border-box !important;
  overflow-x: auto !important;
  overflow-y: hidden !important;
  scrollbar-width: none !important;
  -ms-overflow-style: none !important;
  mask-image: linear-gradient(
    to right,
    transparent 0px,
    black 20px,
    black calc(100% - 20px),
    transparent 100%
  ) !important;
  -webkit-mask-image: linear-gradient(
    to right,
    transparent 0px,
    black 20px,
    black calc(100% - 20px),
    transparent 100%
  ) !important;
}

.projacktor-tabs-track::-webkit-scrollbar {
  display: none !important;
}

.projacktor-tab-item {
  flex: 0 0 auto !important;
  display: inline-flex !important;
  align-items: center !important;
  justify-content: center !important;
  text-align: center !important;
  height: 34px !important;
  line-height: 30px !important;
  padding: 0 8px !important;
  font-size: 13px !important;
  font-weight: 600 !important;
  letter-spacing: 0.1px !important;
  color: #8b929a !important;
  background: transparent !important;
  border: none !important;
  border-bottom: 3px solid transparent !important;
  border-radius: 0px !important;
  margin: 0 !important;
  cursor: pointer !important;
  outline: none !important;
  box-shadow: none !important;
  transition: color 0.12s ease, border-color 0.12s ease !important;
  white-space: nowrap !important;
  user-select: none !important;
  box-sizing: border-box !important;
}

.projacktor-tab-item[aria-disabled="true"] {
  opacity: 0.55;
  filter: blur(2px);
  pointer-events: none;
}

.projacktor-tab-item:hover {
  color: #ffffff !important;
  background: transparent !important;
}

.projacktor-tab-item.active {
  color: #ffffff !important;
  font-weight: 700 !important;
  background: transparent !important;
  border-top: none !important;
  border-left: none !important;
  border-right: none !important;
  border-bottom: 3px solid #1a9fff !important;
  border-radius: 0px !important;
  margin: 0 !important;
  outline: none !important;
  box-shadow: none !important;
}

.projacktor-tab-item:focus,
.projacktor-tab-item.gpfocus {
  color: #ffffff !important;
  font-weight: 700 !important;
  background: transparent !important;
  outline: none !important;
  outline-offset: 0 !important;
  box-shadow: none !important;
  border-radius: 0px !important;
  border-top: none !important;
  border-left: none !important;
  border-right: none !important;
}


/* ───── Адаптивность для средних и больших экранов ПК (1080p) ───── */
@media (min-width: 1101px) {
  .projacktor-nav-bar {
    height: 38px !important;
    gap: 16px !important;
  }

  .projacktor-bumper-pill {
    height: 34px !important;
    min-width: 44px !important;
    font-size: 13.5px !important;
    padding: 0 10px !important;
    line-height: 34px !important;
  }

  .projacktor-tabs-track {
    height: 38px !important;
    gap: 8px !important;
    padding: 0 !important;
    scroll-padding: 0 !important;
    mask-image: none !important;
    -webkit-mask-image: none !important;
  }

  .projacktor-tab-item {
    flex: 1 1 0 !important;
    height: 38px !important;
    line-height: 34px !important;
    padding: 0 6px !important;
    font-size: 15px !important;
    letter-spacing: 0.15px !important;
    border-bottom-width: 3.5px !important;
  }

  .projacktor-tab-item.active {
    border-bottom-width: 3.5px !important;
  }
}

/* ───── Дополнительный масштаб для сверхвысоких разрешений 4K ───── */
@media (min-width: 2200px) {
  .projacktor-top-header h1 {
    font-size: 40px !important;
  }

  .projacktor-nav-bar {
    height: 48px !important;
    gap: 18px !important;
  }

  .projacktor-bumper-pill {
    height: 44px !important;
    min-width: 58px !important;
    font-size: 16px !important;
    padding: 0 16px !important;
    line-height: 44px !important;
    border-radius: 6px !important;
  }

  .projacktor-tabs-track {
    height: 48px !important;
    gap: 12px !important;
    padding: 0 !important;
    scroll-padding: 0 !important;
    mask-image: none !important;
    -webkit-mask-image: none !important;
  }

  .projacktor-tab-item {
    flex: 1 1 0 !important;
    height: 48px !important;
    line-height: 44px !important;
    padding: 0 18px !important;
    font-size: 19px !important;
    border-bottom-width: 4px !important;
  }

  .projacktor-tab-item.active {
    border-bottom-width: 4px !important;
  }
}

/* ───── Main Scroll Container (Below Fixed Tab Bar) ───── */
.projacktor-content-scroll {
  width: 100% !important;
  flex: 1 1 0 !important;
  min-height: 0 !important;
  overflow-y: auto !important;
  overflow-x: hidden !important;
  background: #0e141b !important;
  display: flex !important;
  flex-direction: column !important;
  align-items: center !important;
  box-sizing: border-box !important;
  scroll-behavior: smooth !important;
  scroll-padding-top: 14px !important;
  scroll-padding-bottom: 120px !important;
  position: relative !important;
  z-index: 1 !important;
}

/* ───── Sharp Universal Buttons (Deck Shelves ds-btn) ───── */
.ds-btn {
  display: inline-flex !important;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 0 14px !important;
  height: 34px !important;
  min-width: 0 !important;
  font-size: 12.5px !important;
  font-weight: 600;
  background: var(--ds-surface);
  border: 1px solid var(--ds-border);
  border-radius: 0px !important;
  color: var(--ds-text);
  cursor: pointer;
  outline: none !important;
  box-shadow: none !important;
  transition: background 0.1s ease, border-color 0.1s ease;
  user-select: none;
  box-sizing: border-box;
}

.ds-btn::before,
.ds-btn::after {
  display: none !important;
  content: none !important;
}

.ds-btn:focus,
.ds-btn.gpfocus {
  background: rgba(26, 159, 255, 0.25) !important;
  border-color: #1a9fff !important;
  color: #fff !important;
  box-shadow: 0 0 10px rgba(26, 159, 255, 0.5) !important;
  outline: 2px solid #1a9fff !important;
  outline-offset: -2px !important;
  position: relative !important;
  z-index: 5 !important;
  transform: none !important;
}

.ds-btn--compact {
  height: 28px !important;
  padding: 0 10px !important;
  font-size: 12px !important;
  border-radius: 0px !important;
}

.ds-btn--icon {
  width: 32px !important;
  height: 32px !important;
  padding: 0 !important;
  border-radius: 0px !important;
}

.ds-btn--primary {
  background: var(--ds-surface-hi) !important;
  border-color: rgba(255, 255, 255, 0.25) !important;
  color: #fff !important;
  border-radius: 0px !important;
}

.ds-btn--primary:focus,
.ds-btn--primary.gpfocus {
  background: #1a9fff !important;
  border-color: #ffffff !important;
  color: #fff !important;
  box-shadow: 0 0 14px rgba(26, 159, 255, 0.75), inset 0 0 0 1px #ffffff !important;
  outline: 2px solid #ffffff !important;
  outline-offset: -2px !important;
  position: relative !important;
  z-index: 5 !important;
  transform: none !important;
}

.ds-btn--success {
  background: var(--ds-surface) !important;
  color: #34d399 !important;
  border-color: rgba(52, 211, 153, 0.35) !important;
  border-radius: 0px !important;
}

.ds-btn--success:focus,
.ds-btn--success.gpfocus,
.ds-btn--success:hover {
  background: #10b981 !important;
  border-color: #ffffff !important;
  color: #fff !important;
  box-shadow: 0 0 10px rgba(16, 185, 129, 0.45) !important;
  outline: 2px solid #ffffff !important;
  outline-offset: -2px !important;
  position: relative !important;
  z-index: 5 !important;
  transform: none !important;
}

.ds-btn--danger {
  background: var(--ds-surface) !important;
  color: var(--ds-danger) !important;
  border-color: rgba(255, 90, 90, 0.3) !important;
  border-radius: 0px !important;
}

.ds-btn--danger:focus,
.ds-btn--danger.gpfocus,
.ds-btn--danger:hover {
  background: var(--ds-danger) !important;
  border-color: #ffffff !important;
  color: #fff !important;
  box-shadow: 0 0 8px rgba(225, 29, 72, 0.45) !important;
  outline: 2px solid #ffffff !important;
  outline-offset: -2px !important;
  position: relative !important;
  z-index: 5 !important;
  transform: none !important;
}

/* ───── Page Body ───── */
.projacktor-view-container {
  position: relative !important;
  z-index: 1 !important;
  width: 100% !important;
  flex: 1 1 0 !important;
  min-height: 0 !important;
  display: flex !important;
  flex-direction: column !important;
  overflow: hidden !important;
}

.projacktor-content {
  position: relative !important;
  z-index: 1 !important;
  width: 100% !important;
  flex: 1 1 0 !important;
  min-height: 0 !important;
  overflow-y: auto !important;
  overflow-x: hidden !important;
  margin: 0 !important;
  box-sizing: border-box !important;
}

.projacktor-library-content {
  position: relative !important;
  z-index: 1 !important;
  width: 100% !important;
  flex: 1 1 0 !important;
  min-height: 0 !important;
  overflow-y: hidden !important;
  overflow-x: hidden !important;
  display: flex !important;
  flex-direction: column !important;
  justify-content: flex-start !important;
  padding: 16px 0 32px 0 !important;
  margin: 0 !important;
  box-sizing: border-box !important;
}

.projacktor-settings-card {
  background: rgba(255, 255, 255, 0.035) !important;
  border: 1px solid rgba(255, 255, 255, 0.08) !important;
  border-radius: 8px !important;
  padding: 14px 18px !important;
  box-sizing: border-box !important;
}

.projacktor-settings-card [class*="PanelSection"],
.projacktor-settings-card > div {
  margin: 0 !important;
  padding: 0 !important;
}

/* ───── Посекторная навигация (Sector Architecture) ───── */
.projacktor-sector-container {
  width: 100% !important;
  height: 100% !important;
  flex: 1 1 0 !important;
  display: flex !important;
  flex-direction: column !important;
  overflow: hidden !important;
  position: relative !important;
  box-sizing: border-box !important;
}

.projacktor-sector-nav {
  display: flex !important;
  align-items: center !important;
  justify-content: flex-start !important;
  gap: 8px !important;
  padding: 10px 56px 4px 56px !important;
  outline: none !important;
  user-select: none !important;
  flex-shrink: 0 !important;
}

.projacktor-sector-nav-pill {
  display: inline-flex !important;
  align-items: center !important;
  gap: 6px !important;
  padding: 3px 10px !important;
  font-size: 11.5px !important;
  font-weight: 600 !important;
  color: var(--ds-text-dim) !important;
  background: rgba(255, 255, 255, 0.04) !important;
  border: 1px solid var(--ds-border) !important;
  cursor: pointer !important;
  border-radius: 0px !important;
  outline: none !important;
  transition: all 0.15s ease !important;
}

.projacktor-sector-nav-pill.active {
  color: #ffffff !important;
  background: rgba(255, 255, 255, 0.14) !important;
  border-color: var(--ds-accent) !important;
}

.projacktor-sector-nav-number {
  font-size: 9.5px !important;
  font-weight: 700 !important;
  color: var(--ds-accent) !important;
  opacity: 0.9 !important;
}

.projacktor-sector-nav-name {
  white-space: nowrap !important;
}

.projacktor-sector-stage {
  flex: 1 1 0 !important;
  width: 100% !important;
  display: flex !important;
  flex-direction: column !important;
  justify-content: center !important;
  align-items: stretch !important;
  box-sizing: border-box !important;
  padding-bottom: 54px !important; /* Безопасный отступ от нижнего бара Steam Deck */
  overflow: hidden !important;
}

.projacktor-sector-shelf {
  width: 100% !important;
  display: flex !important;
  flex-direction: column !important;
  box-sizing: border-box !important;
  animation: projacktor-sector-fade 0.15s ease-out !important;
}

@keyframes projacktor-sector-fade {
  from {
    opacity: 0.4;
    transform: translateY(4px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

.projacktor-sector-shelf-header {
  display: flex !important;
  align-items: center !important;
  justify-content: space-between !important;
  padding: 0 56px 8px 56px !important;
}

.projacktor-sector-shelf-title {
  font-size: 17px !important;
  font-weight: 700 !important;
  color: #fff !important;
  letter-spacing: 0.3px !important;
}

.projacktor-sector-loading {
  font-size: 11.5px !important;
  color: var(--ds-text-dim) !important;
}

.projacktor-sector-empty {
  padding: 40px 56px !important;
  font-size: 13px !important;
  color: rgba(255, 255, 255, 0.4) !important;
}

/* ───── MagicBlack OLED Background Download Mode ───── */
.projacktor-magicblack-overlay {
  position: fixed !important;
  top: 0 !important;
  left: 0 !important;
  right: 0 !important;
  bottom: 0 !important;
  width: 100vw !important;
  height: 100vh !important;
  background: #000000 !important;
  color: #111111 !important;
  z-index: 2147483647 !important;
  display: flex !important;
  flex-direction: column !important;
  align-items: center !important;
  justify-content: center !important;
  cursor: none !important;
  user-select: none !important;
  overflow: hidden !important;
  outline: none !important;
  border: none !important;
  box-shadow: none !important;
}

.projacktor-magicblack-overlay:focus,
.projacktor-magicblack-overlay.gpfocus {
  outline: none !important;
  border: none !important;
  box-shadow: none !important;
}

body.projacktor-magicblack-active,
body.projacktor-magicblack-active * {
  outline: none !important;
  box-shadow: none !important;
}

body.projacktor-magicblack-active [class*="focus-ring"],
body.projacktor-magicblack-active [class*="_1wPplsegQqCoe06wXPhzKT"],
body.projacktor-magicblack-active [class*="_3FIjYetykQsFYR08l1v7Ls"] {
  display: none !important;
  opacity: 0 !important;
  visibility: hidden !important;
}

.projacktor-magicblack-banner {
  display: flex !important;
  flex-direction: column !important;
  align-items: center !important;
  justify-content: center !important;
  gap: 8px !important;
  color: rgba(255, 255, 255, 0.4) !important;
  user-select: none !important;
  pointer-events: none !important;
  animation: projacktor-magicblack-fadeout 3.5s forwards !important;
}

.projacktor-magicblack-title {
  font-size: 15px !important;
  font-weight: 700 !important;
  color: #38bdf8 !important;
  letter-spacing: 0.3px !important;
}

.projacktor-magicblack-sub {
  font-size: 11.5px !important;
  color: rgba(255, 255, 255, 0.3) !important;
  letter-spacing: 0.2px !important;
}

@keyframes projacktor-magicblack-fadeout {
  0% { opacity: 0.9; }
  75% { opacity: 0.9; }
  100% { opacity: 0; }
}

.projacktor-magicblack-btn {
  background: rgba(255, 255, 255, 0.05) !important;
  border: 1px solid rgba(255, 255, 255, 0.15) !important;
  color: #38bdf8 !important;
  transition: all 0.12s ease !important;
}

.projacktor-magicblack-btn:hover,
.projacktor-magicblack-btn:focus,
.projacktor-magicblack-btn.gpfocus {
  background: rgba(56, 189, 248, 0.15) !important;
  border-color: #38bdf8 !important;
  color: #ffffff !important;
  box-shadow: 0 0 10px rgba(56, 189, 248, 0.3) !important;
}

/* ───── Bumper L1/R1 Fallback Badge ───── */
.projacktor-bumper-badge {
  display: inline-flex !important;
  align-items: center !important;
  justify-content: center !important;
  background: rgba(255, 255, 255, 0.12) !important;
  border: 1px solid rgba(255, 255, 255, 0.25) !important;
  border-radius: 3px !important;
  padding: 1px 6px !important;
  font-size: 11px !important;
  font-weight: 700 !important;
  color: #ffffff !important;
  letter-spacing: 0.5px !important;
  line-height: 1 !important;
  user-select: none !important;
}

/* ───── Settings View Controls ───── */
.projacktor-content .DialogButton,
.projacktor-content button {
  color: #ffffff !important;
  background: rgba(255, 255, 255, 0.08) !important;
  border: 1px solid rgba(255, 255, 255, 0.15) !important;
  border-radius: 6px !important;
  transition: all 0.15s ease !important;
}

.projacktor-content .DialogButton:hover,
.projacktor-content button:hover {
  background: rgba(255, 255, 255, 0.15) !important;
  border-color: rgba(255, 255, 255, 0.3) !important;
}

.projacktor-content .DialogButton:focus,
.projacktor-content .DialogButton.gpfocus,
.projacktor-content button:focus,
.projacktor-content button.gpfocus,
.projacktor-content .ds-btn:focus,
.projacktor-content .ds-btn.gpfocus {
  background: rgba(26, 159, 255, 0.25) !important;
  color: #ffffff !important;
  border-color: #1a9fff !important;
  box-shadow: 0 0 12px rgba(26, 159, 255, 0.5) !important;
  outline: 2px solid #1a9fff !important;
  outline-offset: 1px !important;
}

.projacktor-content input,
.projacktor-content .DialogInput {
  background: rgba(255, 255, 255, 0.06) !important;
  color: #ffffff !important;
  border: 1px solid rgba(255, 255, 255, 0.15) !important;
  border-radius: 6px !important;
}

.projacktor-content input:focus,
.projacktor-content .DialogInput:focus,
.projacktor-content input.gpfocus,
.projacktor-content .DialogInput.gpfocus,
.projacktor-content .DialogTextInputBase:focus-within {
  border-color: #1a9fff !important;
  box-shadow: 0 0 10px rgba(26, 159, 255, 0.5) !important;
  outline: 2px solid #1a9fff !important;
  outline-offset: 1px !important;
}

/* ───── GamepadTextField Component Styles ───── */
.projacktor-gamepad-textfield,
.projacktor-gamepad-textfield:focus,
.projacktor-gamepad-textfield.gpfocus,
.projacktor-gamepad-textfield:focus-within {
  outline: none !important;
  border: none !important;
  box-shadow: none !important;
}

.projacktor-settings-card input:focus,
.projacktor-settings-card input.gpfocus,
.projacktor-settings-card .DialogInput.gpfocus,
.projacktor-settings-card .projacktor-gamepad-textfield.gpfocus input,
.projacktor-settings-card .projacktor-gamepad-textfield.gpfocus .DialogInput,
.projacktor-settings-card .projacktor-gamepad-textfield:focus-within input,
.projacktor-settings-card .projacktor-gamepad-textfield:focus-within .DialogInput {
  border-color: #1a9fff !important;
  box-shadow: 0 0 10px rgba(26, 159, 255, 0.5) !important;
  outline: 2px solid #1a9fff !important;
  outline-offset: 1px !important;
}

/* ───── Search View Input (Убираем обводку по углам, рамки и свечение у поиска) ───── */
.projacktor-search-bar-row,
.projacktor-search-bar-row:focus,
.projacktor-search-bar-row.gpfocus,
.projacktor-search-bar-row:focus-within {
  background: transparent !important;
  border: none !important;
  outline: none !important;
  box-shadow: none !important;
}

.projacktor-search-view input,
.projacktor-search-view input:focus,
.projacktor-search-view input.gpfocus,
.projacktor-search-view .DialogInput,
.projacktor-search-view .DialogInput:focus,
.projacktor-search-view .DialogInput.gpfocus,
.projacktor-search-view .DialogTextInputBase,
.projacktor-search-view .DialogTextInputBase:focus,
.projacktor-search-view .DialogTextInputBase:focus-within,
.projacktor-search-view .DialogTextInputBase.gpfocus,
.projacktor-search-bar-row input,
.projacktor-search-bar-row input:focus,
.projacktor-search-bar-row input.gpfocus,
.projacktor-search-bar-row .DialogInput,
.projacktor-search-bar-row .DialogInput:focus,
.projacktor-search-bar-row .DialogInput.gpfocus,
.projacktor-search-bar-row .DialogTextInputBase,
.projacktor-search-bar-row .DialogTextInputBase:focus,
.projacktor-search-bar-row .DialogTextInputBase:focus-within,
.projacktor-search-bar-row .DialogTextInputBase.gpfocus {
  border: none !important;
  outline: none !important;
  box-shadow: none !important;
  border-radius: 0px !important;
  background: rgba(255, 255, 255, 0.08) !important;
}

.projacktor-search-view input:focus,
.projacktor-search-view input.gpfocus,
.projacktor-search-view .DialogInput:focus,
.projacktor-search-view .DialogInput.gpfocus,
.projacktor-search-view .DialogTextInputBase:focus,
.projacktor-search-view .DialogTextInputBase:focus-within,
.projacktor-search-view .DialogTextInputBase.gpfocus,
.projacktor-search-bar-row input:focus,
.projacktor-search-bar-row input.gpfocus,
.projacktor-search-bar-row .DialogInput:focus,
.projacktor-search-bar-row .DialogInput.gpfocus,
.projacktor-search-bar-row .DialogTextInputBase:focus,
.projacktor-search-bar-row .DialogTextInputBase:focus-within,
.projacktor-search-bar-row .DialogTextInputBase.gpfocus {
  border: none !important;
  outline: none !important;
  box-shadow: none !important;
  border-radius: 0px !important;
  background: rgba(255, 255, 255, 0.12) !important;
}

/* ───── Section Header Rows (Избранное / Просмотрено / Загрузки) ───── */
.projacktor-section-header-row {
  display: flex !important;
  align-items: center !important;
  justify-content: space-between !important;
  padding: 8px 52px 4px 52px !important;
  width: 100% !important;
  box-sizing: border-box !important;
  flex-shrink: 0 !important;
  user-select: none !important;
}

.projacktor-section-title {
  font-size: 17px !important;
  font-weight: 700 !important;
  letter-spacing: 0.2px !important;
  color: #ffffff !important;
}

.projacktor-watchlist-btn {
  transition: all 0.15s ease !important;
}

.projacktor-watchlist-btn:hover,
.projacktor-watchlist-btn:focus,
.projacktor-watchlist-btn.gpfocus {
  background: rgba(255, 255, 255, 0.2) !important;
  border-color: #ffffff !important;
  color: #ffffff !important;
}

.projacktor-watchlist-btn.active:hover,
.projacktor-watchlist-btn.active:focus,
.projacktor-watchlist-btn.active.gpfocus {
  background: rgba(34, 197, 94, 0.35) !important;
  border-color: #4ade80 !important;
  color: #ffffff !important;
}

.projacktor-clear-hist-btn {
  background: #dc2626 !important;
  color: #ffffff !important;
  border: 1px solid rgba(255, 255, 255, 0.25) !important;
  font-size: 11px !important;
  font-weight: 600 !important;
  padding: 4px 10px !important;
  border-radius: 4px !important;
  cursor: pointer !important;
  display: inline-flex !important;
  align-items: center !important;
  justify-content: center !important;
  box-sizing: border-box !important;
  transition: background 0.15s ease, box-shadow 0.15s ease !important;
  outline: none !important;
}

.projacktor-clear-hist-btn:hover,
.projacktor-clear-hist-btn:focus,
.projacktor-clear-hist-btn.gpfocus {
  background: #ef4444 !important;
  border-color: #ffffff !important;
  outline: 2px solid #ffffff !important;
  outline-offset: -2px !important;
  color: #ffffff !important;
  box-shadow: 0 0 10px rgba(239, 68, 68, 0.65) !important;
}

/* ───── Search History (Недавние поисковые запросы) ───── */
.projacktor-search-history-section {
  display: flex !important;
  flex-direction: column !important;
  padding: 0 52px !important;
  margin-bottom: 22px !important;
  box-sizing: border-box !important;
  width: 100% !important;
}

.projacktor-search-history-header {
  display: flex !important;
  align-items: center !important;
  justify-content: flex-start !important;
  margin-bottom: 12px !important;
  user-select: none !important;
}

.projacktor-search-history-title {
  display: flex !important;
  align-items: center !important;
  gap: 8px !important;
  font-size: 13px !important;
  font-weight: 600 !important;
  color: rgba(255, 255, 255, 0.6) !important;
  letter-spacing: 0.2px !important;
}

.projacktor-search-history-chips {
  display: flex !important;
  flex-wrap: wrap !important;
  gap: 8px !important;
  align-items: center !important;
}

.projacktor-search-chip {
  padding: 6px 14px !important;
  font-size: 12px !important;
  font-weight: 500 !important;
  color: rgba(255, 255, 255, 0.75) !important;
  background: rgba(255, 255, 255, 0.05) !important;
  border: 1px solid rgba(255, 255, 255, 0.1) !important;
  border-radius: 0px !important;
  cursor: pointer !important;
  white-space: nowrap !important;
  user-select: none !important;
  transition: background 0.15s ease, color 0.15s ease, border-color 0.15s ease !important;
  outline: none !important;
}

.projacktor-search-chip:hover {
  background: rgba(255, 255, 255, 0.12) !important;
  border-color: rgba(255, 255, 255, 0.25) !important;
  color: #ffffff !important;
}

.projacktor-search-chip:focus,
.projacktor-search-chip.gpfocus {
  background: rgba(255, 255, 255, 0.18) !important;
  border-color: #ffffff !important;
  color: #ffffff !important;
  box-shadow: inset 0 0 0 1.5px #ffffff !important;
}

/* ───── Projacktor Settings Switch / Toggle ───── */
.projacktor-toggle-row {
  display: flex !important;
  align-items: center !important;
  justify-content: space-between !important;
  width: 100% !important;
  padding: 10px 12px !important;
  margin: 0 -12px !important;
  border-radius: 6px !important;
  user-select: none !important;
  outline: none !important;
  transition: background 0.15s ease, box-shadow 0.15s ease !important;
  box-sizing: border-box !important;
}

.projacktor-toggle-row:hover {
  background: rgba(255, 255, 255, 0.05) !important;
}

.projacktor-toggle-row:focus,
.projacktor-toggle-row.gpfocus {
  background: rgba(26, 159, 255, 0.15) !important;
  outline: 2px solid #1a9fff !important;
  outline-offset: -1px !important;
  box-shadow: 0 0 10px rgba(26, 159, 255, 0.25) !important;
}

.projacktor-toggle-label-wrap {
  display: flex !important;
  flex-direction: column !important;
  gap: 2px !important;
  flex: 1 !important;
  padding-right: 16px !important;
}

.projacktor-toggle-title {
  font-size: 13px !important;
  font-weight: 700 !important;
  color: #ffffff !important;
}

.projacktor-toggle-desc {
  font-size: 11px !important;
  color: rgba(255, 255, 255, 0.5) !important;
  line-height: 1.4 !important;
}

.projacktor-toggle-btn {
  position: relative !important;
  width: 46px !important;
  height: 26px !important;
  border-radius: 13px !important;
  background: rgba(255, 255, 255, 0.16) !important;
  cursor: pointer !important;
  outline: none !important;
  border: 1px solid rgba(255, 255, 255, 0.2) !important;
  transition: background 0.2s ease, border-color 0.2s ease, box-shadow 0.2s ease !important;
  flex-shrink: 0 !important;
  padding: 0 !important;
  box-sizing: border-box !important;
}

.projacktor-toggle-btn.active {
  background: #1a9fff !important;
  border-color: #38bdf8 !important;
}

.projacktor-toggle-row:focus .projacktor-toggle-btn,
.projacktor-toggle-row.gpfocus .projacktor-toggle-btn,
.projacktor-toggle-btn.gpfocus,
.projacktor-toggle-btn:focus {
  box-shadow: 0 0 0 2px #ffffff !important;
}

.projacktor-toggle-knob {
  position: absolute !important;
  top: 2px !important;
  left: 2px !important;
  width: 20px !important;
  height: 20px !important;
  border-radius: 50% !important;
  background: #ffffff !important;
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.4) !important;
  transition: transform 0.2s cubic-bezier(0.2, 0.85, 0.32, 1.2) !important;
}

.projacktor-toggle-btn.active .projacktor-toggle-knob {
  transform: translateX(20px) !important;
}

/* ───── Idle Power-Saving Mode (.pj-idle) ───── */
/* Pauses heavy CSS animations, backdrop scales, and skeleton shimmers when user is idle for 60s */
.projacktor-app-root.pj-idle *,
.pj-idle * {
  animation-play-state: paused !important;
}

.projacktor-app-root.pj-idle .projacktor-hero-backdrop-root img {
  transition: none !important;
  transform: none !important;
}

.projacktor-app-root.pj-idle .projacktor-card--skeleton {
  animation: none !important;
  opacity: 0.3 !important;
}

/* ───── Input Mode Styles (gamepad vs pointer) ───── */
/* В режиме pointer (мышь/трекпад) скрываем системный футер подсказок SteamOS и плашки бамперов */
.projacktor-app-root.pj-mode-pointer .projacktor-bumper-pill {
  display: none !important;
}

body:has(.projacktor-app-root.pj-mode-pointer) #Footer,
#MainNavMenu-Rest:has(.projacktor-app-root.pj-mode-pointer) #Footer,
#GamepadUI_Full_Root:has(.projacktor-app-root.pj-mode-pointer) #Footer {
  opacity: 0 !important;
  pointer-events: none !important;
  transition: opacity 0.2s ease !important;
}

/* ───── Search Filters ───── */
.projacktor-search-view {
  padding-bottom: 72px !important;
  scroll-padding-bottom: 72px !important;
}

.projacktor-search-filters {
  padding: 0 52px !important;
  margin-bottom: 10px !important;
}

.projacktor-filter-row {
  position: relative !important;
  display: flex !important;
  flex-wrap: nowrap !important;
  gap: 8px !important;
  margin-bottom: 4px !important;
  padding: 1px 0 !important;
  align-items: center !important;
  overflow-x: auto !important;
  scrollbar-width: none !important;
  -ms-overflow-style: none !important;
}
.projacktor-filter-row::-webkit-scrollbar {
  display: none !important;
}

.projacktor-filter-label {
  font-size: 11px !important;
  color: var(--ds-text-dim) !important;
  min-width: 70px !important;
  flex-shrink: 0 !important;
  user-select: none !important;
}

.projacktor-filter-chip {
  padding: 4px 12px !important;
  font-size: 11.5px !important;
  font-weight: 500 !important;
  color: rgba(255, 255, 255, 0.75) !important;
  background: rgba(255, 255, 255, 0.05) !important;
  border: 1px solid rgba(255, 255, 255, 0.1) !important;
  border-radius: 4px !important;
  cursor: pointer !important;
  white-space: nowrap !important;
  flex-shrink: 0 !important;
  user-select: none !important;
  transition: background 0.15s ease, color 0.15s ease, border-color 0.15s ease !important;
  outline: none !important;
}
.projacktor-filter-chip:hover {
  background: rgba(255, 255, 255, 0.12) !important;
  border-color: rgba(255, 255, 255, 0.25) !important;
  color: #ffffff !important;
}
.projacktor-filter-chip.active {
  background: var(--ds-accent) !important;
  color: #fff !important;
  border-color: var(--ds-accent) !important;
}
.projacktor-filter-chip:focus,
.projacktor-filter-chip.gpfocus {
  background: rgba(255, 255, 255, 0.18) !important;
  color: #ffffff !important;
  outline: 2px solid var(--ds-border-focus) !important;
  outline-offset: -2px !important;
}
.projacktor-filter-chip.active:focus,
.projacktor-filter-chip.active.gpfocus {
  background: var(--ds-accent) !important;
  color: #fff !important;
  outline: 2px solid #fff !important;
  outline-offset: -2px !important;
}

.projacktor-filter-toggle-btn.active {
  background: var(--ds-accent) !important;
  border-color: var(--ds-accent) !important;
  color: #ffffff !important;
}
`;




