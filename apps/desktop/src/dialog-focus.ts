import { useLayoutEffect, useRef } from "react";

const focusable =
  'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href], [tabindex]:not([tabindex="-1"])';
const visible = (element: HTMLElement) =>
  element.getClientRects().length > 0 && !element.closest("[inert]");

/** Keep modal keyboard focus inside its surface and restore the invoking control. */
export function useDialogFocus(token: string, paused = false) {
  const returnTo = useRef<HTMLElement | null>(null);
  if (token && !paused && !returnTo.current)
    returnTo.current = document.activeElement as HTMLElement;
  useLayoutEffect(() => {
    // An existing IME composition must finish before a memory alert moves focus.
    if (paused) return;
    if (!token) {
      const previous = returnTo.current;
      returnTo.current = null;
      if (previous?.isConnected && visible(previous)) previous.focus();
      return;
    }
    const dialogs = Array.from(
      document.querySelectorAll<HTMLElement>('[aria-modal="true"]'),
    ).filter(visible);
    const dialog =
      dialogs.find((d) => d.classList.contains("memory-protection")) ||
      dialogs.at(-1);
    if (!dialog) return;
    const controls = () =>
      Array.from(dialog.querySelectorAll<HTMLElement>(focusable)).filter(
        visible,
      );
    if (!dialog.contains(document.activeElement))
      (controls()[0] || dialog).focus();
    const keydown = (event: KeyboardEvent) => {
      if (event.key !== "Tab" || event.isComposing) return;
      const list = controls();
      const first = list[0],
        last = list.at(-1);
      if (!first) {
        event.preventDefault();
        dialog.focus();
        return;
      }
      const current = document.activeElement;
      if (
        !dialog.contains(current) ||
        (event.shiftKey ? current === first : current === last)
      ) {
        event.preventDefault();
        (event.shiftKey ? last : first)?.focus();
      }
    };
    const focusin = (event: FocusEvent) => {
      if (!dialog.contains(event.target as Node))
        (controls()[0] || dialog).focus();
    };
    document.addEventListener("keydown", keydown, true);
    document.addEventListener("focusin", focusin, true);
    return () => {
      document.removeEventListener("keydown", keydown, true);
      document.removeEventListener("focusin", focusin, true);
    };
  }, [token, paused]);
}
