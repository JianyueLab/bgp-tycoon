import { useEffect, useRef } from "react";
import { useT } from "../i18n.tsx";
import type { Ending as EndingData, EndingStats } from "../rpc.ts";
import { Icon } from "../wm/icons.tsx";

/** The player's record: the ending screen's summary, the game-over screen's and the Board app's. */
export function RecordTable({ stats }: { stats: EndingStats }) {
  const t = useT();
  const pct = (v: number | null) => (v === null ? t("ending.value.none") : t("ending.value.pct", { pct: v }));
  const rows: [string, string][] = [
    [t("ending.stat.days"), String(stats.day)],
    [t("ending.stat.cash"), t("ending.value.money", { amount: stats.cash })],
    [t("ending.stat.revenue"), t("ending.value.money", { amount: stats.revenue })],
    [t("ending.stat.margin"), pct(stats.marginPct)],
    [t("ending.stat.uptime"), pct(stats.uptimePct)],
    [t("ending.stat.customers"), String(stats.customers)],
    [t("ending.stat.reputation"), pct(stats.reputationPct)],
    [t("ending.stat.grades"), stats.grades.length === 0 ? t("ending.value.none") : stats.grades.join(" ")],
    [t("ending.stat.incidents"), t("ending.value.pair", { a: stats.breaches, b: stats.securityMarks })],
    [t("ending.stat.meetings"), String(stats.meetings)],
  ];
  return (
    <table className="grid record" aria-label={t("ending.stats")}>
      <tbody>
        {rows.map(([label, value]) => (
          <tr key={label}>
            <th scope="row">{label}</th>
            <td className="num">{value}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/**
 * The board's ending, full screen over the desktop: a NetOS message box with what happened and the player's record.
 * The game goes on in free play, or starts over.
 */
export function Ending({ ending, company, onFreePlay, onNewGame }: { ending: EndingData; company: string; onFreePlay: () => void; onNewGame: () => void }) {
  const t = useT();
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => first.current?.focus(), []);
  const title = t("ending.title", { kind: ending.kind });
  return (
    <div className="ending-screen">
      <div className="window focused ending" role="alertdialog" aria-modal="true" aria-label={title} aria-describedby="ending-text">
        <div className="titlebar">
          <Icon name="netos" className="title-icon" />
          <span className="title">{t("ending.titlebar")}</span>
        </div>
        <div className="ending-body">
          <h2>{title}</h2>
          <p id="ending-text">{t(`ending.text.${ending.kind}`, { day: ending.day, company, buyer: ending.buyer ?? "" })}</p>
          <RecordTable stats={ending.stats} />
          <p className="muted">{t("ending.hint")}</p>
        </div>
        <div className="message-buttons">
          <button type="button" ref={first} onClick={onFreePlay}>
            {t("ending.freePlay")}
          </button>
          <button type="button" onClick={onNewGame}>
            {t("ending.newGame")}
          </button>
        </div>
      </div>
    </div>
  );
}
