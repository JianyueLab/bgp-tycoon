import type { Client, View } from "../rpc.ts";
import { useLoad } from "./useLoad.ts";
import { useT } from "../i18n.tsx";

/** Shown over the desktop once the company is bankrupt: why, when, and the way out (new game or a save). */
export function GameOver({ client, view, onNewGame, onLoad, onClose }: { client: Pick<Client, "financeView">; view: View; onNewGame: () => void; onLoad: () => void; onClose: () => void }) {
  const t = useT();
  const over = useLoad(() => client.financeView(), view).data?.gameOver;
  return (
    <div className="game-over-backdrop">
      <div className="game-over bevel" role="alertdialog" aria-label={t("gameOver.title")} aria-describedby="game-over-text">
        <h2>{t("gameOver.title")}</h2>
        <p id="game-over-text">
          {over
            ? t("gameOver.textWhy", { company: view.company, day: over.day, reason: over.reason, cash: view.cash })
            : t("gameOver.text", { company: view.company, cash: view.cash })}
        </p>
        <p className="muted">{t("gameOver.hint")}</p>
        <div className="actions">
          <button type="button" onClick={onNewGame}>
            {t("gameOver.newGame")}
          </button>
          <button type="button" onClick={onLoad}>
            {t("gameOver.load")}
          </button>
          <button type="button" onClick={onClose}>
            {t("gameOver.lookAround")}
          </button>
        </div>
      </div>
    </div>
  );
}
