import { useEffect } from "react";

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), [role="button"]:not([aria-disabled="true"]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
const DIRECTION_KEYS = new Set(["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"]);

function isTextEntry(element: HTMLElement | null): boolean {
  return Boolean(
    element?.isContentEditable ||
    element instanceof HTMLInputElement ||
    element instanceof HTMLTextAreaElement ||
    element instanceof HTMLSelectElement,
  );
}

function isVisible(element: HTMLElement): boolean {
  const style = window.getComputedStyle(element);
  const rect = element.getBoundingClientRect();
  return (
    style.display !== "none" && style.visibility !== "hidden" && rect.width > 0 && rect.height > 0
  );
}

function isFocusableControl(element: HTMLElement | null): boolean {
  return Boolean(element?.matches(FOCUSABLE_SELECTOR) && isVisible(element));
}

function getFocusableControls(): HTMLElement[] {
  return Array.from(document.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (element) => isVisible(element) && !element.closest('[aria-hidden="true"]'),
  );
}

function findDirectionalTarget(current: HTMLElement | null, key: string): HTMLElement | null {
  const candidates = getFocusableControls();
  if (!candidates.length) return null;

  const currentRect = current?.getBoundingClientRect();
  if (!currentRect || currentRect.width === 0 || currentRect.height === 0) {
    return candidates[0] ?? null;
  }

  const currentCenter = {
    x: currentRect.left + currentRect.width / 2,
    y: currentRect.top + currentRect.height / 2,
  };

  const scored = candidates
    .filter((candidate) => candidate !== current)
    .map((candidate) => {
      const rect = candidate.getBoundingClientRect();
      const center = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
      const dx = center.x - currentCenter.x;
      const dy = center.y - currentCenter.y;
      const primary =
        key === "ArrowRight" ? dx : key === "ArrowLeft" ? -dx : key === "ArrowDown" ? dy : -dy;
      const secondary = key === "ArrowRight" || key === "ArrowLeft" ? Math.abs(dy) : Math.abs(dx);
      if (primary <= 4) return null;
      return { candidate, score: primary + secondary * 1.8, primary, secondary };
    })
    .filter(
      (
        item,
      ): item is { candidate: HTMLElement; score: number; primary: number; secondary: number } =>
        item !== null,
    )
    .sort((a, b) => a.score - b.score || a.secondary - b.secondary);

  return scored[0]?.candidate ?? null;
}

/**
 * Adds Android TV-style spatial navigation to ordinary controls. The hallway
 * canvas keeps ownership of arrows/Enter so its existing 3D walk controls stay
 * unchanged; focused buttons, links, and form controls use this layer instead.
 */
export function useTvDpadNavigation(): void {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target instanceof HTMLElement ? event.target : null;
      if (isTextEntry(target)) return;

      if (DIRECTION_KEYS.has(event.key)) {
        // The 3D hallway owns arrows whenever focus is not on a normal control.
        if (!isFocusableControl(target) && target?.closest(".studio-hallway-stage")) return;

        const current = isFocusableControl(target)
          ? target
          : isFocusableControl(document.activeElement as HTMLElement | null)
            ? (document.activeElement as HTMLElement)
            : null;
        const next = findDirectionalTarget(current, event.key);
        if (!next) return;

        event.preventDefault();
        event.stopImmediatePropagation();
        next.focus({ preventScroll: true });
        next.scrollIntoView({ block: "nearest", inline: "nearest" });
        return;
      }

      if (event.key !== "Enter" && event.key !== " ") return;
      if (
        !isFocusableControl(target) ||
        target instanceof HTMLInputElement ||
        target instanceof HTMLSelectElement
      )
        return;

      event.preventDefault();
      event.stopImmediatePropagation();
      (target as HTMLElement).click();
    };

    window.addEventListener("keydown", onKeyDown, { capture: true });
    return () => window.removeEventListener("keydown", onKeyDown, { capture: true });
  }, []);
}
