import type { MessageKey } from "@bgp-tycoon/i18n";
import { useEffect, useState } from "react";
import type { BusinessView, Client, Customer, ServiceTicket } from "../rpc.ts";
import { errorText, useLoad } from "./useLoad.ts";
import { useT, type Translator } from "../i18n.tsx";

/** Day 1 is a Monday; Saturdays and Sundays are not working days (the game's calendar). */
export const isWorkingDay = (day: number): boolean => (day - 1) % 7 < 5;

/** Working days after `day` up to and including `due`. */
export function workingDaysLeft(day: number, due: number): number {
  let n = 0;
  for (let d = day + 1; d <= due; d++) if (isWorkingDay(d)) n++;
  return n;
}

/** The SLA as people read it: time left, breached, or when it was resolved. */
export function slaText(tr: Translator, t: Pick<ServiceTicket, "state" | "dueDay" | "breached" | "resolvedDay">, day: number): string {
  if (t.state === "resolved") return tr(t.breached ? "tickets.sla.resolvedBreached" : "tickets.sla.resolved", { day: t.resolvedDay ?? day });
  if (t.breached) return tr("tickets.sla.breached", { day: t.dueDay });
  // Past due over a weekend: the SLA breaches on the next working day's morning.
  if (day > t.dueDay) return tr("tickets.sla.pastDue", { day: t.dueDay });
  const left = workingDaysLeft(day, t.dueDay);
  if (left === 0) return tr("tickets.sla.today", { day: t.dueDay });
  return tr("tickets.sla.left", { n: left, day: t.dueDay });
}

const STAGES: { stage: NonNullable<Customer["stage"]>; label: MessageKey }[] = [
  { stage: "signed", label: "tickets.stage.signed" },
  { stage: "loaSent", label: "tickets.stage.loaSent" },
  { stage: "xcOrdered", label: "tickets.stage.xcOrdered" },
  { stage: "cabled", label: "tickets.stage.cabled" },
  { stage: "configured", label: "tickets.stage.configured" },
  { stage: "live", label: "tickets.stage.live" },
];

const FILTERS = { active: "tickets.filter.active", open: "tickets.filter.open", waiting: "tickets.filter.waiting", resolved: "tickets.filter.resolved", all: "tickets.filter.all" } as const satisfies Record<string, MessageKey>;
type StateFilter = keyof typeof FILTERS;
const TYPES = ["all", "provisioning", "fault", "security"] as const;
type TypeFilter = (typeof TYPES)[number];

function matches(t: ServiceTicket, state: StateFilter, type: TypeFilter): boolean {
  const s = state === "all" || (state === "active" ? t.state !== "resolved" : t.state === state);
  return s && (type === "all" || t.type === type);
}

function Provisioning({ c }: { c: Customer }) {
  const t = useT();
  const at = STAGES.findIndex((s) => s.stage === c.stage);
  return (
    <section aria-label={t("tickets.provisioning")}>
      <h4>{t("tickets.provisioning")}</h4>
      <ol className="checklist">
        {STAGES.map((s, i) => (
          <li key={s.stage} className={i <= at ? "done" : i === at + 1 ? "current" : "todo"}>
            {t(s.label)}
          </li>
        ))}
      </ol>
      {c.peer4 && <p>{t("tickets.link", { link4: c.link4 ?? "", link6: c.link6 ?? "", peer4: c.peer4, peer6: c.peer6 ?? "", asn: c.asn, prefix4: c.prefix4, prefix6: c.prefix6 })}</p>}
      {c.filtered === false && <p className="finance-warning">{t("tickets.noFilter")}</p>}
    </section>
  );
}

