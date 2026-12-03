import { useState } from "react";
import { useT, type Translator } from "../i18n.tsx";
import type { Client, DealView, FindingKind, Round } from "../rpc.ts";
import { errorText, useLoad } from "./useLoad.ts";

export type DealClient = Pick<Client, "dealView" | "submitReport" | "makeOffer" | "requestCapex">;

type Status = { text: (t: Translator) => string; error: boolean } | null;

function StatusLine({ status }: { status: Status }) {
  const t = useT();
  if (!status) return null;
  return (
    <p className={`site-status${status.error ? " error" : ""}`} role="status">
      {status.text(t)}
    </p>
  );
}

/** The target's numbers and what it is worth: margin, valuation, and once the report is in, the discount and fair price. */
function Valuation({ v }: { v: DealView }) {
  const t = useT();
  const rows: [string, number][] = [
    [t("deal.margin"), v.valuation.margin],
    [t("deal.base", { months: v.months }), v.valuation.base],
    ...(v.report ? ([[t("deal.discount"), -v.report.discount], [t("deal.fair"), v.fair!]] as [string, number][]) : []),
    [t("deal.ask"), v.ask],
  ];
  return (
    <>
      <p>{t("deal.summary", { name: v.name, asn: v.asn, customers: v.customers, revenue: v.revenue, costs: v.costs })}</p>
      <table className="grid" aria-label={t("deal.valuation")}>
        <tbody>
          {rows.map(([label, amount]) => (
            <tr key={label}>
              <td>{label}</td>
              <td className="num">{t.money(amount)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

/** The due-diligence report: one checkbox per finding, a note under each ticked one. */
function ReportForm({ v, client, onDone }: { v: DealView; client: DealClient; onDone: () => void }) {
  const t = useT();
  const [picked, setPicked] = useState<Set<FindingKind>>(new Set());
  const [notes, setNotes] = useState<Partial<Record<FindingKind, string>>>({});
  const [status, setStatus] = useState<Status>(null);
  return (
    <form
      className="site-form"
      aria-label={t("deal.report")}
      onSubmit={async (e) => {
        e.preventDefault();
        try {
          const r = await client.submitReport({ findings: [...picked], notes });
          setStatus({ text: (tr) => tr("deal.filed", { found: r.truePositives.length, wrong: r.falsePositives.length, score: r.score }), error: false });
          onDone();
        } catch (err) {
          setStatus({ text: (tr) => errorText(tr, err), error: true });
        }
      }}
    >
      <fieldset className="wide">
        <legend>{t("deal.report")}</legend>
        {v.findings.map((f) => (
          <div key={f.id} className="wide">
            <label className="wide">
              <input
                type="checkbox"
                checked={picked.has(f.id)}
                onChange={(e) => {
                  const next = new Set(picked);
                  if (e.target.checked) next.add(f.id);
                  else next.delete(f.id);
                  setPicked(next);
                }}
              />{" "}
              {t.text(f.label)}
            </label>
            {picked.has(f.id) && (
              <label className="wide">
                {t("deal.note")} <input type="text" value={notes[f.id] ?? ""} onChange={(e) => setNotes({ ...notes, [f.id]: e.target.value })} />
              </label>
            )}
          </div>
        ))}
      </fieldset>
      <button type="submit">{t("deal.file")}</button>
      <StatusLine status={status} />
    </form>
  );
}

function RoundRow({ r }: { r: Round }) {
  const t = useT();
  return <li>{t("deal.roundRow", { day: r.day, offer: r.offer, cash: r.financing.cash, loan: r.financing.loan, answer: r.answer, counter: r.counter ?? 0 })}</li>;
}

function Rounds({ v }: { v: DealView }) {
  const t = useT();
  if (v.rounds.length === 0) return null;
  return (
    <>
      <h4>{t("deal.rounds")}</h4>
      <ul aria-label={t("deal.rounds")}>
        {v.rounds.map((r, i) => (
          <RoundRow key={i} r={r} />
        ))}
      </ul>
    </>
  );
}

/** The offer: price and bank loan; the rest is paid in cash. */
function OfferForm({ v, client, onDone }: { v: DealView; client: DealClient; onDone: () => void }) {
  const t = useT();
  const [price, setPrice] = useState(v.fair ?? v.ask);
  const maxLoan = Math.floor(price * v.loan.share);
  const [loan, setLoan] = useState(0);
  const [status, setStatus] = useState<Status>(null);
  const send = async (offer: number) => {
    // The loan field is capped at the bank's share of whatever is offered (its own price, or the seller's).
    const lent = Math.min(loan, Math.floor(offer * v.loan.share));
    try {
      const r = await client.makeOffer(offer, { cash: offer - lent, loan: lent });
      setStatus({ text: (tr) => tr("deal.sent", { answer: r.answer, counter: r.counter ?? 0 }), error: false });
      onDone();
    } catch (err) {
      setStatus({ text: (tr) => errorText(tr, err), error: true });
    }
  };
  // The board approves the price as a capex request for the acquisition; it answers by mail.
  const ask = async () => {
    try {
      const r = await client.requestCapex(price, t("deal.capex.reason", { name: v.name }), "deal");
      setStatus({ text: (tr) => tr("deal.capex.sent", { id: r.id, day: r.answerDay }), error: false });
    } catch (err) {
      setStatus({ text: (tr) => errorText(tr, err), error: true });
    }
  };
  return (
    <form
      className="site-form"
      aria-label={t("deal.offer")}
      onSubmit={(e) => {
        e.preventDefault();
        void send(price);
      }}
    >
      <label>
        {t("deal.price")} <input type="number" min={0} step={1000} value={price} onChange={(e) => setPrice(Number(e.target.value))} />
      </label>
      <label>
        {t("deal.loan")} <input type="number" min={0} max={maxLoan} step={1000} value={loan} onChange={(e) => setLoan(Number(e.target.value))} />
      </label>
      <p className="wide">
        {t("deal.cash")} <strong>{t.money(price - Math.min(loan, maxLoan))}</strong>
      </p>
      <p className="wide muted">{t("deal.loanTerms", { share: Math.round(v.loan.share * 100), rate: Math.round(v.loan.rate * 1000) / 10, months: v.loan.months, cash: v.cash })}</p>
      <p className="wide muted">{t("deal.roundsLeft", { n: v.maxRounds - v.rounds.length })}</p>
      {v.capexLimit !== null && <p className="wide muted">{t("deal.capex.limit", { limit: v.capexLimit, approved: v.approved === null ? "none" : "some", amount: v.approved ?? 0 })}</p>}
      <button type="submit">{t("deal.send")}</button>
      <button type="button" onClick={() => void send(v.ask)}>
        {t("deal.acceptAsk", { ask: v.ask })}
      </button>
      {v.capexLimit !== null && price > v.capexLimit && (v.approved === null || price > v.approved) && (
        <button type="button" onClick={() => void ask()}>
          {t("deal.capex.ask", { price })}
        </button>
      )}
      <StatusLine status={status} />
    </form>
  );
}

/** The acquisition under its mail: the target's valuation, the due-diligence report, then offers until the deal closes. */
export function DealForm({ client, stamp }: { client: DealClient; stamp: unknown }) {
  const t = useT();
  const view = useLoad(async () => ({ deal: await client.dealView() }), stamp);
  if (!view.data) return view.error ? <p className="muted">{view.error}</p> : null;
  const v = view.data.deal;
  if (!v) return <p className="muted">{t("deal.none")}</p>;
  return (
    <section className="deal" aria-label={t("deal.form")}>
      <Valuation v={v} />
      {v.report && <p className="muted">{t("deal.filed", { found: v.report.truePositives.length, wrong: v.report.falsePositives.length, score: v.report.score })}</p>}
      {v.phase === "diligence" && <ReportForm v={v} client={client} onDone={view.reload} />}
      <Rounds v={v} />
      {v.phase === "negotiating" && <OfferForm key={`${v.walks}:${v.rounds.length}`} v={v} client={client} onDone={view.reload} />}
      {v.phase === "walked" && <p className="muted">{t("deal.walked", { day: v.reopenDay! })}</p>}
      {v.phase === "closed" && <p className="muted">{t("deal.closed", { day: v.closedDay!, price: v.price! })}</p>}
    </section>
  );
}
