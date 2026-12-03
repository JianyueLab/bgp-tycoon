import { useState } from "react";
import { useT, type Translator } from "../i18n.tsx";
import type { Client, ReviewInput, ReviewOption, ReviewView } from "../rpc.ts";
import { errorText, useLoad } from "./useLoad.ts";

export type ReviewClient = Pick<Client, "reviewView" | "submitReview">;

/** The minute of the day of an `HH:MM` time input, or null when it is empty or malformed. */
function minuteOf(text: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(text);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  return h < 24 && min < 60 ? h * 60 + min : null;
}

function Checks({ legend, options, picked, onChange }: { legend: string; options: ReviewOption[]; picked: Set<string>; onChange: (next: Set<string>) => void }) {
  const t = useT();
  return (
    <fieldset className="wide">
      <legend>{legend}</legend>
      {options.map((o) => (
        <label key={o.id} className="wide">
          <input
            type="checkbox"
            checked={picked.has(o.id)}
            onChange={(e) => {
              const next = new Set(picked);
              if (e.target.checked) next.add(o.id);
              else next.delete(o.id);
              onChange(next);
            }}
          />{" "}
          {t.text(o.label)}
        </label>
      ))}
    </fieldset>
  );
}

function Form({ view, client, onSent }: { view: ReviewView; client: ReviewClient; onSent: () => void }) {
  const t = useT();
  const [causes, setCauses] = useState<Set<string>>(new Set());
  const [actions, setActions] = useState<Set<string>>(new Set());
  const [improvements, setImprovements] = useState<Set<string>>(new Set());
  const [times, setTimes] = useState<Record<string, { day: number; time: string }>>(() => Object.fromEntries(view.rows.map((r) => [r.id, { day: view.days.first + 1, time: "" }])));
  const [summary, setSummary] = useState("");
  const [status, setStatus] = useState<{ text: (t: Translator) => string; error: boolean } | null>(null);
  const days = Array.from({ length: view.days.last - view.days.first + 1 }, (_, i) => view.days.first + i);
  return (
    <form
      className="site-form"
      aria-label={t("review.form")}
      onSubmit={async (e) => {
        e.preventDefault();
        const timeline: ReviewInput["timeline"] = {};
        for (const [id, v] of Object.entries(times)) timeline[id] = { day: v.day, minute: minuteOf(v.time) ?? -1 };
        try {
          const r = await client.submitReview({ causes: [...causes], timeline, actions: [...actions], improvements: [...improvements], summary });
          setStatus({ text: (tr) => tr("review.sent", { grade: r.grade, score: r.score }), error: false });
          onSent();
        } catch (err) {
          setStatus({ text: (tr) => errorText(tr, err), error: true });
        }
      }}
    >
      <Checks legend={t("review.cause")} options={view.causes} picked={causes} onChange={setCauses} />
      <fieldset className="wide">
        <legend>{t("review.timeline")}</legend>
        {view.rows.map((r) => (
          <div key={r.id} className="wide">
            {t.text(r.label)}{" "}
            <label>
              {t("review.day")}{" "}
              <select value={times[r.id]!.day} onChange={(e) => setTimes({ ...times, [r.id]: { ...times[r.id]!, day: Number(e.target.value) } })}>
                {days.map((d) => (
                  <option key={d} value={d}>
                    {t("common.day", { day: d })}
                  </option>
                ))}
              </select>
            </label>{" "}
            <label>
              {t("review.time")} <input type="time" value={times[r.id]!.time} onChange={(e) => setTimes({ ...times, [r.id]: { ...times[r.id]!, time: e.target.value } })} />
            </label>
          </div>
        ))}
      </fieldset>
      <Checks legend={t("review.actions")} options={view.actions} picked={actions} onChange={setActions} />
      <Checks legend={t("review.improvements")} options={view.improvements} picked={improvements} onChange={setImprovements} />
      <label className="wide">
        {t("review.summary")}
        <textarea rows={4} value={summary} onChange={(e) => setSummary(e.target.value)} />
      </label>
      <button type="submit">{t("review.send")}</button>
      {status && (
        <p className={`site-status${status.error ? " error" : ""}`} role="status">
          {status.text(t)}
        </p>
      )}
    </form>
  );
}

/** The post-incident review under the CTO's request: the form while it is due, then the grade it got. */
export function ReviewForm({ client, stamp }: { client: ReviewClient; stamp: unknown }) {
  const t = useT();
  const view = useLoad(() => client.reviewView(), stamp);
  const v = view.data;
  if (!v) return null;
  if (v.result) return <p className="muted">{t("review.sent", { grade: v.result.grade, score: v.result.score })}</p>;
  if (!v.open) return <p className="muted">{t("review.notDue")}</p>;
  return <Form view={v} client={client} onSent={view.reload} />;
}