/** Tickets app: provisioning, fault and security tickets with their SLA, handling options and log. */
export function Tickets({ client, view, ticket = "", nav = "" }: { client: Pick<Client, "ticketsView" | "businessView" | "ticketAction">; view: { day: number } | null; ticket?: string | undefined; nav?: string | undefined }) {
  const tr = useT();
  const tickets = useLoad(() => client.ticketsView(), view);
  const biz = useLoad<BusinessView>(() => client.businessView(), view);
  const [state, setState] = useState<StateFilter>("active");
  const [type, setType] = useState<TypeFilter>("all");
  const [selected, setSelected] = useState<string | null>(ticket || null);
  const [result, setResult] = useState<{ ticket: string; text: string; error: boolean } | null>(null);
  // A Mail button asks for a ticket: show it even when the filters would hide it.
  useEffect(() => {
    if (!ticket) return;
    setSelected(ticket);
    setState("all");
    setType("all");
  }, [ticket, nav]);
  // An answer is news for the day it was given; the ticket's log keeps it.
  const day = view?.day ?? 1;
  useEffect(() => setResult(null), [day]);

  const all = tickets.data ?? [];
  const shown = all.filter((t) => matches(t, state, type));
  const t = all.find((x) => x.id === selected) ?? null;
  const customer = (id: string | null) => biz.data?.customers.find((c) => c.id === id) ?? null;
  const act = async (id: string, option: string) => {
    try {
      const r = await client.ticketAction(id, option);
      setResult({ ticket: id, text: tr.text(r.text), error: false });
    } catch (e) {
      setResult({ ticket: id, text: errorText(tr, e), error: true });
    }
  };

  return (
    <div className="tickets app-col">
      <div className="app-toolbar">
        <label>
          {tr("tickets.show")}{" "}
          <select value={state} onChange={(e) => setState(e.target.value as StateFilter)}>
            {Object.entries(FILTERS).map(([k, v]) => (
              <option key={k} value={k}>
                {tr(v)}
              </option>
            ))}
          </select>
        </label>
        <label>
          {tr("tickets.typeCol")}{" "}
          <select value={type} onChange={(e) => setType(e.target.value as TypeFilter)}>
            {TYPES.map((k) => (
              <option key={k} value={k}>
                {tr("tickets.type", { type: k })}
              </option>
            ))}
          </select>
        </label>
        <span className="app-spacer" />
        {biz.data && (
          <span title={tr("tickets.reputationTitle")}>{tr("tickets.reputation", { pct: Math.round(biz.data.reputation * 100), marks: biz.data.securityMarks })}</span>
        )}
      </div>
      {(tickets.error ?? biz.error) && (
        <p className="app-status error" role="status">
          {tickets.error ?? biz.error}
        </p>
      )}
      <div className="tickets-list">
        {shown.length === 0 ? (
          <p className="muted">{tr(all.length === 0 ? "tickets.none" : "tickets.noMatch")}</p>
        ) : (
          <table className="grid" aria-label={tr("app.tickets")}>
            <thead>
              <tr>
                <th>{tr("tickets.ticket")}</th>
                <th>{tr("tickets.typeCol")}</th>
                <th>{tr("tickets.priority")}</th>
                <th>{tr("tickets.subject")}</th>
                <th>{tr("tickets.customer")}</th>
                <th>{tr("tickets.state")}</th>
                <th>SLA</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((x) => (
                <tr key={x.id} className={`ticket ${x.state}${x.breached && x.state !== "resolved" ? " breached" : ""}${x.id === selected ? " selected" : ""}`}>
                  <td>
                    <button type="button" className="link" aria-current={x.id === selected ? "true" : undefined} onClick={() => setSelected(x.id)}>
                      {x.id}
                    </button>
                  </td>
                  <td>{tr("tickets.type", { type: x.type })}</td>
                  <td>{tr("tickets.priorityValue", { priority: x.priority })}</td>
                  <td>{tr.text(x.subject)}</td>
                  <td>{customer(x.customer)?.name ?? "—"}</td>
                  <td>{tr("tickets.stateValue", { state: x.state })}</td>
                  <td>{slaText(tr, x, day)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <div className="app-scroll tickets-detail" aria-label={tr("tickets.ticket")}>
        {t ? (
          <article className="ticket-detail" aria-label={tr("tickets.ticketLabel", { id: t.id })}>
            <h3>{tr("tickets.heading", { id: t.id, subject: t.subject })}</h3>
            <p className="muted">
              {tr("tickets.meta", {
                type: tr("tickets.type", { type: t.type }),
                priority: tr("tickets.priorityValue", { priority: t.priority }),
                day: t.opened,
                devices: t.devices,
                n: t.devices.length,
                wait: t.state === "waiting" && t.waitUntil !== null ? t.waitUntil : 0,
                sla: slaText(tr, t, day),
              })}
            </p>
            <pre>{tr.text(t.body)}</pre>
            {t.type === "provisioning" && customer(t.customer) && <Provisioning c={customer(t.customer)!} />}
            {t.options.length > 0 && (
              <section aria-label={tr("tickets.options")}>
                <h4>{tr("tickets.whatToDo")}</h4>
                <p className="muted">{tr("tickets.optionsNote")}</p>
                <ul className="ticket-options">
                  {t.options.map((o) => (
                    <li key={o.id} className={o.tried ? "tried" : undefined}>
                      <button type="button" disabled={o.tried || t.state !== "open"} onClick={() => void act(t.id, o.id)}>
                        {tr(o.tried ? "tickets.tried" : "tickets.doThis")}
                      </button>{" "}
                      <span>{tr.text(o.label)}</span>
                      <div className="muted">{tr("tickets.hint", { hint: o.hint })}</div>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {result?.ticket === t.id && (
              <p className={`site-status${result.error ? " error" : ""}`} role="status">
                {result.text}
              </p>
            )}
            <h4>{tr("tickets.log")}</h4>
            <ul className="ticket-log">
              {t.log.map((l, i) => (
                <li key={i}>{tr("tickets.logRow", { day: l.day, text: l.text })}</li>
              ))}
            </ul>
          </article>
        ) : (
          <p className="muted">{tr("tickets.select")}</p>
        )}
      </div>
    </div>
  );
}
