import { FC, useState, useEffect, useCallback, useRef, memo } from "react";
import {
  PanelSection,
  PanelSectionRow,
  Focusable,
} from "@decky/ui";
import { FaTrash, FaCheck, FaTimes, FaSpinner, FaHdd, FaSdCard } from "react-icons/fa";
import { GamepadTextField } from "../components";
import {
  rpcGetSettings,
  rpcSaveSettings,
  rpcGetTorrServerStatus,
  rpcGetStorageDrives,
  rpcCheckJacred,
  rpcClearCache,
  clearLocalCache,
  formatBytes,
  StorageDrive,
} from "../api";
import { getActiveDocument, getActiveWindow } from "../runtime/activeDoc";
import { useI18n } from "../i18n";
import { getUserSettings, setUserSetting, subscribeUserSettings } from "../runtime/userSettings";
import { triggerHaptic } from "../runtime/haptics";
import { playNavSound } from "../runtime/navSound";
import { RawButton, subscribeControllerInput } from "../runtime/controllerInput";
import { isModalOpen, isPlayerActive } from "../runtime/homeInputBus";

// Сохраняем статус подключения при переключении вкладок.

let cachedTorrServerPort: number = 8095;

function isSteamVirtualKeyboardOpen(root: HTMLElement | null): boolean {
  try {
    const win = getActiveWindow() as any;
    const g = globalThis as any;
    for (const ctx of [g, win]) {
      const vkm =
        ctx?.SteamUIStore?.ActiveWindowInstance?.m_VirtualKeyboardManager ||
        ctx?.g_SteamUIStore?.ActiveWindowInstance?.m_VirtualKeyboardManager ||
        ctx?.SteamUIStore?.VirtualKeyboardManager ||
        ctx?.VirtualKeyboardManager;
      if (vkm) {
        const showing = vkm.IsShowingVirtualKeyboard;
        if (showing === true || showing?.m_currentValue === true || showing?.Value === true) {
          return true;
        }
        const mShowing = vkm.m_bIsVirtualKeyboardShowing;
        if (mShowing === true || mShowing?.m_currentValue === true || mShowing?.Value === true) {
          return true;
        }
      }
    }
    const docs: Document[] = [];
    const activeDoc = getActiveDocument(root);
    if (activeDoc) docs.push(activeDoc);
    if (typeof document !== "undefined" && !docs.includes(document)) docs.push(document);
    for (const doc of docs) {
      if (doc.querySelector(".VirtualKeyboardVisible")) {
        return true;
      }
    }
  } catch {}
  return false;
}

interface SettingsViewProps {
  parserUrl: string;
  parserConnected: boolean;
  onParserSaved: (url: string) => void;
  onNavigateUp?: () => void;
}

