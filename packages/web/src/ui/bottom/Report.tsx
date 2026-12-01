/** @jsxImportSource preact */
import { useEffect, useRef } from "preact/hooks";
import { PALETTE } from "../../render/palette.ts";
import { money } from "../../format.ts";
import { view } from "../../store.ts";
import { profitHistory, type ProfitPoint } from "../uiState.ts";

export const CHART_W = 120;
export const CHART_H = 48;
const BAR = 10; // 12 bars × 10 px = 120

export interface Bar {
  x: number;
  y: number;
  h: number;
  positive: boolean;
}

/** Pure: whole-pixel bars for the last 12 months, scaled to the largest |profit|, around a mid baseline. */
export function chartBars(history: readonly ProfitPoint[]): Bar[] {
  const last = history.slice(-12);
  const max = Math.max(1, ...last.map((p) => Math.abs(p.profit)));
  const mid = CHART_H / 2;
  return last.map((p, i) => {
    const h = Math.max(p.profit === 0 ? 0 : 1, Math.round((Math.abs(p.profit) / max) * (mid - 1)));
    const positive = p.profit >= 0;
    return { x: i * BAR + 1, y: positive ? mid - h : mid, h, positive };
  });
}

function Chart({ history }: { history: readonly ProfitPoint[] }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const ctx = ref.current?.getContext("2d");
    if (!ctx) return;
    ctx.fillStyle = PALETTE.black;
    ctx.fillRect(0, 0, CHART_W, CHART_H);
    ctx.fillStyle = PALETTE.greyDark;
    ctx.fillRect(0, CHART_H / 2, CHART_W, 1);
    for (const b of chartBars(history)) {
      ctx.fillStyle = b.positive ? PALETTE.green : PALETTE.red;
      ctx.fillRect(b.x, b.y, BAR - 2, b.h);
    }
  }, [history]);
  return <canvas ref={ref} width={CHART_W} height={CHART_H} style={{ width: `${CHART_W * 2}px`, height: `${CHART_H * 2}px`, imageRendering: "pixelated" }} aria-label="Monthly profit, last 12 months" />;
}

export function Report() {
  const v = view.value;
  if (!v) return null;
  const r = v.lastReport;
  const rows: [string, number][] = r
    ? [
        ["Revenue", r.revenue],
        ["Transit", -r.transit],
        ["IX fees", -r.ixFees],
        ["Rent", -r.rent],
        ["Profit", r.profit],
      ]
    : [];
  return (
    <div class="report" style={{ display: "flex", gap: "16px" }}>
      <table>
        <tbody>
          {r ? (
            rows.map(([k, n]) => (
              <tr key={k}>
                <td>{k}</td>
                <td style={{ textAlign: "right", color: n < 0 ? "var(--c-red)" : "var(--c-text)" }}>{money(n)}</td>
              </tr>
            ))
          ) : (
            <tr>
              <td>No monthly report yet.</td>
            </tr>
          )}
          <tr>
            <td>Net worth</td>
            <td style={{ textAlign: "right" }}>{money(v.netWorth)}</td>
          </tr>
        </tbody>
      </table>
      <Chart history={profitHistory.value} />
    </div>
  );
}
