import { useState } from "react";
import type { Bill, Client, Contract, FinanceView } from "../rpc.ts";
import { formatCash } from "../wm/MenuBar.tsx";
import { useLoad } from "./useLoad.ts";
import { useT } from "../i18n.tsx";

/** A billing month is 4 weeks (the game's `MONTH_DAYS`). */
export const MONTH_DAYS = 28;
/** Consecutive mornings below zero that end the game (the game's `BANKRUPTCY_DAYS`). */
export const BANKRUPTCY_DAYS = 30;

export const monthText = (m: number): string => `Month ${m} (days ${(m - 1) * MONTH_DAYS + 1}–${m * MONTH_DAYS})`;
/** Dollars with cents when there are any: rates are often fractional. */
export const formatRate = (n: number): string => `$${n.toFixed(2).replace(/\.00$/, "")}`;

export function contractStatus(c: Contract, day: number): string {
  if (day > c.end) return "ended";
  if (c.live !== null) return `live since day ${c.live}`;
  return day > c.deliveryDue ? `late: due day ${c.deliveryDue}` : `pending: due day ${c.deliveryDue}`;
}

const TABS = ["Overview", "Bills", "Contracts", "Forecast", "Ledger"] as const;
type Tab = (typeof TABS)[number];

function BillDetail({ bill }: { bill: Bill }) {
  const t = useT();
  return (
    <section className="bill" aria-label={`Bill ${bill.id}`}>
      <h4>
        {bill.party === "customer" ? "Invoice to" : "Bill from"} {bill.counterparty} — {bill.id}
      </h4>
      <p className="muted">
        Contract {bill.contract}, days {bill.from}–{bill.to}, issued day {bill.day}, 95th percentile {bill.p95} Mbps
      </p>
      <table className="grid">
        <tbody>
          {bill.lines.map((l, i) => (
            <tr key={i}>
              <td>{t.text(l.label)}</td>
              <td className="num">{formatCash(l.amount)}</td>
            </tr>
          ))}
          <tr className="total">
            <th>Total</th>
            <th className="num">{formatCash(bill.total)}</th>
          </tr>
        </tbody>
      </table>
    </section>
  );
}

