/** @jsxImportSource preact */
import type { JSX } from "preact";
import { useState } from "preact/hooks";
import { act, view, world } from "../../store.ts";
import { lockText } from "../model/customers.ts";
import { policyRows, type PolicyRow } from "../model/peers.ts";
import { roaState } from "../model/routes.ts";
import { S } from "./style.ts";

type Field = "localPref" | "prepend" | "med";
const FIELDS: { key: Field; label: string; min: number; max: number }[] = [
  { key: "localPref", label: "Local-pref", min: 0, max: 1000 },
  { key: "prepend", label: "Prepend", min: 0, max: 10 },
  { key: "med", label: "MED", min: 0, max: 1000 },
];

const ROA_TEXT = { missing: "No ROA for your prefix", published: "ROA published" } as const;

/** Decision 4: per-session local-pref / prepend / MED, ROV toggle and Create ROA. */
export function Policy(): JSX.Element | null {
  const w = world.value;
  const v = view.value;
  const [error, setError] = useState("");
  if (!w || !v) return null;
  const run = (p: Promise<void>) => {
    setError("");
    p.catch((e: Error) => setError(e.message));
  };

  const apply = (row: PolicyRow, field: Field, el: HTMLInputElement) => {
    const n = Number(el.value);
    if (el.value.trim() === "" || !Number.isInteger(n)) {
      el.value = String(row[field]);
      return;
    }
    if (n === row[field]) return;
    run(act({ type: "setSessionPolicy", link: row.link, [field]: n }));
  };

  const rows = policyRows(w, v);
  const roa = roaState(w, v);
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
                <td style={S.td} title={`AS${r.asn} · ${r.rel}`}>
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
      <label style={S.row} title={v.unlocked.rov ? "" : lockText("rov")}>
        <input
          type="checkbox"
          name="rov"
          checked={v.rov}
          disabled={!v.unlocked.rov}
          onChange={(e) => run(act({ type: "setRov", enabled: e.currentTarget.checked }))}
        />
        Route origin validation (drop RPKI-invalid routes)
      </label>
      {!v.unlocked.rov && <p class="lock" style={S.muted}>{lockText("rov")}</p>}
      <div style={S.row}>
        <button type="button" name="roa" style={S.control} disabled={roa !== "missing"} onClick={() => run(act({ type: "createRoa" }))}>
          Create ROA
        </button>
        <span class="roa-status" style={S.muted}>
          {roa === "locked" ? lockText("roa") : ROA_TEXT[roa]}
        </span>
      </div>
      {error && <p class="error" style={S.error}>{error}</p>}
    </div>
  );
}
