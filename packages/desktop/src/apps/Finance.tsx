import type { MessageKey } from "@bgp-tycoon/i18n";
import { useState } from "react";
import type { Bill, Client, Contract, FinanceView, Loan } from "../rpc.ts";
import { errorText, useLoad } from "./useLoad.ts";
import { useT, type Translator } from "../i18n.tsx";

/** A billing month is 4 weeks (the game's `MONTH_DAYS`). */
export const MONTH_DAYS = 28;
/** Consecutive mornings below zero that end the game (the game's `BANKRUPTCY_DAYS`). */
export const BANKRUPTCY_DAYS = 30;

export const monthText = (t: Translator, m: number): string => t("finance.month", { month: m, start: (m - 1) * MONTH_DAYS + 1, end: m * MONTH_DAYS });

function contractStatus(t: Translator, c: Contract, day: number): string {
  if (day > c.end) return t("finance.status.ended");
  if (c.live !== null) return t("finance.status.live", { day: c.live });
  return t(day > c.deliveryDue ? "finance.status.late" : "finance.status.pending", { day: c.deliveryDue });
}

const TABS = ["Overview", "Bills", "Contracts", "Forecast", "Loans", "Ledger"] as const;
type Tab = (typeof TABS)[number];
const TAB_TEXT: Record<Tab, MessageKey> = { Overview: "finance.tab.overview", Bills: "finance.tab.bills", Contracts: "finance.tab.contracts", Forecast: "finance.tab.forecast", Loans: "finance.tab.loans", Ledger: "finance.tab.ledger" };

function BillDetail({ bill }: { bill: Bill }) {
  const t = useT();
  return (
    <section className="bill" aria-label={t("finance.billLabel", { id: bill.id })}>
      <h4>{t(bill.party === "customer" ? "finance.invoiceTo" : "finance.billFrom", { counterparty: bill.counterparty, id: bill.id })}</h4>
      <p className="muted">{t("finance.billMeta", { contract: bill.contract, from: bill.from, to: bill.to, day: bill.day, p95: bill.p95 })}</p>
      <table className="grid">
        <tbody>
          {bill.lines.map((l, i) => (
            <tr key={i}>
              <td>{t.text(l.label)}</td>
              <td className="num">{t.money(l.amount)}</td>
            </tr>
          ))}
          <tr className="total">
            <th>{t("finance.total")}</th>
            <th className="num">{t.money(bill.total)}</th>
          </tr>
        </tbody>
      </table>
    </section>
  );
}

