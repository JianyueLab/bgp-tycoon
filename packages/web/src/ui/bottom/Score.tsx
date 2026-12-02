import { SCORE_WEIGHTS } from "@bgp-tycoon/engine";
import { view } from "../../store.ts";

/** Pixels of the tallest trend bar (a total of 1000). */
const TREND_PX = 64;

const COMPONENTS: readonly { key: keyof typeof SCORE_WEIGHTS; label: string; text: string }[] = [
  { key: "availability", label: "Availability", text: "Share of customer traffic delivered" },
  { key: "latency", label: "Latency", text: "Ideal over actual latency of delivered traffic" },
  { key: "stability", label: "Stability", text: "Oscillating routes and session flaps" },
  { key: "security", label: "Security", text: "Route leaks and foreign origins you announce" },
  { key: "financial", label: "Financial", text: "Monthly profit, or months of runway" },
];

/** Green from 800, amber from 500, red below. */
const tone = (n: number) => (n >= 800 ? "" : n >= 500 ? " warm" : " hot");

function Bar({ value }: { value: number }) {
  return (
    <span class="bar">
      <span class={`fill${tone(value)}`} style={{ width: `${Math.round(value / 10)}%` }} />
    </span>
  );
}

/** Today's five score components with their weights, and the daily total of the last 30 days. */
export function Score() {
  const v = view.value;
  if (!v) return null;
  const c = v.components;
  return (
    <div class="score-tab">
      <section>
        <h3>Score {Math.round(v.score)}</h3>
        <p class="dim">Mean daily total of the last 30 days.</p>
        {c ? (
          <table class="score-table">
            <tbody>
              {COMPONENTS.map((k) => (
                <tr title={k.text}>
                  <td>{k.label}</td>
                  <td class="dim">×{SCORE_WEIGHTS[k.key]}</td>
                  <td>
                    <Bar value={c[k.key]} />
                  </td>
                  <td>{Math.round(c[k.key])}</td>
                </tr>
              ))}
              <tr>
                <td>Today</td>
                <td />
                <td>
                  <Bar value={c.total} />
                </td>
                <td>{Math.round(c.total)}</td>
              </tr>
            </tbody>
          </table>
        ) : (
          <p class="dim">The components start after the first day.</p>
        )}
      </section>
      <section>
        <h3>Last {v.scoreTrend.length} days</h3>
        <div class="trend" role="img" aria-label="Daily score total">
          {v.scoreTrend.map((t, i) => (
            <div class={`bar-v${tone(t)}`} title={`Day ${v.day - v.scoreTrend.length + i}: ${Math.round(t)}`} style={{ height: `${Math.max(1, Math.round((t / 1000) * TREND_PX))}px` }} />
          ))}
        </div>
      </section>
    </div>
  );
}