export const SettingsView: FC<SettingsViewProps> = memo(({ parserUrl, parserConnected, onParserSaved, onNavigateUp }) => {
  const rootRef = useRef<HTMLDivElement>(null);
  const clearCacheBtnRef = useRef<HTMLDivElement>(null);
  const { t } = useI18n();
  const [jacredUrl, setJacredUrl] = useState(parserUrl);
  const [parserError, setParserError] = useState<"parserSaveError" | "parserConnectionError" | null>(null);
  const parserSavingRef = useRef(false);
  const [jacredOk, setJacredOk] = useState(parserConnected);
  const [torrServerOk, setTorrServerOk] = useState<boolean | "error" | null>(null);
  const [torrServerPort, setTorrServerPort] = useState<number>(() => cachedTorrServerPort);
  const [downloadPath, setDownloadPath] = useState<string>("");
  const [settingsSaving, setSettingsSaving] = useState(false);
  const [pathSaving, setPathSaving] = useState(false);
  const [pathSaveError, setPathSaveError] = useState(false);
  const [pathSavedSuccess, setPathSavedSuccess] = useState(false);
  const [clearingCache, setClearingCache] = useState(false);
  const [cacheClearedSuccess, setCacheClearedSuccess] = useState(false);
  const [drives, setDrives] = useState<StorageDrive[]>([]);
  const [userPrefs, setUserPrefs] = useState(() => getUserSettings());

  useEffect(() => {
    return subscribeUserSettings((updated) => setUserPrefs(updated));
  }, []);

  const handleTogglePref = useCallback((key: "soundEffectsEnabled" | "hapticFeedbackEnabled" | "kidsMode") => {
    const nextVal = !userPrefs[key];
    if (key === "hapticFeedbackEnabled" && nextVal) {
      triggerHaptic("medium", "both", true);
    } else if (key === "soundEffectsEnabled" && nextVal) {
      playNavSound();
    }
    setUserSetting(key, nextVal);
  }, [userPrefs]);

  useEffect(() => {
    let isMounted = true;

    rpcGetSettings()
      .then((sett) => {
        if (!isMounted) return;
        if (sett && sett.download_path) {
          setDownloadPath(sett.download_path);
        }
      })
      .catch(() => {});

    rpcGetStorageDrives().then((items) => {
      if (isMounted) setDrives(items);
    }).catch(() => {});

    rpcGetTorrServerStatus().then((status) => {
      if (!isMounted) return;
      setTorrServerOk(status.running);
      cachedTorrServerPort = status.port;
      setTorrServerPort(status.port);
    }).catch(() => {
      if (isMounted) setTorrServerOk("error");
    });

    return () => {
      isMounted = false;
    };
  }, []);

  // Авто-фокус на первом интерактивном элементе при переходе в настройки
  useEffect(() => {
    let cancelled = false;
    const focusSett = () => {
      if (cancelled) return true;
      const root = rootRef.current;
      const doc = getActiveDocument(root);

      const firstInteractive = root
        ? root.querySelector<HTMLElement>(
            "input, .DialogInput, button, .DialogButton, [tabindex='0']"
          )
        : null;
      if (firstInteractive) {
        try {
          doc?.querySelectorAll(".gpfocus").forEach((el) => el.classList.remove("gpfocus"));
          firstInteractive.focus();
          firstInteractive.classList.add("gpfocus");
        } catch {}
        return true;
      }
      return false;
    };

    if (!focusSett()) {
      const t1 = setTimeout(focusSett, 40);
      const t2 = setTimeout(focusSett, 120);
      const t3 = setTimeout(focusSett, 260);
      return () => {
        cancelled = true;
        clearTimeout(t1);
        clearTimeout(t2);
        clearTimeout(t3);
      };
    }
    return () => {
      cancelled = true;
    };
  }, []);

  const handleSaveSettings = useCallback(async () => {
    if (parserSavingRef.current || !jacredUrl.trim()) return;
    parserSavingRef.current = true;
    setSettingsSaving(true);
    setParserError(null);
    try {
      // Strip API paths to match the backend's parser URL format.
      let cleanUrl = jacredUrl.trim().replace(/\/api(?:\/.*)?$/i, "").replace(/\/+$/, "");
      if (!/^[a-z][a-z\d+.-]*:\/\//i.test(cleanUrl)) {
        const isLocal =
          /^(localhost|127\.|192\.168\.|10\.|172\.(1[6-9]|2[0-9]|3[0-1])\.)/i.test(cleanUrl) ||
          /:(9117|8090|8095|8080|80)\b/.test(cleanUrl);
        cleanUrl = isLocal ? `http://${cleanUrl}` : `https://${cleanUrl}`;
      }

      const parsed = new URL(cleanUrl);
      if (!parsed.hostname || !["http:", "https:"].includes(parsed.protocol)) {
        throw new Error("Invalid parser URL");
      }
      cleanUrl = cleanUrl.replace(/^https?:/i, parsed.protocol);
      setJacredUrl(cleanUrl);
      const ok = await rpcCheckJacred(cleanUrl).catch(() => false);
      setJacredOk(ok);
      if (!ok) {
        setParserError("parserConnectionError");
        return;
      }
      if (!await rpcSaveSettings(JSON.stringify({ jacred_url: cleanUrl }))) {
        throw new Error("Failed to save parser URL");
      }
      onParserSaved(cleanUrl);
    } catch (err) {
      console.error("Не удалось проверить или сохранить адрес парсера:", err);
      setParserError("parserSaveError");
      setJacredOk(false);
    } finally {
      parserSavingRef.current = false;
      setSettingsSaving(false);
    }
  }, [jacredUrl, onParserSaved]);

  const handleSaveDownloadPath = useCallback(async (customPath?: string) => {
    const pathToSave = (customPath ?? downloadPath).trim();
    if (!pathToSave) return;
    setPathSaving(true);
    setPathSaveError(false);
    setPathSavedSuccess(false);
    try {
      if (!await rpcSaveSettings(JSON.stringify({ download_path: pathToSave }))) throw new Error("Save failed");
      setDownloadPath(pathToSave);
      setPathSavedSuccess(true);
      setTimeout(() => setPathSavedSuccess(false), 2500);
    } catch (err) {
      setPathSaveError(true);
      console.error("Не удалось сохранить путь:", err);
    } finally {
      setPathSaving(false);
    }
  }, [downloadPath]);

  const handleSelectDrivePreset = useCallback((drive: StorageDrive) => {
    const targetPath = drive.path
      ? (drive.path.endsWith("/Projacktor") ? drive.path : `${drive.path}/Videos/Projacktor`)
      : "";
    if (targetPath) {
      handleSaveDownloadPath(targetPath);
    }
  }, [handleSaveDownloadPath]);


  const handleClearCache = useCallback(async () => {
    if (clearingCache) return;
    setClearingCache(true);
    setCacheClearedSuccess(false);
    try {
      clearLocalCache();
      await rpcClearCache();
      setCacheClearedSuccess(true);
      setTimeout(() => setCacheClearedSuccess(false), 2500);
    } catch (err) {
      console.error("Не удалось полностью очистить кэш:", err);
    } finally {
      setClearingCache(false);
    }
  }, [clearingCache]);

  const lastNavAtRef = useRef<number>(0);

  // Обработка навигации по настройкам (D-pad / стики / клавиатура)
  useEffect(() => {
    const navigateSettings = (direction: "up" | "down") => {
      const root = rootRef.current;
      if (!root) return;
      const doc = getActiveDocument(root);
      const active = doc?.activeElement as HTMLElement | null;
      if (!active || !root.contains(active)) return;

      const now = Date.now();
      if (now - lastNavAtRef.current < 160) return;

      const focusables = Array.from(root.querySelectorAll<HTMLElement>("input, [tabindex='0']"))
        .filter((el) => {
          const s = window.getComputedStyle(el);
          return s.display !== "none" && s.visibility !== "hidden";
        });

      const currentIndex = focusables.indexOf(active);

      if (direction === "up") {
        if (currentIndex <= 0) {
          lastNavAtRef.current = now;
          onNavigateUp?.();
          return;
        }

        const prevTarget = focusables[currentIndex - 1];
        if (prevTarget) {
          lastNavAtRef.current = now;
          doc?.querySelectorAll(".gpfocus").forEach((el) => el.classList.remove("gpfocus"));
          prevTarget.focus();
          prevTarget.classList.add("gpfocus");
          try { prevTarget.scrollIntoView({ block: "center", behavior: "smooth" }); } catch {}
        }
      } else if (direction === "down") {
        if (currentIndex >= 0 && currentIndex < focusables.length - 1) {
          const nextTarget = focusables[currentIndex + 1];
          if (nextTarget) {
            lastNavAtRef.current = now;
            doc?.querySelectorAll(".gpfocus").forEach((el) => el.classList.remove("gpfocus"));
            nextTarget.focus();
            nextTarget.classList.add("gpfocus");
            try { nextTarget.scrollIntoView({ block: "center", behavior: "smooth" }); } catch {}
          }
        }
      }
    };

    // 1. Клавиатурные события (стрелки вверх/вниз)
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
      const root = rootRef.current;
      if (!root) return;
      if (isModalOpen() || isPlayerActive() || isSteamVirtualKeyboardOpen(root)) return;
      if (e.target && typeof Node !== "undefined" && e.target instanceof Node && !root.contains(e.target)) return;
      const doc = getActiveDocument(root);
      const active = doc?.activeElement;
      if (!active || !root.contains(active)) return;

      e.preventDefault();
      e.stopPropagation();
      navigateSettings(e.key === "ArrowUp" ? "up" : "down");
    };

    // 2. Нативные события геймпада SteamOS (vgp_ondirection)
    // Перехватываем вертикальные направления (9=UP, 10=DOWN), чтобы Steam GamepadUI не сдвигал фокус повторно параллельно с нашим обработчиком
    const handleVgpDirection = (e: any) => {
      const btn = e?.detail?.button;
      if (btn === 9 || btn === 10) {
        const root = rootRef.current;
        if (!root) return;
        if (isModalOpen() || isPlayerActive() || isSteamVirtualKeyboardOpen(root)) return;
        if (e.target && typeof Node !== "undefined" && e.target instanceof Node && !root.contains(e.target)) return;
        const doc = getActiveDocument(root);
        const active = doc?.activeElement;
        if (!active || !root.contains(active)) return;

        try {
          e.preventDefault?.();
          e.stopPropagation?.();
          e.stopImmediatePropagation?.();
        } catch {}
      }
    };

    // 3. Прямые события геймпада (D-pad и левый стик через SteamClient.Input)
    const unController = subscribeControllerInput((e) => {
      if (!e.pressed) return;
      if (isModalOpen() || isPlayerActive() || isSteamVirtualKeyboardOpen(rootRef.current)) return;

      const root = rootRef.current;
      if (!root) return;
      const doc = getActiveDocument(root);
      const active = doc?.activeElement;
      if (!active || !root.contains(active)) return;

      // В текстовых полях не перехватываем другие кнопки, кроме D-pad / левого стика вверх-вниз
      const isDown =
        e.button === RawButton.DPAD_DOWN ||
        e.button === RawButton.LEFTSTICK_DOWN ||
        e.button === 6 ||
        e.button === 21;

      const isUp =
        e.button === RawButton.DPAD_UP ||
        e.button === RawButton.LEFTSTICK_UP ||
        e.button === 4 ||
        e.button === 20;

      if (isDown) {
        navigateSettings("down");
      } else if (isUp) {
        navigateSettings("up");
      }
    });

    const targets: EventTarget[] = [];
    if (typeof window !== "undefined") targets.push(window);
    if (typeof document !== "undefined") targets.push(document);
    try {
      const activeWin = getActiveWindow();
      if (activeWin && !targets.includes(activeWin)) targets.push(activeWin);
      if (activeWin?.document && !targets.includes(activeWin.document)) targets.push(activeWin.document);
    } catch {}

    targets.forEach((t) => {
      try {
        t.addEventListener("keydown", handleKeyDown as any, true);
        t.addEventListener("vgp_ondirection", handleVgpDirection as any, true);
      } catch {}
    });

    return () => {
      unController();
      targets.forEach((t) => {
        try {
          t.removeEventListener("keydown", handleKeyDown as any, true);
          t.removeEventListener("vgp_ondirection", handleVgpDirection as any, true);
        } catch {}
      });
    };
  }, [onNavigateUp]);

  return (
    <Focusable
      ref={rootRef}
      flow-children="column"
      noFocusRing
      className="projacktor-content projacktor-settings"
      onGamepadDirection={(evt: any) => {
        if (isSteamVirtualKeyboardOpen(rootRef.current)) return undefined;
        const btn = evt?.detail?.button;
        if (btn === 9) {
          // DPAD_UP: на самом верхнем элементе переходим в TabBar, иначе навигируем вверх
          const root = rootRef.current;
          if (!root) return undefined;
          const doc = getActiveDocument(root);
          const active = doc?.activeElement as HTMLElement | null;
          const focusables = Array.from(root.querySelectorAll<HTMLElement>("input, [tabindex='0']"))
            .filter((el) => {
              const s = window.getComputedStyle(el);
              return s.display !== "none" && s.visibility !== "hidden";
            });
          const currentIndex = active ? focusables.indexOf(active) : -1;
          if (currentIndex <= 0) {
            if (onNavigateUp) {
              try {
                evt?.preventDefault?.();
                evt?.stopPropagation?.();
              } catch {}
              onNavigateUp();
              return false;
            }
          }
          try {
            evt?.preventDefault?.();
            evt?.stopPropagation?.();
          } catch {}
          return false;
        } else if (btn === 10) {
          // DPAD_DOWN: перехватываем нативное перемещение, чтобы оно не срабатывало дважды вместе с subscribeControllerInput / handleKeyDown
          try {
            evt?.preventDefault?.();
            evt?.stopPropagation?.();
          } catch {}
          return false;
        }
        return undefined;
      }}
      onKeyDown={(e) => {
        if (isSteamVirtualKeyboardOpen(rootRef.current)) return;
        if (e.key === "ArrowUp") {
          const root = rootRef.current;
          if (!root) return;
          const doc = getActiveDocument(root);
          const active = doc?.activeElement as HTMLElement | null;
          const focusables = Array.from(root.querySelectorAll<HTMLElement>("input, [tabindex='0']"))
            .filter((el) => {
              const s = window.getComputedStyle(el);
              return s.display !== "none" && s.visibility !== "hidden";
            });
          const currentIndex = active ? focusables.indexOf(active) : -1;
          if (currentIndex <= 0 && onNavigateUp) {
            e.preventDefault();
            e.stopPropagation();
            onNavigateUp();
          }
        }
      }}
      onFocusCapture={(e) => {
        try {
          const target = e.target as HTMLElement;
          if (target && typeof target.scrollIntoView === "function") {
            target.scrollIntoView({ block: "center", inline: "nearest", behavior: "smooth" });
          }
        } catch {}
      }}
      style={{
        width: "100%",
        padding: "12px 36px 240px 36px",
        boxSizing: "border-box",
        overflowY: "auto",
        scrollBehavior: "smooth",
      }}
    >
      <div style={{ maxWidth: 720, width: "100%", margin: "0 auto", display: "flex", flexDirection: "column", gap: 12 }}>
        
        {/* Карточка 1: Сеть и TorrServer */}
        <div className="projacktor-settings-card">
          <PanelSection>
            <PanelSectionRow>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", width: "100%", marginBottom: 4 }}>
                <span style={{ fontSize: 13, fontWeight: 700, color: "#fff" }}>{t("jackettParserUrl")}</span>
                <div>
                  {settingsSaving ? (
                    <span style={{ color: "rgba(255, 255, 255, 0.5)", fontSize: 11, display: "inline-flex", alignItems: "center", gap: 5 }}>
                      <FaSpinner style={{ fontSize: 10, animation: "projacktor-spin 1s linear infinite" }} /> {t("checking")}
                    </span>
                  ) : jacredOk ? (
                    <span style={{ color: "#1a9fff", fontSize: 11, fontWeight: 600, display: "inline-flex", alignItems: "center", gap: 4 }}>
                      <FaCheck style={{ fontSize: 10 }} /> {t("connected")}
                    </span>
                  ) : (
                    <span style={{ color: "#ef4444", fontSize: 11, fontWeight: 600, display: "inline-flex", alignItems: "center", gap: 4 }}>
                      <FaTimes style={{ fontSize: 10 }} /> {t("notConnected")}
                    </span>
                  )}
                </div>
              </div>
            </PanelSectionRow>

            <PanelSectionRow>
              <Focusable noFocusRing flow-children="row" style={{ display: "flex", gap: 8, alignItems: "center", width: "100%", marginBottom: 8 }}>
                <GamepadTextField
                  value={jacredUrl}
                  disabled={settingsSaving}
                  onChange={setJacredUrl}
                  onSubmit={handleSaveSettings}
                  onBlur={() => {
                    if (jacredUrl.trim() !== parserUrl) void handleSaveSettings();
                  }}
                  onKeyDown={(e) => {
                    if (isSteamVirtualKeyboardOpen(rootRef.current)) return;
                    if (e.key === "ArrowUp") {
                      e.preventDefault();
                      e.stopPropagation();
                      onNavigateUp?.();
                    }
                  }}
                  placeholder={t("enterParserUrl")}
                />
                <Focusable
                  noFocusRing
                  tabIndex={0}
                  onActivate={handleSaveSettings}
                  onClick={handleSaveSettings}
                  className="ds-btn ds-btn--compact ds-btn--primary"
                  style={{
                    padding: "6px 14px",
                    fontSize: 11,
                    fontWeight: 600,
                    whiteSpace: "nowrap",
                    height: 36,
                    cursor: "pointer",
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 6,
                    flexShrink: 0
                  }}
                >
                  {settingsSaving ? <FaSpinner style={{ fontSize: 10, animation: "projacktor-spin 1s linear infinite" }} /> : null}
                  {settingsSaving ? t("checking") : t("check")}
                </Focusable>
              </Focusable>
            </PanelSectionRow>

            {(!parserConnected || parserError) && (
              <PanelSectionRow>
                <p role="status">{t(parserError ?? "parserSetupRequired")}</p>
              </PanelSectionRow>
            )}

            <PanelSectionRow>
              <div style={{ borderTop: "1px solid rgba(255,255,255,0.06)", paddingTop: 8, marginTop: 2, width: "100%", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <div>
                  <div style={{ fontSize: 12, fontWeight: 600, color: "#fff" }}>{t("torrserverStatus")}</div>
                  <div style={{ fontSize: 10.5, color: "rgba(255,255,255,0.5)", marginTop: 2 }}>
                    {t("port")}: {torrServerPort}
                  </div>
                </div>
                <div>
                  {torrServerOk === null ? (
                    <span style={{ color: "rgba(255, 255, 255, 0.5)", fontSize: 11, display: "inline-flex", alignItems: "center", gap: 5 }}>
                      <FaSpinner style={{ fontSize: 10, animation: "projacktor-spin 1s linear infinite" }} /> {t("checking")}
                    </span>
                  ) : torrServerOk === "error" ? <span>{t("statusUnavailable")}</span> : torrServerOk ? (
                    <span style={{ color: "#1a9fff", fontSize: 11, fontWeight: 600, display: "inline-flex", alignItems: "center", gap: 4 }}>
                      <FaCheck style={{ fontSize: 10 }} /> {t("running")}
                    </span>
                  ) : (
                    <span style={{ color: "#ef4444", fontSize: 11, fontWeight: 600, display: "inline-flex", alignItems: "center", gap: 4 }}>
                      <FaTimes style={{ fontSize: 10 }} /> {t("stopped")}
                    </span>
                  )}
                </div>
              </div>
            </PanelSectionRow>
          </PanelSection>
        </div>

        {/* Карточка 2: Режимы и поведение (Вибрация/звуки и Детский режим) */}
        <div className="projacktor-settings-card">
          <PanelSection>
            {/* Тумблер 1: Звуки интерфейса */}
            <PanelSectionRow>
              <Focusable
                noFocusRing
                tabIndex={0}
                onActivate={() => handleTogglePref("soundEffectsEnabled")}
                onClick={() => handleTogglePref("soundEffectsEnabled")}
                className="projacktor-toggle-row"
              >
                <div className="projacktor-toggle-label-wrap">
                  <div className="projacktor-toggle-title">{t("soundEffects")}</div>
                  <div className="projacktor-toggle-desc">{t("soundEffectsDesc")}</div>
                </div>
                <div className={`projacktor-toggle-btn ${userPrefs.soundEffectsEnabled ? "active" : ""}`}>
                  <div className="projacktor-toggle-knob" />
                </div>
              </Focusable>
            </PanelSectionRow>

            {/* Тумблер 2: Тактильная отдача (вибро) */}
            <PanelSectionRow>
              <Focusable
                noFocusRing
                tabIndex={0}
                onActivate={() => handleTogglePref("hapticFeedbackEnabled")}
                onClick={() => handleTogglePref("hapticFeedbackEnabled")}
                className="projacktor-toggle-row"
              >
                <div className="projacktor-toggle-label-wrap">
                  <div className="projacktor-toggle-title">{t("hapticFeedback")}</div>
                  <div className="projacktor-toggle-desc">{t("hapticFeedbackDesc")}</div>
                </div>
                <div className={`projacktor-toggle-btn ${userPrefs.hapticFeedbackEnabled ? "active" : ""}`}>
                  <div className="projacktor-toggle-knob" />
                </div>
              </Focusable>
            </PanelSectionRow>

            {/* Тумблер 2: Детский режим (до 16+) */}
            <PanelSectionRow>
              <Focusable
                noFocusRing
                tabIndex={0}
                onActivate={() => handleTogglePref("kidsMode")}
                onClick={() => handleTogglePref("kidsMode")}
                className="projacktor-toggle-row"
              >
                <div className="projacktor-toggle-label-wrap">
                  <div className="projacktor-toggle-title">{t("kidsMode")}</div>
                  <div className="projacktor-toggle-desc">{t("kidsModeDesc")}</div>
                </div>
                <div className={`projacktor-toggle-btn ${userPrefs.kidsMode ? "active" : ""}`}>
                  <div className="projacktor-toggle-knob" />
                </div>
              </Focusable>
            </PanelSectionRow>
          </PanelSection>
        </div>

        {/* Карточка 3: Путь сохранения и Накопители */}
        <div className="projacktor-settings-card">
          <PanelSection>
            <PanelSectionRow>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", width: "100%", marginBottom: 4 }}>
                <span style={{ fontSize: 13, fontWeight: 700, color: "#fff" }}>{t("downloadDirectory")}</span>
                {pathSaveError && <span role="alert">{t("pathSaveError")}</span>}
                {pathSavedSuccess && (
                  <span style={{ color: "#1a9fff", fontSize: 11, fontWeight: 600, display: "inline-flex", alignItems: "center", gap: 4 }}>
                    <FaCheck style={{ fontSize: 10 }} /> {t("saved")}
                  </span>
                )}
              </div>
            </PanelSectionRow>

            <PanelSectionRow>
              <Focusable noFocusRing flow-children="row" style={{ display: "flex", gap: 8, alignItems: "center", width: "100%", marginBottom: 6 }}>
                <GamepadTextField
                  value={downloadPath}
                  onChange={setDownloadPath}
                  placeholder="~/Videos/Projacktor"
                  onGamepadDirection={(evt: any) => {
                    if (isSteamVirtualKeyboardOpen(rootRef.current)) return undefined;
                    if (evt?.detail?.button === 10) { // DPAD_DOWN
                      const firstPreset = rootRef.current?.querySelector<HTMLElement>(
                        ".projacktor-drive-preset"
                      );
                      const target = firstPreset || clearCacheBtnRef.current;
                      if (target) {
                        try { evt?.preventDefault?.(); evt?.stopPropagation?.(); } catch {}
                        const doc = getActiveDocument(target);
                        doc?.querySelectorAll(".gpfocus").forEach((el) => el.classList.remove("gpfocus"));
                        target.focus();
                        target.classList.add("gpfocus");
                        try { target.scrollIntoView({ block: "nearest", behavior: "smooth" }); } catch {}
                        return false;
                      }
                    }
                    return undefined;
                  }}
                  onKeyDown={(e) => {
                    if (isSteamVirtualKeyboardOpen(rootRef.current)) return;
                    if (e.key === "ArrowDown") {
                      const firstPreset = rootRef.current?.querySelector<HTMLElement>(
                        ".projacktor-drive-preset"
                      );
                      const target = firstPreset || clearCacheBtnRef.current;
                      if (target) {
                        e.preventDefault();
                        e.stopPropagation();
                        const doc = getActiveDocument(target);
                        doc?.querySelectorAll(".gpfocus").forEach((el) => el.classList.remove("gpfocus"));
                        target.focus();
                        target.classList.add("gpfocus");
                        try { target.scrollIntoView({ block: "nearest", behavior: "smooth" }); } catch {}
                      }
                    }
                  }}
                />
                <Focusable
                  noFocusRing
                  tabIndex={0}
                  onActivate={() => handleSaveDownloadPath()}
                  onClick={() => handleSaveDownloadPath()}
                  onGamepadDirection={(evt: any) => {
                    if (isSteamVirtualKeyboardOpen(rootRef.current)) return undefined;
                    if (evt?.detail?.button === 10) { // DPAD_DOWN
                      const firstPreset = rootRef.current?.querySelector<HTMLElement>(
                        ".projacktor-drive-preset"
                      );
                      const target = firstPreset || clearCacheBtnRef.current;
                      if (target) {
                        try { evt?.preventDefault?.(); evt?.stopPropagation?.(); } catch {}
                        const doc = getActiveDocument(target);
                        doc?.querySelectorAll(".gpfocus").forEach((el) => el.classList.remove("gpfocus"));
                        target.focus();
                        target.classList.add("gpfocus");
                        try { target.scrollIntoView({ block: "nearest", behavior: "smooth" }); } catch {}
                        return false;
                      }
                    }
                    return undefined;
                  }}
                  onKeyDown={(e) => {
                    if (isSteamVirtualKeyboardOpen(rootRef.current)) return;
                    if (e.key === "ArrowDown") {
                      const firstPreset = rootRef.current?.querySelector<HTMLElement>(
                        ".projacktor-drive-preset"
                      );
                      const target = firstPreset || clearCacheBtnRef.current;
                      if (target) {
                        e.preventDefault();
                        e.stopPropagation();
                        const doc = getActiveDocument(target);
                        doc?.querySelectorAll(".gpfocus").forEach((el) => el.classList.remove("gpfocus"));
                        target.focus();
                        target.classList.add("gpfocus");
                        try { target.scrollIntoView({ block: "nearest", behavior: "smooth" }); } catch {}
                      }
                    }
                  }}
                  className="ds-btn ds-btn--compact ds-btn--primary"
                  style={{
                    padding: "6px 14px",
                    fontSize: 11,
                    fontWeight: 600,
                    whiteSpace: "nowrap",
                    height: 36,
                    cursor: "pointer",
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 6,
                    flexShrink: 0
                  }}
                >
                  {pathSaving ? "..." : t("save")}
                </Focusable>
              </Focusable>
            </PanelSectionRow>

            {/* Быстрые пресеты накопителей */}
            {drives.length > 0 && (
              <PanelSectionRow>
                <Focusable noFocusRing flow-children="row" style={{ display: "flex", flexWrap: "wrap", gap: 6, width: "100%", marginBottom: 8 }}>
                  {drives.map((d) => {
                    const isCurrent =
                      downloadPath === d.path ||
                      downloadPath.startsWith(d.path) ||
                      (d.id === "internal" && !downloadPath.includes("/run/media"));
                    return (
                      <Focusable
                        noFocusRing
                        tabIndex={0}
                        key={d.id}
                        onActivate={() => handleSelectDrivePreset(d)}
                        onClick={() => handleSelectDrivePreset(d)}
                        onGamepadDirection={(evt: any) => {
                          if (evt?.detail?.button === 10) { // DPAD_DOWN
                            const target = clearCacheBtnRef.current;
                            if (target) {
                              try { evt?.preventDefault?.(); evt?.stopPropagation?.(); } catch {}
                              const doc = getActiveDocument(target);
                              doc?.querySelectorAll(".gpfocus").forEach((el) => el.classList.remove("gpfocus"));
                              target.focus();
                              target.classList.add("gpfocus");
                              try { target.scrollIntoView({ block: "nearest", behavior: "smooth" }); } catch {}
                              return false;
                            }
                          }
                          return undefined;
                        }}
                        onKeyDown={(e) => {
                          if (e.key === "ArrowDown") {
                            const target = clearCacheBtnRef.current;
                            if (target) {
                              e.preventDefault();
                              e.stopPropagation();
                              const doc = getActiveDocument(target);
                              doc?.querySelectorAll(".gpfocus").forEach((el) => el.classList.remove("gpfocus"));
                              target.focus();
                              target.classList.add("gpfocus");
                              try { target.scrollIntoView({ block: "nearest", behavior: "smooth" }); } catch {}
                            }
                          }
                        }}
                        className="ds-btn ds-btn--compact projacktor-drive-preset"
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 6,
                          padding: "5px 10px",
                          fontSize: 11,
                          fontWeight: 600,
                          cursor: "pointer",
                          backgroundColor: isCurrent ? "rgba(26, 159, 255, 0.2)" : "rgba(255, 255, 255, 0.05)",
                          border: isCurrent ? "1px solid #1a9fff" : "1px solid rgba(255, 255, 255, 0.1)",
                          color: isCurrent ? "#60baff" : "#ffffff",
                        }}
                      >
                        {d.is_removable ? (
                          <FaSdCard style={{ fontSize: 11, color: isCurrent ? "#60baff" : "#60a5fa" }} />
                        ) : (
                          <FaHdd style={{ fontSize: 11, color: isCurrent ? "#60baff" : "#94a3b8" }} />
                        )}
                        <span>{d.id === "internal" ? t("internalStorage") : d.is_removable ? t("microSDCard") : d.name}</span>
                        <span style={{ fontSize: 10, opacity: 0.65 }}>({formatBytes(d.free)} {t("freeSpace")})</span>
                      </Focusable>
                    );
                  })}
                </Focusable>
              </PanelSectionRow>
            )}
          </PanelSection>
        </div>

        {/* Карточка 4: Отдельный блок «Хранилище и кэш» с кнопкой очистки */}
        <div className="projacktor-settings-card">
          <PanelSection>
            <PanelSectionRow>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", width: "100%", gap: 12 }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 13, fontWeight: 700, color: "#fff", marginBottom: 3 }}>
                    {t("storageAndCache")}
                  </div>
                  <div style={{ fontSize: 11, color: "rgba(255, 255, 255, 0.55)", lineHeight: 1.4 }}>
                    {t("cacheSectionDesc")}
                  </div>
                </div>

                <Focusable
                  ref={clearCacheBtnRef}
                  noFocusRing
                  tabIndex={0}
                  onActivate={handleClearCache}
                  onClick={handleClearCache}
                  onFocus={(e: any) => {
                    try {
                      e?.target?.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
                    } catch {}
                  }}
                  onGamepadDirection={(evt: any) => {
                    if (evt?.detail?.button === 9) { // DPAD_UP
                      const prevTarget = rootRef.current?.querySelector<HTMLElement>(
                        ".projacktor-settings-card:nth-of-type(3) .ds-btn, .projacktor-settings-card:nth-of-type(3) input"
                      );
                      if (prevTarget) {
                        try { evt?.preventDefault?.(); evt?.stopPropagation?.(); } catch {}
                        const doc = getActiveDocument(prevTarget);
                        doc?.querySelectorAll(".gpfocus").forEach((el) => el.classList.remove("gpfocus"));
                        prevTarget.focus();
                        prevTarget.classList.add("gpfocus");
                        try { prevTarget.scrollIntoView({ block: "nearest", behavior: "smooth" }); } catch {}
                        return false;
                      }
                    }
                    return undefined;
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "ArrowUp") {
                      const prevTarget = rootRef.current?.querySelector<HTMLElement>(
                        ".projacktor-settings-card:nth-of-type(3) .ds-btn, .projacktor-settings-card:nth-of-type(3) input"
                      );
                      if (prevTarget) {
                        e.preventDefault();
                        e.stopPropagation();
                        const doc = getActiveDocument(prevTarget);
                        doc?.querySelectorAll(".gpfocus").forEach((el) => el.classList.remove("gpfocus"));
                        prevTarget.focus();
                        prevTarget.classList.add("gpfocus");
                        try { prevTarget.scrollIntoView({ block: "nearest", behavior: "smooth" }); } catch {}
                      }
                    }
                  }}
                  className="ds-btn ds-btn--compact ds-btn--danger"
                  style={{
                    padding: "7px 16px",
                    fontSize: 11.5,
                    fontWeight: 600,
                    cursor: "pointer",
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 6,
                    flexShrink: 0,
                    marginTop: 2,
                  }}
                >
                  <FaTrash style={{ fontSize: 10 }} />
                  {clearingCache ? t("clearing") : cacheClearedSuccess ? `✓ ${t("cleared")}` : t("clearCache")}
                </Focusable>
              </div>
            </PanelSectionRow>
          </PanelSection>
        </div>

      </div>
    </Focusable>
  );
});
