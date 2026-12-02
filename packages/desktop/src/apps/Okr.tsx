import type { Client, OkrView } from "../rpc.ts";
import { formatCash } from "../wm/MenuBar.tsx";
import { useLoad } from "./useLoad.ts";
import { useT } from "../i18n.tsx";

type Result = NonNullable<OkrView["current"]>["results"][number];

/** Share of the goal reached, 0–100. A missed "at most" objective (value above its limit) shows empty. */
function percent(r: Result): number {
  if (r.done) return 100;
  if (r.goal <= 0 || r.value > r.goal) return 0;
  return Math.max(0, Math.round((r.value / r.goal) * 100));
}

function Objectives({ results, label }: { results: Result[]; label: string }) {
  const t = useT();
  return (
    <ul className="okr-list" aria-label={label}>
      {results.map((r) => (
        <li key={r.template} className={`okr-item${r.done ? " done" : ""}`}>
          <span className="okr-check" aria-hidden="true">
            {r.done ? "✓" : "·"}
          </span>
          <span className="okr-title">{t.text(r.title)}</span>
          <span className="okr-bar" role="progressbar" aria-label={t.text(r.title)} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent(r)}>
            <span style={{ width: `${percent(r)}%` }} />
          </span>
          <span className="okr-value">{t.text(r.progress)}</span>
        </li>
      ))}
    </ul>
  );
}

const hintsText = (n: number) => `${n} reference ${n === 1 ? "hint" : "hints"}`;

/** OKR app (spec §9): this quarter's objectives with live progress, graded quarters, and level-3 hints used. */
export function Okr({ client, view }: { client: Pick<Client, "okrView">; view: { day: number } | null }) {
  const tr = useT();
  const { data, error } = useLoad(() => client.okrView(), view);
  return (
    <div className="okr app-col">
      {error && (
        <p className="app-status error" role="status">
          {error}
        </p>
      )}
      {data && (
        <div className="app-scroll">
          <h3>This quarter</h3>
          {data.current ? (
            <>
              <p className="muted">
                Q{data.current.quarter}, days {data.current.start}–{data.current.end}. Graded on day {data.nextQuarterDay}: three done is an A, two a B, one a C, none a D.
              </p>
              <Objectives results={data.current.results} label={`Q${data.current.quarter} objectives`} />
              <p className="muted">
                {data.current.results.filter((r) => r.done).length} of {data.current.results.length} done. {hintsText(data.current.level3Hints)} used this quarter (no penalty).
              </p>
            </>
          ) : (
            <p>Onboarding: the CTO sets the first objectives on day {data.nextQuarterDay}.</p>
          )}
          <p className="muted">{hintsText(data.level3Total)} used in this game so far.</p>
          <h3>History</h3>
          {data.history.length === 0 ? (
            <p className="muted">No graded quarters yet.</p>
          ) : (
            <table className="grid" aria-label="Graded quarters">
              <thead>
                <tr>
                  <th>Quarter</th>
                  <th>Grade</th>
                  <th>Objectives</th>
                  <th className="num">Budget</th>
                  <th className="num">Reputation</th>
                  <th className="num">Hints</th>
                </tr>
              </thead>
              <tbody>
                {[...data.history].reverse().map((q) => (
                  <tr key={q.quarter}>
                    <td>
                      Q{q.quarter} (days {q.start}–{q.end})
                    </td>
                    <td className={`okr-grade grade-${q.grade}`}>{q.grade}</td>
                    <td className="okr-results">{q.results.map((r) => `${r.done ? "✓" : "✗"} ${tr.text(r.title)}`).join(" · ")}</td>
                    <td className="num">{q.cash === 0 ? "—" : formatCash(q.cash)}</td>
                    <td className="num">{q.reputation === 0 ? "—" : `${q.reputation > 0 ? "+" : "−"}${Math.round(Math.abs(q.reputation) * 100)}`}</td>
                    <td className="num">{q.level3Hints}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </div>
  );
}
