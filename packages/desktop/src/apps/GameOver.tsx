import type { Client, View } from "../rpc.ts";
import { useLoad } from "./useLoad.ts";
import { useT } from "../i18n.tsx";
import { Icon } from "../wm/icons.tsx";
import { RecordTable } from "./Ending.tsx";

/** Full screen once the company is bankrupt: why, when, the player's record, and the way out (new game or a save). */
export function GameOver({ client, view, onNewGame, onLoad, onClose }: { client: Pick<Client, "financeView" | "boardView">; view: View; onNewGame: () => void; onLoad: () => void; onClose: () => void }) {
  const t = useT();
  const over = useLoad(() => client.financeView(), view).data?.gameOver;
  const stats = useLoad(() => client.boardView(), view).data?.stats;
  return (
    <div className="ending-screen">
      <div className="window focused ending game-over" role="alertdialog" aria-modal="true" aria-label={t("gameOver.title")} aria-describedby="game-over-text">
        <div className="titlebar">
          <Icon name="netos" className="title-icon" />
          <span className="title">{t("ending.titlebar")}</span>
        </div>
        <div className="ending-body">
          <h2>{t("gameOver.title")}</h2>
          <p id="game-over-text">
            {over
              ? t("gameOver.textWhy", { company: view.company, day: over.day, reason: over.reason, cash: view.cash })
              : t("gameOver.text", { company: view.company, cash: view.cash })}
          </p>
          {stats && <RecordTable stats={stats} />}
          <p className="muted">{t("gameOver.hint")}</p>
        </div>
        <div className="message-buttons">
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
