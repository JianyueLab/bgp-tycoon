import { useState } from "react";
import { useT } from "../i18n.tsx";
import type { Reminder } from "../rpc.ts";
import { Icon } from "./icons.tsx";

/**
 * Tray notice for the player's reminders due today: a calendar icon in the tray and a balloon above it listing the
 * notes. Closing the balloon keeps the icon; a new reminder or a new day brings the balloon back. Both open Calendar.
 */
export function ReminderNotice({ reminders, day, onOpen }: { reminders: readonly Reminder[]; day: number; onOpen?: (() => void) | undefined }) {
  const t = useT();
  const key = `${day}:${reminders.map((r) => r.id).join()}`;
  const [closed, setClosed] = useState<string | null>(null);
  if (reminders.length === 0) return null;
  const label = t("tray.reminders", { n: reminders.length });
  return (
    <>
      <button type="button" className="tray-reminder" title={label} aria-label={label} onClick={onOpen}>
        <Icon name="calendar" />
      </button>
      {closed !== key && (
        <div className="tray-balloon" role="status" aria-label={t("tray.noticeTitle")}>
          <div className="tray-balloon-head">
            <Icon name="calendar" />
            <b>{t("tray.noticeTitle")}</b>
            <button type="button" className="tray-balloon-close" aria-label={t("tray.noticeClose")} title={t("tray.noticeClose")} onClick={() => setClosed(key)}>
              ×
            </button>
          </div>
          <button type="button" className="tray-balloon-body" onClick={onOpen}>
            {reminders.map((r) => (
              <span key={r.id}>{r.note}</span>
            ))}
          </button>
        </div>
      )}
    </>
  );
}
