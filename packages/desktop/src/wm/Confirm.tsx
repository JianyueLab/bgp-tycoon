import { useEffect, useRef, type ReactNode } from "react";
import { useT } from "../i18n.tsx";

/** A Win95 modal message box: title bar, question icon, text, OK and Cancel. Enter answers OK, Escape Cancel. */
export function Confirm({ title, children, onOk, onCancel }: { title: string; children: ReactNode; onOk: () => void; onCancel: () => void }) {
  const t = useT();
  const ok = useRef<HTMLButtonElement>(null);
  useEffect(() => ok.current?.focus(), []);
  return (
    <div className="modal-backdrop">
      <div
        className="window focused message-box"
        role="alertdialog"
        aria-modal="true"
        aria-label={title}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            onCancel();
          } else if (e.key === "Enter" && !(e.target instanceof HTMLButtonElement && e.target !== ok.current)) {
            e.preventDefault();
            onOk();
          }
        }}
      >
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
            {t("confirm.ok")}
          </button>
          <button type="button" onClick={onCancel}>
            {t("confirm.cancel")}
          </button>
        </div>
      </div>
    </div>
  );
}
