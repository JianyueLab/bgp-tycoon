import type { JSX } from "preact";
import { useEffect, useState } from "preact/hooks";
import { view, world } from "../../store.ts";
import { perform } from "../Toast.tsx";
import { lockText } from "../model/customers.ts";
import { policyRows, type PolicyRow } from "../model/peers.ts";
import { roaState } from "../model/routes.ts";
import { S } from "./style.ts";

type Field = "localPref" | "prepend" | "med";
// Ranges match the sim's setSessionPolicy validation.
const FIELDS: { key: Field; label: string; min: number; max: number }[] = [
  { key: "localPref", label: "Local-pref", min: 0, max: 1000 },
  { key: "prepend", label: "Prepend", min: 0, max: 5 },
  { key: "med", label: "MED", min: 0, max: 1000 },
];

const ROA_TEXT = { missing: "No ROA for your prefix", published: "ROA published" } as const;

/**
 * One session value. The text is local state, synced only when the applied value changes: binding the number
 * straight to `value` let every tick's re-render overwrite what the player was typing.
 */
function PolicyInput({ row, field }: { row: PolicyRow; field: (typeof FIELDS)[number] }) {
  const current = row[field.key];
  const [text, setText] = useState(String(current));
  useEffect(() => setText(String(current)), [current]);
  const apply = () => {
    const n = Number(text);
    if (text.trim() === "" || !Number.isInteger(n)) return setText(String(current));
    if (n === current) return;
    // A refused value would otherwise stay in the box looking applied.
    void perform({ type: "setSessionPolicy", link: row.link, [field.key]: n }).then((ok) => {
      if (!ok) setText(String(current));
    });
  };
  return (
    <input
      type="number"
      name={`${field.key}-${row.link}`}
      aria-label={`${field.label} ${row.name}`}
      min={field.min}
      max={field.max}
      value={text}
      style={S.input}
      onInput={(e) => setText(e.currentTarget.value)}
      onBlur={apply}
      onKeyDown={(e) => {
        if (e.key === "Enter") apply();
      }}
    />
  );
}

/** Decision 4: per-session local-pref / prepend / MED, ROV toggle and Create ROA. */
export function Policy(): JSX.Element | null {
  const w = world.value;
  const v = view.value;
  if (!w || !v) return null;

  const rows = policyRows(w, v);
  const roa = roaState(w, v);
  const rovLock = v.unlocked.rov ? null : lockText("rov");
  return (
    <div class="policy-panel" style={S.panel}>
      {rows.length === 0 ? (
        <p style={S.muted}>No sessions yet.</p>
      ) : (
        <table style={S.table}>
          <thead>
            <tr>
              <th style={S.th}>Session</th>
              {FIELDS.map((f) => (
                <th key={f.key} style={S.th}>
                  {f.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.link}>
                <td style={S.tdWrap} title={`AS${r.asn} · ${r.rel}`}>
                  {r.name} · {r.cityName}
                </td>
                {FIELDS.map((f) => (
                  <td key={f.key} style={S.td}>
                    <PolicyInput row={r} field={f} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <label title={rovLock ?? ""}>
        <input
          type="checkbox"
          name="rov"
          checked={v.rov}
          disabled={rovLock !== null}
          onChange={(e) => void perform({ type: "setRov", enabled: e.currentTarget.checked })}
        />{" "}
        Route origin validation (drop RPKI-invalid routes)
      </label>
      {rovLock && (
        <p class="lock" style={S.muted}>
          {rovLock}
        </p>
      )}
      <div style={S.row}>
        <button type="button" name="roa" disabled={roa !== "missing"} onClick={() => void perform({ type: "createRoa" })}>
          Create ROA
        </button>
        {/* While both are locked behind the same condition, the ROV line above covers the ROA too. */}
        {!(roa === "locked" && lockText("roa") === rovLock) && (
          <span class="roa-status" style={S.muted}>
            {roa === "locked" ? lockText("roa") : ROA_TEXT[roa]}
          </span>
        )}
      </div>
    </div>
  );
}