export function BillsTable({ bills, label }: { bills: Bill[]; label?: string }) {
  const t = useT();
  const [open, setOpen] = useState<string | null>(null);
  if (bills.length === 0) return <p className="muted">{t("finance.noBills")}</p>;
  const shown = bills.find((b) => b.id === open);
  return (
    <>
      <table className="grid" aria-label={label ?? t("finance.tab.bills")}>
        <thead>
          <tr>
            <th>{t("finance.bill")}</th>
            <th>{t("finance.monthCol")}</th>
            <th>{t("finance.type")}</th>
            <th>{t("finance.counterparty")}</th>
            <th className="num">{t("finance.p95")}</th>
            <th className="num">{t("finance.total")}</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {[...bills].reverse().map((b) => (
            <tr key={b.id} className={b.party === "customer" ? "income" : "expense"}>
              <td>{b.id}</td>
              <td>{b.month}</td>
              <td>{t(b.party === "customer" ? "finance.invoice" : "finance.supplierBill")}</td>
              <td>{b.counterparty}</td>
              <td className="num">{t("finance.mbps", { n: b.p95 })}</td>
              <td className="num">{t.money(b.party === "customer" ? b.total : -b.total)}</td>
              <td>
                <button type="button" aria-expanded={open === b.id} onClick={() => setOpen(open === b.id ? null : b.id)}>
                  {t(open === b.id ? "finance.hide" : "finance.details")}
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

/** Contracts the player may give notice on, and what to do when asked (Finance only). */
interface Notice {
  ids: string[];
  give: (id: string) => void;
}

export function ContractsTable({ contracts, bills, day, label, notice }: { contracts: Contract[]; bills: Bill[]; day: number; label?: string; notice?: Notice }) {
  const t = useT();
  if (contracts.length === 0) return <p className="muted">{t("finance.noContracts")}</p>;
  return (
    <table className="grid" aria-label={label ?? t("finance.tab.contracts")}>
      <thead>
        <tr>
          <th>{t("finance.contract")}</th>
          <th>{t("finance.party")}</th>
          <th>{t("finance.counterparty")}</th>
          <th className="num">{t("finance.port")}</th>
          <th className="num">{t("finance.commit")}</th>
          <th className="num">{t("finance.rate")}</th>
          <th className="num">{t("finance.burst")}</th>
          <th className="num">{t("finance.last95")}</th>
          <th>{t("finance.term")}</th>
          <th>{t("finance.status")}</th>
          {notice && <th>{t("finance.notice")}</th>}
        </tr>
      </thead>
      <tbody>
        {contracts.map((c) => {
          // The 95th percentile on the contract's latest bill.
          const p = bills.filter((b) => b.contract === c.id).at(-1)?.p95 ?? null;
          return (
            <tr key={c.id}>
              <td>{c.id}</td>
              <td>{t(c.party === "customer" ? "finance.party.customer" : "finance.party.supplier")}</td>
              <td>{c.counterparty}</td>
              <td className="num">{t("finance.mbps", { n: c.portMbps })}</td>
              <td className="num">{t("finance.mbps", { n: c.commitMbps })}</td>
              <td className="num">{t("finance.perMbps", { rate: c.commitRate })}</td>
              <td className="num">{t("finance.perMbps", { rate: c.burstRate })}</td>
              <td className="num">{p === null ? "—" : t("finance.mbps", { n: p })}</td>
              <td>{t("finance.termRow", { months: c.termMonths, start: c.start, end: c.end })}</td>
              <td>{t("finance.statusRow", { status: contractStatus(t, c, day), late: c.lateDays, outages: c.outageDays.length })}</td>
              {notice && (
                <td>
                  {c.notice !== null ? (
                    t("finance.noticeGiven", { day: c.notice })
                  ) : notice.ids.includes(c.id) ? (
                    <button type="button" onClick={() => notice.give(c.id)}>
                      {t("finance.giveNotice")}
                    </button>
                  ) : null}
                </td>
              )}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function Overview({ data, cash }: { data: FinanceView; cash: number | null }) {
  const t = useT();
  const pnl = [...data.pnl].reverse();
  return (
    <>
      <p className="finance-cash">
        {t("finance.cash")} <strong className={cash !== null && cash < 0 ? "negative" : undefined}>{cash === null ? "—" : t.money(cash)}</strong>
      </p>
      <p className={data.belowZeroDays > 0 ? "finance-warning" : "muted"} role={data.belowZeroDays > 0 ? "alert" : undefined}>
        {t("finance.belowZero", { days: data.belowZeroDays, max: BANKRUPTCY_DAYS, left: BANKRUPTCY_DAYS - data.belowZeroDays })}
      </p>
      <h4>{t("finance.pnl")}</h4>
      <table className="grid" aria-label={t("finance.pnl")}>
        <thead>
          <tr>
            <th>{t("finance.monthCol")}</th>
            <th className="num">{t("finance.revenue")}</th>
            <th className="num">{t("finance.costs")}</th>
            <th className="num">{t("finance.net")}</th>
          </tr>
        </thead>
        <tbody>
          {pnl.map((m) => (
            <tr key={m.month}>
              <td>{monthText(t, m.month)}</td>
              <td className="num">{t.money(m.revenue)}</td>
              <td className="num">{t.money(m.costs)}</td>
              <td className={`num${m.net < 0 ? " negative" : ""}`}>{t.money(m.net)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="muted">{t("finance.pnlNote")}</p>
    </>
  );
}

/** The repay form of one open loan: an amount (the whole balance to start with) and the button. */
function Repay({ loan, client }: { loan: Loan; client: Pick<Client, "repayLoan"> }) {
  const t = useT();
  const [amount, setAmount] = useState(loan.balance);
  const [status, setStatus] = useState<{ text: (t: Translator) => string; error: boolean } | null>(null);
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        try {
          await client.repayLoan(loan.id, amount);
          setStatus({ text: (tr) => tr("finance.repayDone", { id: loan.id, amount }), error: false });
        } catch (err) {
          setStatus({ text: (tr) => errorText(tr, err), error: true });
        }
      }}
    >
      <input type="number" min={1} max={loan.balance} step={1} aria-label={t("finance.repayAmount", { id: loan.id })} value={amount} onChange={(e) => setAmount(Number(e.target.value))} />{" "}
      <button type="submit">{t("finance.repay")}</button>
      {status && (
        <span className={`site-status${status.error ? " error" : ""}`} role="status">
          {" "}
          {status.text(t)}
        </span>
      )}
    </form>
  );
}

function LoansTable({ loans, client }: { loans: Loan[]; client: Pick<Client, "repayLoan"> }) {
  const t = useT();
  if (loans.length === 0) return <p className="muted">{t("finance.noLoans")}</p>;
  return (
    <>
      <table className="grid" aria-label={t("finance.tab.loans")}>
        <thead>
          <tr>
            <th>{t("finance.loan")}</th>
            <th className="num">{t("finance.principal")}</th>
            <th className="num">{t("finance.balance")}</th>
            <th>{t("finance.loanRate")}</th>
            <th>{t("finance.loanDue")}</th>
            <th className="num">{t("finance.interestPaid")}</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {loans.map((l) => (
            <tr key={l.id}>
              <td>{l.id}</td>
              <td className="num">{t.money(l.principal)}</td>
              <td className="num">{t.money(l.balance)}</td>
              <td>{t("finance.loanRatePct", { rate: Math.round(l.rate * 1000) / 10 })}</td>
              <td>{t("finance.dayN", { day: l.due })}</td>
              <td className="num">{t.money(l.interestPaid)}</td>
              <td>{l.repaid === null ? <Repay loan={l} client={client} /> : t("finance.repaid", { day: l.repaid })}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="muted">{t("finance.loanNote")}</p>
    </>
  );
}

/** Finance app: P&L and the bankruptcy count, bills, contracts, the 3-month forecast, loans and the ledger. */
export function Finance({ client, view }: { client: Pick<Client, "financeView" | "repayLoan" | "giveNotice">; view: { day: number; cash: number } | null }) {
  const { data, error, reload } = useLoad(() => client.financeView(), view);
  const t = useT();
  const [tab, setTab] = useState<Tab>("Overview");
  return (
    <div className="finance app-col">
      <div className="app-tabs" role="tablist">
        {TABS.map((x) => (
          <button key={x} type="button" role="tab" aria-selected={x === tab} onClick={() => setTab(x)}>
            {t(TAB_TEXT[x])}
          </button>
        ))}
      </div>
      {error && (
        <p className="app-status error" role="status">
          {error}
        </p>
      )}
      <div className="app-scroll" role="tabpanel" aria-label={t(TAB_TEXT[tab])}>
        {data && tab === "Overview" && <Overview data={data} cash={view?.cash ?? null} />}
        {data && tab === "Bills" && <BillsTable bills={data.bills} />}
        {data && tab === "Contracts" && (
          <ContractsTable
            contracts={data.contracts}
            bills={data.bills}
            day={view?.day ?? 1}
            notice={{ ids: data.noticeable, give: (id) => void client.giveNotice(id).then(reload) }}
          />
        )}
        {data && tab === "Forecast" && (
          <>
            <table className="grid" aria-label={t("finance.tab.forecast")}>
              <thead>
                <tr>
                  <th>{t("finance.monthCol")}</th>
                  <th>{t("finance.paid")}</th>
                  <th className="num">{t("finance.revenue")}</th>
                  <th className="num">{t("finance.costs")}</th>
                  <th className="num">{t("finance.net")}</th>
                  <th className="num">{t("finance.cashAfter")}</th>
                </tr>
              </thead>
              <tbody>
                {data.forecast.map((f) => (
                  <tr key={f.month}>
                    <td>{monthText(t, f.month)}</td>
                    <td>{t("finance.dayN", { day: f.payDay })}</td>
                    <td className="num">{t.money(Math.round(f.revenue))}</td>
                    <td className="num">{t.money(Math.round(f.costs))}</td>
                    <td className={`num${f.net < 0 ? " negative" : ""}`}>{t.money(Math.round(f.net))}</td>
                    <td className={`num${f.cash < 0 ? " negative" : ""}`}>{t.money(Math.round(f.cash))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="muted">{t("finance.forecastNote", { days: MONTH_DAYS })}</p>
          </>
        )}
        {data && tab === "Loans" && <LoansTable loans={data.loans} client={client} />}
        {data && tab === "Ledger" && (
          <table className="grid" aria-label={t("finance.tab.ledger")}>
            <thead>
              <tr>
                <th>{t("finance.day")}</th>
                <th>{t("finance.entry")}</th>
                <th className="num">{t("finance.amount")}</th>
              </tr>
            </thead>
            <tbody>
              {[...data.ledger].reverse().map((e, i) => (
                <tr key={i}>
                  <td>{t("finance.dayN", { day: e.day })}</td>
                  <td>{t.text(e.label)}</td>
                  <td className={`num${e.amount < 0 ? " negative" : ""}`}>{t.money(e.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
