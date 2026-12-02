import { money } from "../../format.ts";
import type { MonthTotals } from "../../protocol.ts";
import { view } from "../../store.ts";

/** Pixels from the zero line to the largest bar. */
const CHART_HALF_PX = 48;

/** Monthly profit as bars around a zero line: green above, red below; the current month is unfinished. */
function ProfitChart({ months }: { months: MonthTotals[] }) {
  const profits = months.map((m) => m.income + m.expense);
  const scale = Math.max(1, ...profits.map(Math.abs));
  const last = months.length - 1;
  return (
    <div class="profit-chart" role="img" aria-label="Profit per month">
      {months.map((m, i) => {
        const p = profits[i]!;
        const h = Math.round((Math.abs(p) / scale) * CHART_HALF_PX);
        return (
          <div class={i === last ? "month current" : "month"} title={`Month ${m.month}${i === last ? " (so far)" : ""}: income ${money(m.income)}, expenses ${money(m.expense)}, profit ${money(p)}`}>
            <div class="half up">{p > 0 ? <div class="bar-v income" style={{ height: `${h}px` }} /> : null}</div>
            <div class="half down">{p < 0 ? <div class="bar-v expense" style={{ height: `${h}px` }} /> : null}</div>
            <span class="dim">M{m.month}</span>
          </div>
        );
      })}
    </div>
  );
}

/** Last month's bill itemised and the profit of the last twelve months. */
export function Bills() {
  const v = view.value;
  if (!v) return null;
  const { month, complete, entries } = v.bills;
  const income = entries.reduce((n, l) => n + Math.max(0, l.cents), 0);
  const expense = entries.reduce((n, l) => n + Math.min(0, l.cents), 0);
  return (
    <div class="bills">
      <section>
        <h3>
          Month {month}
          {complete ? "" : " so far"}
        </h3>
        {entries.length === 0 ? (
          <p class="dim">Nothing booked.</p>
        ) : (
          <table class="ledger">
            <tbody>
              {entries.map((l) => (
                <tr>
                  <td class="dim">Day {l.day}</td>
                  <td class="dim">{l.category}</td>
                  <td>{l.text}</td>
                  <td class={l.cents < 0 ? "expense" : "income"}>{money(l.cents)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td colSpan={3}>Income</td>
                <td class="income">{money(income)}</td>
              </tr>
              <tr>
                <td colSpan={3}>Expenses</td>
                <td class="expense">{money(expense)}</td>
              </tr>
              <tr>
                <td colSpan={3}>Profit</td>
                <td class={income + expense < 0 ? "expense" : "income"}>{money(income + expense)}</td>
              </tr>
            </tfoot>
          </table>
        )}
      </section>
      <section>
        <h3>Profit, last {v.months.length} months</h3>
        <ProfitChart months={v.months} />
        <p class="dim">Recurring now: {money(v.monthlyProfit)} per month</p>
      </section>
    </div>
  );
}
