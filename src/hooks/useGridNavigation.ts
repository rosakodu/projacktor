import { RefObject, useCallback, useEffect, useRef } from "react";
import { getActiveDocument, getActiveWindow } from "../runtime/activeDoc";
import { playCardNavSound } from "../runtime/navSound";
import { isModalOpen, isPlayerActive } from "../runtime/homeInputBus";
import { RawButton, subscribeControllerInput } from "../runtime/controllerInput";

const NAV_COOLDOWN_MS = 140;

export function scrollCardHorizontal(row: HTMLElement | null, card: HTMLElement | null) {
  if (!row || !card) return;
  const target = card.offsetLeft - row.clientWidth / 2 + card.offsetWidth / 2;
  const maxScroll = Math.max(0, row.scrollWidth - row.clientWidth);
  const final = Math.max(0, Math.min(target, maxScroll));
  row.scrollTo({ left: final, behavior: "smooth" });
}

interface UseGridNavigationOptions<T = any> {
  rootRef: RefObject<HTMLDivElement | null>;
  rowRef: RefObject<HTMLDivElement | null>;
  items: T[];
  onCardFocus?: (item: T, cardEl: HTMLElement | null) => void;
  supportsPosterFocus?: boolean;
  onNavigateUp?: () => void;
}

export function useGridNavigation<T = any>({
  rootRef,
  rowRef,
  items,
  onCardFocus,
  supportsPosterFocus = true,
  onNavigateUp,
}: UseGridNavigationOptions<T>) {
  const lastNavAtRef = useRef<number>(0);


  const handleDirection = useCallback(
    (dir: "up" | "down" | "left" | "right"): boolean => {
      if (isModalOpen() || isPlayerActive()) return false;

      const now = Date.now();
      if (now - lastNavAtRef.current < NAV_COOLDOWN_MS) return true;

      const root = rootRef.current;
      if (!root) return false;
      const doc = getActiveDocument(root);
      if (!doc) return false;

      const active = doc.activeElement as HTMLElement | null;
      if (!active || !root.contains(active)) return false;

      const doFocus = (target: HTMLElement | null) => {
        if (!target) return;
        lastNavAtRef.current = Date.now();
        doc.querySelectorAll(".gpfocus, .gpfocuswithin").forEach((el) => {
          el.classList.remove("gpfocus");
          el.classList.remove("gpfocuswithin");
        });
        try {
          (target as any).TakeFocus?.(0);
        } catch {}
        target.focus();
        target.classList.add("gpfocus");
        target.classList.add("gpfocuswithin");
        target.closest(".Panel")?.classList.add("gpfocuswithin");
        playCardNavSound();
        const card = target.closest(".projacktor-dl-grid-card") as HTMLElement | null;
        scrollCardHorizontal(rowRef.current, card || target);
      };

      if (active.classList.contains("projacktor-empty-lib") || active.closest(".projacktor-empty-lib")) {
        return false;
      }

      const clearBtn = root.querySelector(".projacktor-clear-hist-btn");
      if (active && clearBtn && (active === clearBtn || clearBtn.contains(active))) {
        if (dir === "up") {
          if (onNavigateUp) {
            onNavigateUp();
            return true;
          }
        } else if (dir === "down") {
          const firstCard = root.querySelector<HTMLElement>(".projacktor-dl-poster-btn");
          if (firstCard) {
            doFocus(firstCard);
            return true;
          }
        }
        return false;
      }

      const cards = Array.from(root.querySelectorAll<HTMLElement>(".projacktor-dl-grid-card"));
      if (!cards.length) return false;

      const curCard = active.closest(".projacktor-dl-grid-card") as HTMLElement | null;
      if (!curCard) return false;

      const cardIndex = cards.indexOf(curCard);
      if (cardIndex === -1) return false;

      const isPoster = supportsPosterFocus && !!active.closest(".projacktor-dl-poster-btn");
      const isButton = !isPoster && !!active.closest(".projacktor-dl-card-btns");

      if (isPoster) {
        if (dir === "left") {
          lastNavAtRef.current = Date.now();
          if (cards.length > 1) {
            const targetIndex = cardIndex > 0 ? cardIndex - 1 : cards.length - 1;
            const prevPoster = cards[targetIndex].querySelector<HTMLElement>(".projacktor-dl-poster-btn");
            doFocus(prevPoster);
            if (items[targetIndex] && onCardFocus) onCardFocus(items[targetIndex], cards[targetIndex]);
          }
          return true;
        } else if (dir === "right") {
          lastNavAtRef.current = Date.now();
          if (cards.length > 1) {
            const targetIndex = cardIndex < cards.length - 1 ? cardIndex + 1 : 0;
            const nextPoster = cards[targetIndex].querySelector<HTMLElement>(".projacktor-dl-poster-btn");
            doFocus(nextPoster);
            if (items[targetIndex] && onCardFocus) onCardFocus(items[targetIndex], cards[targetIndex]);
          }
          return true;
        } else if (dir === "down") {
          lastNavAtRef.current = Date.now();
          const firstBtn = curCard.querySelector<HTMLElement>(
            ".projacktor-dl-card-btns .projacktor-dl-btn-play, .projacktor-dl-card-btns .projacktor-dl-btn-icon, .projacktor-dl-card-btns [tabindex='0']"
          );
          if (firstBtn) {
            doFocus(firstBtn);
          }
          return true;
        } else if (dir === "up") {
          const clearBtn = root.querySelector<HTMLElement>(".projacktor-clear-hist-btn");
          if (clearBtn) {
            lastNavAtRef.current = Date.now();
            doFocus(clearBtn);
            return true;
          }
          if (onNavigateUp) {
            lastNavAtRef.current = Date.now();
            onNavigateUp();
            return true;
          }
          return false;
        }
      } else if (isButton || !supportsPosterFocus) {
        const rawButtons = Array.from(
          curCard.querySelectorAll<HTMLElement>(
            ".projacktor-dl-card-btns .projacktor-dl-btn-play, .projacktor-dl-card-btns .projacktor-dl-btn-icon, .projacktor-dl-card-btns [tabindex='0']"
          )
        );
        const cardButtons = rawButtons.filter((b) => !b.classList.contains("projacktor-dl-card-btns"));
        if (!cardButtons.length) return false;

        const btnIndex = cardButtons.findIndex((b) => b === active || b.contains(active));

        if (dir === "up") {
          lastNavAtRef.current = Date.now();
          if (supportsPosterFocus) {
            const poster = curCard.querySelector<HTMLElement>(".projacktor-dl-poster-btn");
            if (poster) {
              doFocus(poster);
              if (items[cardIndex] && onCardFocus) onCardFocus(items[cardIndex], curCard);
              return true;
            }
          }
          if (onNavigateUp) {
            onNavigateUp();
            return true;
          }
          return true;
        } else if (dir === "down") {
          lastNavAtRef.current = Date.now();
          return true;
        } else if (dir === "left") {
          lastNavAtRef.current = Date.now();
          if (btnIndex > 0) {
            doFocus(cardButtons[btnIndex - 1]);
          } else if (cards.length > 1) {
            const prevCardIndex = cardIndex > 0 ? cardIndex - 1 : cards.length - 1;
            const prevCard = cards[prevCardIndex];
            const prevBtns = Array.from(
              prevCard.querySelectorAll<HTMLElement>(
                ".projacktor-dl-card-btns .projacktor-dl-btn-play, .projacktor-dl-card-btns .projacktor-dl-btn-icon, .projacktor-dl-card-btns [tabindex='0']"
              )
            ).filter((b) => !b.classList.contains("projacktor-dl-card-btns"));
            const targetEl = prevBtns.length > 0 ? prevBtns[prevBtns.length - 1] : (supportsPosterFocus ? prevCard.querySelector<HTMLElement>(".projacktor-dl-poster-btn") : null);
            if (targetEl) {
              doFocus(targetEl);
              if (items[prevCardIndex] && onCardFocus) onCardFocus(items[prevCardIndex], prevCard);
            }
          }
          return true;
        } else if (dir === "right") {
          lastNavAtRef.current = Date.now();
          if (btnIndex !== -1 && btnIndex < cardButtons.length - 1) {
            doFocus(cardButtons[btnIndex + 1]);
          } else if (cards.length > 1) {
            const nextCardIndex = cardIndex < cards.length - 1 ? cardIndex + 1 : 0;
            const nextCard = cards[nextCardIndex];
            const nextBtns = Array.from(
              nextCard.querySelectorAll<HTMLElement>(
                ".projacktor-dl-card-btns .projacktor-dl-btn-play, .projacktor-dl-card-btns .projacktor-dl-btn-icon, .projacktor-dl-card-btns [tabindex='0']"
              )
            ).filter((b) => !b.classList.contains("projacktor-dl-card-btns"));
            const nextBtn = nextBtns.length > 0 ? nextBtns[0] : (supportsPosterFocus ? nextCard.querySelector<HTMLElement>(".projacktor-dl-poster-btn") : null);
            if (nextBtn) {
              doFocus(nextBtn);
              if (items[nextCardIndex] && onCardFocus) onCardFocus(items[nextCardIndex], nextCard);
            }
          }
          return true;
        }
      }
      return false;
    },
    [items, onCardFocus, rootRef, rowRef, supportsPosterFocus, onNavigateUp]
  );

  const handleGamepadDirection = useCallback(
    (evt: any) => {
      const btn = evt?.detail?.button;
      let handled = false;
      if (btn === 9) handled = handleDirection("up");
      else if (btn === 10) handled = handleDirection("down");
      else if (btn === 11) handled = handleDirection("left");
      else if (btn === 12) handled = handleDirection("right");

      if (handled) {
        try {
          evt?.preventDefault?.();
          evt?.stopPropagation?.();
        } catch {}
        return true;
      }
      return undefined;
    },
    [handleDirection]
  );

  useEffect(() => {
    const un = subscribeControllerInput((e) => {
      if (!e.pressed) return;
      if (isModalOpen() || isPlayerActive()) return;

      const doc = getActiveDocument(rootRef.current);
      const active = doc?.activeElement;
      if (!active || !rootRef.current?.contains(active)) return;

      const isUp =
        e.button === RawButton.DPAD_UP ||
        e.button === RawButton.LEFTSTICK_UP ||
        e.button === 4 ||
        e.button === 20;

      const isDown =
        e.button === RawButton.DPAD_DOWN ||
        e.button === RawButton.LEFTSTICK_DOWN ||
        e.button === 6 ||
        e.button === 21;

      const isLeft =
        e.button === RawButton.DPAD_LEFT ||
        e.button === RawButton.LEFTSTICK_LEFT ||
        e.button === 7 ||
        e.button === 22;

      const isRight =
        e.button === RawButton.DPAD_RIGHT ||
        e.button === RawButton.LEFTSTICK_RIGHT ||
        e.button === 5 ||
        e.button === 23;

      if (isUp) handleDirection("up");
      else if (isDown) handleDirection("down");
      else if (isLeft) handleDirection("left");
      else if (isRight) handleDirection("right");
    });
    return un;
  }, [handleDirection]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (isModalOpen() || isPlayerActive()) return;
      const root = rootRef.current;
      if (!root) return;
      const doc = getActiveDocument(root);
      const active = doc?.activeElement;
      if (!active || !root.contains(active)) return;

      let handled = false;
      if (e.key === "ArrowUp") handled = handleDirection("up");
      else if (e.key === "ArrowDown") handled = handleDirection("down");
      else if (e.key === "ArrowLeft") handled = handleDirection("left");
      else if (e.key === "ArrowRight") handled = handleDirection("right");

      if (handled) {
        e.preventDefault();
        e.stopPropagation();
      }
    };

    const targets: EventTarget[] = [];
    if (typeof window !== "undefined") targets.push(window);
    if (typeof document !== "undefined") targets.push(document);
    try {
      const activeWin = getActiveWindow();
      if (activeWin && !targets.includes(activeWin)) targets.push(activeWin);
      if (activeWin?.document && !targets.includes(activeWin.document)) targets.push(activeWin.document);
    } catch {}

    targets.forEach((t) => {
      try { t.addEventListener("keydown", handleKeyDown as any, true); } catch {}
    });

    return () => {
      targets.forEach((t) => {
        try { t.removeEventListener("keydown", handleKeyDown as any, true); } catch {}
      });
    };
  }, [handleDirection]);

  return {
    handleDirection,
    handleGamepadDirection,
  };
}
