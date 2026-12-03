import { useState } from "react";
import { useT, type Translator } from "../i18n.tsx";
import type { Client, ServiceTicket, SupplierTicketView } from "../rpc.ts";
import { errorText } from "./useLoad.ts";

export type SupplierClient = Pick<Client, "raiseSupplierTicket">;

/**
 * Raises a ticket with an upstream or customer about a problem on their side: the party (fixed when `party` is
 * given), the service ticket it is for (optional) and a note. They answer by mail.
 */
export function SupplierTicketForm({
  client,
  parties,
  party,
  tickets,
  onRaised,
}: {
  client: SupplierClient;
  parties: { id: string; name: string }[];
  party?: string | undefined;
  tickets: ServiceTicket[];
  onRaised?: () => void;
}) {
  const t = useT();
  const [to, setTo] = useState("");
  const [ticket, setTicket] = useState("");
  const [note, setNote] = useState("");
  // Kept as a function of the translator, so the message follows a language switch.
  const [status, setStatus] = useState<{ text: (t: Translator) => string; error: boolean } | null>(null);
  const open = tickets.filter((x) => x.state !== "resolved");
  // Parties may load after the form: until the player picks one, the first is chosen.
  const target = party ?? (to || parties[0]?.id || "");
  const name = parties.find((p) => p.id === target)?.name ?? target;
  return (
    <form
      className="site-form"
      aria-label={t("supplierTicket.form", { name })}
      onSubmit={async (e) => {
        e.preventDefault();
        try {
          const st = await client.raiseSupplierTicket(target, ticket || null, note);
          setStatus({ text: (tr) => tr("supplierTicket.raised", { id: st.id, name, day: st.answerDay }), error: false });
          setNote("");
          onRaised?.();
        } catch (err) {
          setStatus({ text: (tr) => errorText(tr, err), error: true });
        }
      }}
    >
      {party === undefined && (
        <label>
          {t("supplierTicket.party")}{" "}
          <select value={target} onChange={(e) => setTo(e.target.value)}>
            {parties.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <label>
        {t("supplierTicket.for")}{" "}
        <select value={ticket} onChange={(e) => setTicket(e.target.value)}>
          <option value="">{t("supplierTicket.noTicket")}</option>
          {open.map((x) => (
            <option key={x.id} value={x.id}>
              {x.id} · {t.text(x.subject)}
            </option>
          ))}
        </select>
      </label>
      <label className="wide">
        {t("supplierTicket.note")}
        <textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} />
      </label>
      <button type="submit" disabled={!target}>
        {t("supplierTicket.raise", { name })}
      </button>
      {status && (
        <p className={`site-status${status.error ? " error" : ""}`} role="status">
          {status.text(t)}
        </p>
      )}
    </form>
  );
}

/** Tickets raised with upstreams and customers, newest first. */
export function SupplierTicketList({ tickets, parties }: { tickets: SupplierTicketView[]; parties: { id: string; name: string }[] }) {
  const t = useT();
  if (tickets.length === 0) return <p className="muted">{t("supplierTicket.none")}</p>;
  return (
    <table className="grid" aria-label={t("supplierTicket.history")}>
      <thead>
        <tr>
          <th>{t("tickets.ticket")}</th>
          <th>{t("supplierTicket.party")}</th>
          <th>{t("finance.day")}</th>
          <th>{t("supplierTicket.for")}</th>
          <th>{t("tickets.state")}</th>
        </tr>
      </thead>
      <tbody>
        {tickets.map((x) => (
          <tr key={x.id} title={x.note}>
            <td>{x.id}</td>
            <td>{parties.find((p) => p.id === x.party)?.name ?? x.party}</td>
            <td>{t("finance.dayN", { day: x.day })}</td>
            <td>{x.ticket ?? "—"}</td>
            <td>{t("supplierTicket.state", { state: x.state, day: x.answerDay })}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
