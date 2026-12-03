import type { MessageKey } from "@bgp-tycoon/i18n";
import { useEffect, useMemo, useState } from "react";
import type { CalendarEvent, CalendarView, Client, Reminder } from "../rpc.ts";
import { errorText, useLoad } from "./useLoad.ts";
import { useT } from "../i18n.tsx";

const WEEKDAYS = ["calendarApp.mon", "calendarApp.tue", "calendarApp.wed", "calendarApp.thu", "calendarApp.fri", "calendarApp.sat", "calendarApp.sun"] as const satisfies readonly MessageKey[];

type Kind = CalendarEvent["kind"] | "reminder";
const KINDS: readonly Kind[] = ["contractEnd", "delivery", "maintenance", "bill", "quarterEnd", "ticket", "sideStory", "board", "reminder"];

/** Markers a day cell shows before "+n more". */
const CELL_MARKERS = 2;

function AddReminder({ client, day }: { client: Pick<Client, "addReminder">; day: number }) {
  const t = useT();
  const [note, setNote] = useState("");
  const [status, setStatus] = useState<{ text: string; error: boolean } | null>(null);
  return (
    <form
      className="site-form cal-add"
      aria-label={t("calendarApp.add")}
      onSubmit={async (e) => {
        e.preventDefault();
        try {
          const r = await client.addReminder(day, note);
          setStatus({ text: t("calendarApp.added", { day: r.day }), error: false });
          setNote("");
        } catch (err) {
          setStatus({ text: errorText(t, err), error: true });
        }
      }}
    >
      <label className="wide">
        {t("calendarApp.note")}
        <input value={note} onChange={(e) => setNote(e.target.value)} />
      </label>
      <button type="submit" disabled={note.trim() === ""}>
        {t("calendarApp.add")}
      </button>
      {status && (
        <p className={`site-status${status.error ? " error" : ""}`} role="status">
          {status.text}
        </p>
      )}
    </form>
  );
}

function Details({ data, day, client }: { data: CalendarView; day: number; client: Pick<Client, "addReminder" | "deleteReminder"> }) {
  const t = useT();
  const info = data.days.find((d) => d.day === day)!;
  const events = data.events.filter((e) => e.day === day);
  const reminders = data.reminders.filter((r) => r.day === day);
  const [error, setError] = useState<string | null>(null);
  const remove = async (r: Reminder) => {
    try {
      await client.deleteReminder(r.id);
      setError(null);
    } catch (err) {
      setError(errorText(t, err));
    }
  };
  return (
    <section className="cal-details" aria-label={t("calendarApp.details", { day })}>
      <h3>
        {t("calendarApp.details", { day })} <span className="muted">· {t(info.working ? "calendarApp.working" : "calendarApp.weekend")}{day === data.today ? ` · ${t("calendarApp.isToday")}` : ""}</span>
      </h3>
      {events.length === 0 && reminders.length === 0 ? (
        <p className="muted">{t("calendarApp.nothing")}</p>
      ) : (
        <ul className="cal-events">
          {events.map((e, i) => (
            <li key={i} className={`cal-kind-${e.kind}`}>
              <span className="cal-chip">{t(`calendar.kind.${e.kind}`)}</span> {t.text(e.text)}
            </li>
          ))}
          {reminders.map((r) => (
            <li key={r.id} className="cal-kind-reminder">
              <span className="cal-chip">{t("calendar.kind.reminder")}</span> {r.note}{" "}
              <button type="button" aria-label={t("calendarApp.deleteLabel", { note: r.note })} onClick={() => void remove(r)}>
                {t("calendarApp.delete")}
              </button>
            </li>
          ))}
        </ul>
      )}
      {error && (
        <p className="site-status error" role="status">
          {error}
        </p>
      )}
      {day >= data.today ? <AddReminder key={day} client={client} day={day} /> : <p className="muted">{t("calendarApp.pastDay")}</p>}
    </section>
  );
}

/**
 * Calendar app (M5): one billing month (four Monday-first weeks; weekends are not working days) with the game's
 * derived events and the player's reminders. A day's cell opens its details, where reminders are added and deleted.
 */
