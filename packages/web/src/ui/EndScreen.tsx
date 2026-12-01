/** @jsxImportSource preact */
import { money } from "../format.ts";
import { newGame, view } from "../store.ts";
import { profitHistory, restoreUi } from "./uiState.ts";

const backdrop = { position: "fixed", inset: "0", display: "flex", alignItems: "center", justifyContent: "center", background: "rgba(11,14,20,0.85)", zIndex: 30 } as const;
const box = { minWidth: "320px", padding: "16px", background: "var(--c-night)", border: "2px solid var(--c-green)", color: "var(--c-text)" } as const;

export const END_TEXT = { time: "Ten years are up.", bankrupt: "Bankrupt." } as const;

function randomSeed(): string {
  return Math.random().toString(36).slice(2, 10);
}

export function EndScreen() {
  const v = view.value;
  if (!v?.ended) return null;
  const h = profitHistory.value;
  const best = h.length ? Math.max(...h.map((p) => p.profit)) : null;
  return (
    <div class="end-screen" role="dialog" aria-modal="true" style={backdrop}>
      <div style={box}>
        <h2 style={{ margin: "0 0 8px", color: "var(--c-green)" }}>Game over</h2>
        <p class="reason">{v.endReason ? END_TEXT[v.endReason] : "The game has ended."}</p>
        <table>
          <tbody>
            <tr>
              <td>Final net worth</td>
              <td class="net-worth">{money(v.netWorth)}</td>
            </tr>
            <tr>
              <td>Months played</td>
              <td class="months">{h.length}</td>
            </tr>
            <tr>
              <td>Best month</td>
              <td class="best">{best === null ? "—" : money(best)}</td>
            </tr>
          </tbody>
        </table>
        <button
          type="button"
          onClick={() => {
            restoreUi(undefined);
            newGame(randomSeed());
          }}
        >
          New game
        </button>
      </div>
    </div>
  );
}
