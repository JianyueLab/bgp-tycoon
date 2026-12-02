import { useEffect, useState } from "react";
import type { BusinessView, Client, Customer, ServiceTicket } from "../rpc.ts";
import { errorText, useLoad } from "./useLoad.ts";
import { useT } from "../i18n.tsx";

/** Day 1 is a Monday; Saturdays and Sundays are not working days (the game's calendar). */
export const isWorkingDay = (day: number): boolean => (day - 1) % 7 < 5;

/** Working days after `day` up to and including `due`. */
export function workingDaysLeft(day: number, due: number): number {
  let n = 0;
  for (let d = day + 1; d <= due; d++) if (isWorkingDay(d)) n++;
  return n;
}

/** The SLA as people read it: time left, breached, or when it was resolved. */
export function slaText(t: Pick<ServiceTicket, "state" | "dueDay" | "breached" | "resolvedDay">, day: number): string {
  if (t.state === "resolved") return `resolved day ${t.resolvedDay}${t.breached ? " (SLA breached)" : ""}`;
  if (t.breached) return `SLA breached (due day ${t.dueDay})`;
  // Past due over a weekend: the SLA breaches on the next working day's morning.
  if (day > t.dueDay) return `past due (day ${t.dueDay}): breached next working day`;
  const left = workingDaysLeft(day, t.dueDay);
  if (left === 0) return `due today (day ${t.dueDay})`;
  return `${left} working day${left === 1 ? "" : "s"} left (day ${t.dueDay})`;
}

const STAGES: { stage: NonNullable<Customer["stage"]>; label: string }[] = [
  { stage: "signed", label: "Contract signed" },
  { stage: "loaSent", label: "LOA sent to the datacenter (Mail)" },
  { stage: "xcOrdered", label: "Cross-connect ordered onto a panel port (DCIM)" },
  { stage: "cabled", label: "Customer circuit cabled to a router port and up (DCIM)" },
  { stage: "configured", label: "BGP Established, prefixes received, import filter (Terminal)" },
  { stage: "live", label: "Customer confirms: live" },
];

const FILTERS = { active: "Open and waiting", open: "Open", waiting: "Waiting", resolved: "Resolved", all: "All" } as const;
type StateFilter = keyof typeof FILTERS;
const TYPES = ["all", "provisioning", "fault", "security"] as const;
type TypeFilter = (typeof TYPES)[number];

function matches(t: ServiceTicket, state: StateFilter, type: TypeFilter): boolean {
  const s = state === "all" || (state === "active" ? t.state !== "resolved" : t.state === state);
  return s && (type === "all" || t.type === type);
}

function Provisioning({ c }: { c: Customer }) {
  const at = STAGES.findIndex((s) => s.stage === c.stage);
  return (
    <section aria-label="Provisioning">
      <h4>Provisioning</h4>
      <ol className="checklist">
        {STAGES.map((s, i) => (
          <li key={s.stage} className={i <= at ? "done" : i === at + 1 ? "current" : "todo"}>
            {s.label}
          </li>
        ))}
      </ol>
      {c.peer4 && (
        <p>
          Link {c.link4} / {c.link6}: customer router {c.peer4} and {c.peer6}, AS{c.asn}, prefixes {c.prefix4} and {c.prefix6}.
        </p>
      )}
      {c.filtered === false && <p className="finance-warning">No import filter limits this customer to its own prefixes.</p>}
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
      setResult({ ticket: id, text: errorText(e), error: true });
    }
  };

  return (
    <div className="tickets app-col">
      <div className="app-toolbar">
        <label>
          Show{" "}
          <select value={state} onChange={(e) => setState(e.target.value as StateFilter)}>
            {Object.entries(FILTERS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <label>
          Type{" "}
          <select value={type} onChange={(e) => setType(e.target.value as TypeFilter)}>
            {TYPES.map((k) => (
              <option key={k} value={k}>
                {k === "all" ? "All" : k}
              </option>
            ))}
          </select>
        </label>
        <span className="app-spacer" />
        {biz.data && (
          <span title="Ticket record and delivery times; customers weigh it when they decide on a quote">
            Reputation {Math.round(biz.data.reputation * 100)}%{biz.data.securityMarks > 0 && `, ${biz.data.securityMarks} security mark${biz.data.securityMarks === 1 ? "" : "s"}`}
          </span>
        )}
      </div>
      {(tickets.error ?? biz.error) && (
        <p className="app-status error" role="status">
          {tickets.error ?? biz.error}
        </p>
      )}
      <div className="tickets-list">
        {shown.length === 0 ? (
          <p className="muted">{all.length === 0 ? "No tickets yet. Signed customers and their faults open tickets here." : "No tickets match."}</p>
        ) : (
          <table className="grid" aria-label="Tickets">
            <thead>
              <tr>
                <th>Ticket</th>
                <th>Type</th>
                <th>Priority</th>
                <th>Subject</th>
                <th>Customer</th>
                <th>State</th>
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
                  <td>{x.type}</td>
                  <td>{x.priority}</td>
                  <td>{tr.text(x.subject)}</td>
                  <td>{customer(x.customer)?.name ?? "—"}</td>
                  <td>{x.state}</td>
                  <td>{slaText(x, day)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <div className="app-scroll tickets-detail" aria-label="Ticket">
        {t ? (
          <article className="ticket-detail" aria-label={`Ticket ${t.id}`}>
            <h3>
              {t.id}: {tr.text(t.subject)}
            </h3>
            <p className="muted">
              {t.type}, {t.priority} priority, opened day {t.opened}
              {t.devices.length > 0 && `, devices ${t.devices.join(", ")}`}. {t.state === "waiting" && t.waitUntil !== null ? `Waiting for the customer until day ${t.waitUntil}. ` : ""}
              SLA: {slaText(t, day)}.
            </p>
            <pre>{tr.text(t.body)}</pre>
            {t.type === "provisioning" && customer(t.customer) && <Provisioning c={customer(t.customer)!} />}
            {t.options.length > 0 && (
              <section aria-label="Options">
                <h4>What to do</h4>
                <p className="muted">One of these fixes it; a wrong one costs working days while the customer checks. The hints say where to look first.</p>
                <ul className="ticket-options">
                  {t.options.map((o) => (
                    <li key={o.id} className={o.tried ? "tried" : undefined}>
                      <button type="button" disabled={o.tried || t.state !== "open"} onClick={() => void act(t.id, o.id)}>
                        {o.tried ? "Tried" : "Do this"}
                      </button>{" "}
                      <span>{tr.text(o.label)}</span>
                      <div className="muted">Hint: {tr.text(o.hint)}</div>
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
            <h4>Log</h4>
            <ul className="ticket-log">
              {t.log.map((l, i) => (
                <li key={i}>
                  day {l.day}: {tr.text(l.text)}
                </li>
              ))}
            </ul>
          </article>
        ) : (
          <p className="muted">Select a ticket.</p>
        )}
      </div>
    </div>
  );
}