export function Calendar({
  client,
  view,
  nav,
}: {
  client: Pick<Client, "calendarView" | "addReminder" | "deleteReminder">;
  view: { day: number } | null;
  /** A new value shows today's month with today selected (the tray notice). */
  nav?: string | undefined;
}) {
  const t = useT();
  /** Month on screen; null follows today. */
  const [month, setMonth] = useState<number | null>(null);
  const [picked, setPicked] = useState<number | null>(null);
  useEffect(() => {
    if (nav === undefined) return;
    setMonth(null);
    setPicked(null);
  }, [nav]);
  const stamp = useMemo(() => ({}), [view, month]);
  const { data, error } = useLoad(() => client.calendarView(month ?? undefined), stamp);
  const inMonth = (d: number | null) => d !== null && !!data?.days.some((x) => x.day === d);
  const selected = data ? (inMonth(picked) ? picked! : inMonth(data.today) ? data.today : data.days[0]!.day) : null;
  const weeks = data ? Array.from({ length: data.days.length / 7 }, (_, w) => data.days.slice(w * 7, w * 7 + 7)) : [];
  return (
    <div className="calendar app-col">
      <div className="app-toolbar">
        <button type="button" aria-label={t("calendarApp.prev")} title={t("calendarApp.prev")} disabled={!data || data.month <= 1} onClick={() => data && setMonth(data.month - 1)}>
          ◀
        </button>
        <button
          type="button"
          onClick={() => {
            setMonth(null);
            setPicked(null);
          }}
        >
          {t("calendarApp.today")}
        </button>
        <button type="button" aria-label={t("calendarApp.next")} title={t("calendarApp.next")} disabled={!data} onClick={() => data && setMonth(data.month + 1)}>
          ▶
        </button>
        {data && <span className="cal-title">{t("calendarApp.header", { month: data.month, quarter: data.quarter, start: data.days[0]!.day, end: data.days.at(-1)!.day })}</span>}
      </div>
      {data && selected !== null && (
        <div className="cal-body">
          <table className="cal-grid" aria-label={t("calendarApp.grid", { month: data.month })}>
            <thead>
              <tr>
                {WEEKDAYS.map((k, i) => (
                  <th key={k} className={i >= 5 ? "weekend" : undefined}>
                    {t(k)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {weeks.map((week) => (
                <tr key={week[0]!.day}>
                  {week.map(({ day, working }) => {
                    const markers: { kind: Kind; key: string }[] = [
                      ...data.events.filter((e) => e.day === day).map((e, i) => ({ kind: e.kind, key: `e${i}` })),
                      ...data.reminders.filter((r) => r.day === day).map((r) => ({ kind: "reminder" as const, key: r.id })),
                    ];
                    const cls = ["cal-day", working ? "" : "weekend", day === data.today ? "today" : "", day < data.today ? "past" : ""].filter(Boolean).join(" ");
                    return (
                      <td key={day}>
                        <button type="button" className={cls} aria-pressed={day === selected} aria-label={t("calendarApp.cell", { day, n: markers.length })} onClick={() => setPicked(day)}>
                          <span className="cal-num">{day}</span>
                          {markers.slice(0, CELL_MARKERS).map((m) => (
                            <span key={m.key} className={`cal-chip cal-kind-${m.kind}`}>
                              {t(`calendar.kind.${m.kind}`)}
                            </span>
                          ))}
                          {markers.length > CELL_MARKERS && <span className="cal-more">{t("calendarApp.more", { n: markers.length - CELL_MARKERS })}</span>}
                        </button>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          <Details data={data} day={selected} client={client} />
        </div>
      )}
      {data && (
        <div className="cal-legend" role="group" aria-label={t("calendarApp.legend")}>
          {KINDS.map((k) => (
            <span key={k} className={`cal-chip cal-kind-${k}`}>
              {t(`calendar.kind.${k}`)}
            </span>
          ))}
        </div>
      )}
      {error && (
        <p className="app-status error" role="status">
          {error}
        </p>
      )}
    </div>
  );
}
