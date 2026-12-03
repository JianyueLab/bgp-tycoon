import { useEffect, useRef, type ReactNode } from "react";
import { useT } from "../i18n.tsx";
import { isCloseShortcut } from "./Window.tsx";

/**
 * A Win95 modal message box: title bar, question icon, text, OK and Cancel (or `okLabel`, an `other` button, Cancel).
 * Enter answers OK, Escape Cancel, wherever the keyboard focus is; Tab stays inside the box, and nothing behind it
 * (Alt+W included) sees the keys.
 */
export function Confirm({
  title,
  children,
  onOk,
  onCancel,
  okLabel,
  other,
}: {
  title: string;
  children: ReactNode;
  onOk: () => void;
  onCancel: () => void;
  okLabel?: string;
  other?: { label: string; onClick: () => void };
}) {
  const t = useT();
  const box = useRef<HTMLDivElement>(null);
  const ok = useRef<HTMLButtonElement>(null);
  useEffect(() => ok.current?.focus(), []);
  useEffect(() => {
    // Capture on window: runs before any handler of the desktop behind the box.
    const onKey = (e: KeyboardEvent) => {
      const el = box.current;
      if (!el) return;
      if (e.key === "Tab") {
        const buttons = [...el.querySelectorAll("button")];
        const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
        const next = e.shiftKey ? (i <= 0 ? buttons.length - 1 : i - 1) : i < 0 || i === buttons.length - 1 ? 0 : i + 1;
        e.preventDefault();
        e.stopPropagation();
        buttons[next]?.focus();
        return;
      }
      // Enter on Cancel or the close box presses that button.
      if (e.key === "Enter" && e.target instanceof HTMLButtonElement && el.contains(e.target) && e.target !== ok.current) return;
      e.stopPropagation();
      if (e.key === "Escape") {
        e.preventDefault();
        onCancel();
      } else if (e.key === "Enter") {
        e.preventDefault();
        onOk();
      } else if (isCloseShortcut(e)) e.preventDefault();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onOk, onCancel]);
  return (
    // A click beside the box keeps the focus in it.
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && e.preventDefault()}>
      <div className="window focused message-box" role="alertdialog" aria-modal="true" aria-label={title} ref={box}>
        <div className="titlebar">
          <span className="title">{title}</span>
          <button type="button" className="tb-btn close" aria-label={t("window.close")} title={t("window.close")} onClick={onCancel} />
        </div>
        <div className="message-body">
          <span className="message-icon" aria-hidden="true">
            ?
          </span>
          <div className="message-text">{children}</div>
        </div>
        <div className="message-buttons">
          <button type="button" ref={ok} onClick={onOk}>
            {okLabel ?? t("confirm.ok")}
          </button>
          {other && (
            <button type="button" onClick={other.onClick}>
              {other.label}
            </button>
          )}
          <button type="button" onClick={onCancel}>
            {t("confirm.cancel")}
          </button>
        </div>
      </div>
    </div>
  );
}
