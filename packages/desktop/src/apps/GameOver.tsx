import type { Client, View } from "../rpc.ts";
import { formatCash } from "../wm/MenuBar.tsx";
import { useLoad } from "./useLoad.ts";
import { useT } from "../i18n.tsx";

/** Shown over the desktop once the company is bankrupt: why, when, and the way out (new game or a save). */
export function GameOver({ client, view, onNewGame, onLoad, onClose }: { client: Pick<Client, "financeView">; view: View; onNewGame: () => void; onLoad: () => void; onClose: () => void }) {
  const t = useT();
  const over = useLoad(() => client.financeView(), view).data?.gameOver;
  return (
    <div className="game-over-backdrop">
      <div className="game-over bevel" role="alertdialog" aria-label="Game over" aria-describedby="game-over-text">
        <h2>Game over</h2>
        <p id="game-over-text">
          {view.company} is bankrupt{over ? ` on day ${over.day}: ${t.text(over.reason)}` : ""}. Cash: {formatCash(view.cash)}.
        </p>
        <p className="muted">The day loop has stopped. You can still look around the desktop, start a new game or load a save.</p>
        <div className="actions">
          <button type="button" onClick={onNewGame}>
            New game
          </button>
          <button type="button" onClick={onLoad}>
            Load a save
          </button>
          <button type="button" onClick={onClose}>
            Look around
          </button>
        </div>
      </div>
    </div>
  );
}