export function BillsTable({ bills, label = "Bills" }: { bills: Bill[]; label?: string }) {
  const [open, setOpen] = useState<string | null>(null);
  if (bills.length === 0) return <p className="muted">No bills yet. Bills are issued on the first day of each month for the month before.</p>;
  const shown = bills.find((b) => b.id === open);
  return (
    <>
      <table className="grid" aria-label={label}>
        <thead>
          <tr>
            <th>Bill</th>
            <th>Month</th>
            <th>Type</th>
            <th>Counterparty</th>
            <th className="num">95th</th>
            <th className="num">Total</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {[...bills].reverse().map((b) => (
            <tr key={b.id} className={b.party === "customer" ? "income" : "expense"}>
              <td>{b.id}</td>
              <td>{b.month}</td>
              <td>{b.party === "customer" ? "invoice" : "supplier bill"}</td>
              <td>{b.counterparty}</td>
              <td className="num">{b.p95} Mbps</td>
              <td className="num">{formatCash(b.party === "customer" ? b.total : -b.total)}</td>
              <td>
                <button type="button" aria-expanded={open === b.id} onClick={() => setOpen(open === b.id ? null : b.id)}>
                  {open === b.id ? "Hide" : "Details"}
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {shown && <BillDetail bill={shown} />}
    </>
  );
}

export function ContractsTable({ contracts, bills, day, label = "Contracts" }: { contracts: Contract[]; bills: Bill[]; day: number; label?: string }) {
  if (contracts.length === 0) return <p className="muted">No contracts.</p>;
  return (
    <table className="grid" aria-label={label}>
      <thead>
        <tr>
          <th>Contract</th>
          <th>Party</th>
          <th>Counterparty</th>
          <th className="num">Port</th>
          <th className="num">Commit</th>
          <th className="num">Rate</th>
          <th className="num">Burst</th>
          <th className="num">Last 95th</th>
          <th>Term</th>
          <th>Status</th>
        </tr>
      </thead>
      <tbody>
        {contracts.map((c) => {
          // The 95th percentile on the contract's latest bill.
          const p = bills.filter((b) => b.contract === c.id).at(-1)?.p95 ?? null;
          return (
            <tr key={c.id}>
              <td>{c.id}</td>
              <td>{c.party}</td>
              <td>{c.counterparty}</td>
              <td className="num">{c.portMbps} Mbps</td>
              <td className="num">{c.commitMbps} Mbps</td>
              <td className="num">{formatRate(c.commitRate)}/Mbps</td>
              <td className="num">{formatRate(c.burstRate)}/Mbps</td>
              <td className="num">{p === null ? "—" : `${p} Mbps`}</td>
              <td>
                {c.termMonths} mo, days {c.start}–{c.end}
              </td>
              <td>
                {contractStatus(c, day)}
                {c.lateDays > 0 && `, ${c.lateDays} days late`}
                {c.outageDays.length > 0 && `, ${c.outageDays.length} outage days`}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function Overview({ data, cash }: { data: FinanceView; cash: number | null }) {
  const pnl = [...data.pnl].reverse();
  return (
    <>
      <p className="finance-cash">
        Cash: <strong className={cash !== null && cash < 0 ? "negative" : undefined}>{cash === null ? "—" : formatCash(cash)}</strong>
      </p>
      <p className={data.belowZeroDays > 0 ? "finance-warning" : "muted"} role={data.belowZeroDays > 0 ? "alert" : undefined}>
        Days below zero: {data.belowZeroDays} / {BANKRUPTCY_DAYS}
        {data.belowZeroDays > 0 && ` — after ${BANKRUPTCY_DAYS - data.belowZeroDays} more mornings below zero the company is bankrupt.`}
      </p>
      <h4>Profit and loss</h4>
      <table className="grid" aria-label="Profit and loss">
        <thead>
          <tr>
            <th>Month</th>
            <th className="num">Revenue</th>
            <th className="num">Costs</th>
            <th className="num">Net</th>
          </tr>
        </thead>
        <tbody>
          {pnl.map((m) => (
            <tr key={m.month}>
              <td>{monthText(m.month)}</td>
              <td className="num">{formatCash(m.revenue)}</td>
              <td className="num">{formatCash(m.costs)}</td>
              <td className={`num${m.net < 0 ? " negative" : ""}`}>{formatCash(m.net)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="muted">Bills count in the month of service. Opening capital is not revenue.</p>
    </>
  );
}

/** Finance app: P&L and the bankruptcy count, bills, contracts, the 3-month forecast and the ledger. */
export function Finance({ client, view }: { client: Pick<Client, "financeView">; view: { day: number; cash: number } | null }) {
  const { data, error } = useLoad(() => client.financeView(), view);
  const tr = useT();
  const [tab, setTab] = useState<Tab>("Overview");
  return (
    <div className="finance app-col">
      <div className="app-tabs" role="tablist">
        {TABS.map((t) => (
          <button key={t} type="button" role="tab" aria-selected={t === tab} onClick={() => setTab(t)}>
            {t}
          </button>
        ))}
      </div>
      {error && (
        <p className="app-status error" role="status">
          {error}
        </p>
      )}
      <div className="app-scroll" role="tabpanel" aria-label={tab}>
        {data && tab === "Overview" && <Overview data={data} cash={view?.cash ?? null} />}
        {data && tab === "Bills" && <BillsTable bills={data.bills} />}
        {data && tab === "Contracts" && <ContractsTable contracts={data.contracts} bills={data.bills} day={view?.day ?? 1} />}
        {data && tab === "Forecast" && (
          <>
            <table className="grid" aria-label="Forecast">
              <thead>
                <tr>
                  <th>Month</th>
                  <th>Paid</th>
                  <th className="num">Revenue</th>
                  <th className="num">Costs</th>
                  <th className="num">Net</th>
                  <th className="num">Cash after</th>
                </tr>
              </thead>
              <tbody>
                {data.forecast.map((f) => (
                  <tr key={f.month}>
                    <td>{monthText(f.month)}</td>
                    <td>day {f.payDay}</td>
                    <td className="num">{formatCash(Math.round(f.revenue))}</td>
                    <td className="num">{formatCash(Math.round(f.costs))}</td>
                    <td className={`num${f.net < 0 ? " negative" : ""}`}>{formatCash(Math.round(f.net))}</td>
                    <td className={`num${f.cash < 0 ? " negative" : ""}`}>{formatCash(Math.round(f.cash))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="muted">
              Contract charges at today's commit and the 95th percentile of the last {MONTH_DAYS} days, plus daily costs. Customers not yet delivered are counted from their delivery
              due day.
            </p>
          </>
        )}
        {data && tab === "Ledger" && (
          <table className="grid" aria-label="Ledger">
            <thead>
              <tr>
                <th>Day</th>
                <th>Entry</th>
                <th className="num">Amount</th>
              </tr>
            </thead>
            <tbody>
              {[...data.ledger].reverse().map((e, i) => (
                <tr key={i}>
                  <td>day {e.day}</td>
                  <td>{tr.text(e.label)}</td>
                  <td className={`num${e.amount < 0 ? " negative" : ""}`}>{formatCash(e.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
