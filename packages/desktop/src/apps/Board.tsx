import { useState } from "react";
import { useT, type Translator } from "../i18n.tsx";
import type { BoardMeeting, CapexRequest, Client } from "../rpc.ts";
import { RecordTable } from "./Ending.tsx";
import { errorText, useLoad } from "./useLoad.ts";

/** One figure of a meeting with the board's rating. */
function Cell({ value, rating }: { value: string; rating: BoardMeeting["ratings"][keyof BoardMeeting["ratings"]] }) {
  const t = useT();
  return <td className={`board-rating rating-${rating}`}>{t("boardApp.cell", { value, rating: t(`board.rating.${rating}`) })}</td>;
}

const pctOf = (v: number | null): string => (v === null ? "—" : `${v}%`);

function Meetings({ meetings }: { meetings: BoardMeeting[] }) {
  const t = useT();
  if (meetings.length === 0) return <p className="muted">{t("boardApp.noMeetings")}</p>;
  return (
    <table className="grid" aria-label={t("boardApp.meetings")}>
      <thead>
        <tr>
          <th>{t("boardApp.day")}</th>
          <th>{t("boardApp.col.growth")}</th>
          <th>{t("boardApp.col.margin")}</th>
          <th>{t("boardApp.col.uptime")}</th>
          <th>{t("boardApp.col.security")}</th>
          <th>{t("boardApp.col.okr")}</th>
          <th>{t("boardApp.col.reputation")}</th>
          <th>{t("boardApp.col.mood")}</th>
        </tr>
      </thead>
      <tbody>
        {meetings.map((m) => (
          <tr key={m.day} className={m.warning ? "warned" : undefined}>
            <td>{t("boardApp.meetingDay", { day: m.day, final: m.final ? "yes" : "no" })}</td>
            <Cell value={pctOf(m.growthPct)} rating={m.ratings.growth} />
            <Cell value={pctOf(m.marginPct)} rating={m.ratings.margin} />
            <Cell value={pctOf(m.uptimePct)} rating={m.ratings.uptime} />
            <Cell value={String(m.securityMarks)} rating={m.ratings.security} />
            <Cell value={m.okrPoints === null ? "—" : String(m.okrPoints)} rating={m.ratings.okr} />
            <Cell value={pctOf(m.reputationPct)} rating={m.ratings.reputation} />
            <td>
              {t("boardApp.moodName", { mood: m.mood })}
              {m.warning && ` · ${t("boardApp.warned")}`}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function requestState(t: Translator, r: CapexRequest, today: number): string {
  const used = r.used === "deal" ? "deal" : r.used !== null ? "yes" : r.expires !== null && today > r.expires ? "expired" : "no";
  return t("boardApp.state", { state: r.state, day: r.answerDay, used, order: r.used ?? "", expires: r.expires ?? 0 });
}

/** Asks the board to approve a purchase above the capex limit. */
function CapexForm({ client }: { client: Pick<Client, "requestCapex"> }) {
  const t = useT();
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  // Kept as a function of the translator, so the message follows a language switch.
  const [status, setStatus] = useState<{ text: (t: Translator) => string; error: boolean } | null>(null);
  return (
    <form
      className="site-form"
      aria-label={t("boardApp.form")}
      onSubmit={async (e) => {
        e.preventDefault();
        try {
          const r = await client.requestCapex(Number(amount), reason);
          setStatus({ text: (tr) => tr("boardApp.sent", { id: r.id, day: r.answerDay }), error: false });
          setAmount("");
          setReason("");
        } catch (err) {
          setStatus({ text: (tr) => errorText(tr, err), error: true });
        }
      }}
    >
      <label>
        {t("boardApp.amount")} <input type="number" min={1} step={1} value={amount} onChange={(e) => setAmount(e.target.value)} />
      </label>
      <label className="wide">
        {t("boardApp.reason")} <input type="text" value={reason} onChange={(e) => setReason(e.target.value)} />
      </label>
      <button type="submit">{t("boardApp.submit")}</button>
      {status && (
        <p className={`site-status${status.error ? " error" : ""}`} role="status">
          {status.text(t)}
        </p>
      )}
    </form>
  );
}

/** Board app (M7): the board's mood and capex limit, its meetings, capex requests and the player's record. */
export function Board({ client, view }: { client: Pick<Client, "boardView" | "requestCapex">; view: { day: number } | null }) {
  const t = useT();
  const { data, error } = useLoad(() => client.boardView(), view);
  return (
    <div className="board app-col">
      {error && (
        <p className="app-status error" role="status">
          {error}
        </p>
      )}
      {data && (
        <div className="app-scroll">
          <h3>{t("boardApp.status")}</h3>
          {data.ending ? (
            <p>{t("boardApp.ended", { day: data.ending.day, kind: data.ending.kind, buyer: data.ending.buyer ?? "", free: data.freePlay ? "yes" : "no" })}</p>
          ) : (
            <>
              <p>{t("boardApp.mood", { mood: data.mood ?? "none" })}</p>
              <p>{t("boardApp.limit", { limit: data.capexLimit === null ? "none" : "amount", amount: data.capexLimit ?? 0 })}</p>
              {data.warning && <p className="board-warning">{t("boardApp.warning")}</p>}
              {data.nextMeeting && <p className="muted">{t("boardApp.next", { day: data.nextMeeting.day, final: data.nextMeeting.final ? "yes" : "no" })}</p>}
            </>
          )}
          <h3>{t("boardApp.meetings")}</h3>
          <Meetings meetings={data.meetings} />
          <h3>{t("boardApp.requests")}</h3>
          {data.capexLimit === null ? <p className="muted">{t("boardApp.noForm")}</p> : <CapexForm client={client} />}
          {data.requests.length === 0 ? (
            <p className="muted">{t("boardApp.noRequests")}</p>
          ) : (
            <table className="grid" aria-label={t("boardApp.requests")}>
              <thead>
                <tr>
                  <th>{t("boardApp.col.request")}</th>
                  <th>{t("boardApp.day")}</th>
                  <th className="num">{t("boardApp.col.amount")}</th>
                  <th>{t("boardApp.col.reason")}</th>
                  <th>{t("boardApp.col.state")}</th>
                </tr>
              </thead>
              <tbody>
                {data.requests.map((r) => (
                  <tr key={r.id}>
                    <td>{r.id}</td>
                    <td>{r.day}</td>
                    <td className="num">{t("ending.value.money", { amount: r.amount })}</td>
                    <td>{typeof r.reason === "string" ? r.reason : t.text(r.reason)}</td>
                    <td>{requestState(t, r, data.stats.day)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <h3>{t("boardApp.record")}</h3>
          <RecordTable stats={data.stats} />
        </div>
      )}
    </div>
  );
}
