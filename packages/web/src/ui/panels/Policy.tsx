import type { JSX } from "preact";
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

/** Decision 4: per-session local-pref / prepend / MED, ROV toggle and Create ROA. */
export function Policy(): JSX.Element | null {
  const w = world.value;
  const v = view.value;
  if (!w || !v) return null;

  const apply = (row: PolicyRow, field: Field, el: HTMLInputElement) => {
    const n = Number(el.value);
    if (el.value.trim() === "" || !Number.isInteger(n)) {
      el.value = String(row[field]);
      return;
    }
    if (n === row[field]) return;
    // A refused value would otherwise stay in the box looking applied.
    void perform({ type: "setSessionPolicy", link: row.link, [field]: n }).then((ok) => {
      if (!ok) el.value = String(row[field]);
    });
  };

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
                    <input
                      type="number"
                      name={`${f.key}-${r.link}`}
                      aria-label={`${f.label} ${r.name}`}
                      min={f.min}
                      max={f.max}
                      value={r[f.key]}
                      style={S.input}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") apply(r, f.key, e.currentTarget);
                      }}
                    />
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
