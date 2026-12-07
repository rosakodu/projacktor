import { FC, memo, useCallback, useEffect, useRef } from "react";
import { Focusable } from "@decky/ui";
import { useI18n } from "../../i18n";
import { getActiveDocument } from "../../runtime/activeDoc";
import { markErrorOverlayActionAt } from "../../hooks/playerInputActions";

export interface PlayerErrorOverlayProps {
  errorMsg: string | null;
  onRetry: () => void;
  onClose?: () => void;
  focusControl?: (el: HTMLElement) => void;
  onBtnFocus?: (el: HTMLElement) => void;
}

export const PlayerErrorOverlay: FC<PlayerErrorOverlayProps> = memo(({
  errorMsg, onRetry, onClose, focusControl, onBtnFocus,
}) => {
  const { t } = useI18n();
  const retryRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!errorMsg) return;
    const focusRetry = () => {
      const btn = retryRef.current;
      if (!btn || !btn.isConnected) return;
      if (focusControl) {
        focusControl(btn);
      } else {
        const doc = getActiveDocument(btn) || document;
        doc.querySelectorAll(".projacktor-player-fullscreen .gpfocus").forEach((item) => {
          if (item !== btn) item.classList.remove("gpfocus");
        });
        btn.focus();
        btn.classList.add("gpfocus");
        onBtnFocus?.(btn);
      }
    };
    focusRetry();
    const timerId = window.setTimeout(focusRetry, 40);
    return () => window.clearTimeout(timerId);
  }, [errorMsg, focusControl, onBtnFocus]);

  const handleBtnFocus = useCallback((e: any) => {
    const current = e?.currentTarget as HTMLElement | null;
    if (!current) return;
    const doc = getActiveDocument(current) || document;
    doc.querySelectorAll(".projacktor-player-fullscreen .gpfocus").forEach((item) => {
      if (item !== current) item.classList.remove("gpfocus");
    });
    current.classList.add("gpfocus");
    onBtnFocus?.(current);
  }, [onBtnFocus]);

  const handleBtnBlur = useCallback((e: any) => {
    (e?.currentTarget as HTMLElement | null)?.classList.remove("gpfocus");
  }, []);

  if (!errorMsg) return null;

  return (
    <div
      data-error-overlay="true"
      onClick={(e) => e.stopPropagation()}
      style={{
        position: "absolute",
        inset: 0,
        zIndex: 35,
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        background: "rgba(10, 13, 20, 0.92)",
        backdropFilter: "blur(8px)",
        textAlign: "center",
        padding: 32,
      }}
    >
      <div
        style={{
          maxWidth: 480,
          background: "rgba(22, 27, 38, 0.95)",
          border: "1px solid rgba(255, 255, 255, 0.12)",
          padding: "24px 32px",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          gap: 16,
        }}
      >
        <div style={{ color: "var(--ds-danger, #e53e3e)", fontSize: 16, fontWeight: 600, lineHeight: 1.4 }}>
          {errorMsg}
        </div>
        <Focusable
          flow-children="row"
          onGamepadDirection={(evt: any) => {
            const btn = evt?.detail?.button;
            if (btn === 9 || btn === 4 || btn === 20 || btn === 10 || btn === 6 || btn === 21) {
              evt?.preventDefault?.();
              evt?.stopPropagation?.();
              return false;
            }
            return undefined;
          }}
          style={{ display: "flex", gap: 12, alignItems: "center" }}
        >
          <Focusable
            ref={retryRef}
            role="button"
            noFocusRing
            tabIndex={0}
            className="ds-btn ds-btn--primary"
            onFocus={handleBtnFocus}
            onBlur={handleBtnBlur}
            onActivate={(e?: any) => { markErrorOverlayActionAt(); e?.stopPropagation?.(); onRetry(); }}
            onClick={(e: any) => { markErrorOverlayActionAt(); e?.stopPropagation?.(); onRetry(); }}
            style={{
              padding: "8px 24px",
              fontSize: 14,
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            {t("retry") || "Повторить"}
          </Focusable>
          {onClose && (
            <Focusable
              role="button"
              noFocusRing
              tabIndex={0}
              className="ds-btn"
              onFocus={handleBtnFocus}
              onBlur={handleBtnBlur}
              onActivate={(e?: any) => { markErrorOverlayActionAt(); e?.stopPropagation?.(); onClose(); }}
              onClick={(e: any) => { markErrorOverlayActionAt(); e?.stopPropagation?.(); onClose(); }}
              style={{
                padding: "8px 20px",
                fontSize: 14,
                fontWeight: 600,
                cursor: "pointer",
                background: "rgba(255, 255, 255, 0.1)",
                color: "#fff",
              }}
            >
              {t("close") || "Закрыть"}
            </Focusable>
          )}
        </Focusable>
      </div>
    </div>
  );
});
