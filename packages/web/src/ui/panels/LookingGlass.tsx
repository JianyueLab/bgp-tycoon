import type { Route } from "@bgp-tycoon/sim";
import type { JSX } from "preact";
import { useEffect, useState } from "preact/hooks";
import { request, view, world } from "../../store.ts";
import { prefixOptions, routeRows, type RouteRow } from "../model/routes.ts";
import { setTutorialFlag } from "../uiState.ts";
import { S } from "./style.ts";

/** Decision 5: candidate routes of one AS for one prefix, best first. */
export function LookingGlass(): JSX.Element | null {
  const w = world.value;
  const routingVersion = view.value?.routingVersion;
  const [asn, setAsn] = useState<number | null>(null);
  const [prefix, setPrefix] = useState<number | null>(null);
  const [rows, setRows] = useState<RouteRow[] | null>(null);
  const a = asn ?? w?.playerAsn ?? null;
  const p = prefix ?? w?.prefixes.find((x) => x.owner !== w.playerAsn)?.id ?? w?.prefixes[0]?.id ?? null;

  useEffect(() => {
    if (!w || a === null || p === null) return;
    let live = true;
    request({ kind: "lookingGlass", asn: a, prefix: p }).then(
      (r) => {
        if (!live) return;
        setRows(routeRows(w, r as Route[]));
        if (a === w.playerAsn) setTutorialFlag("lookingGlassOwn", true);
      },
      () => {}, // a worker failure, already shown as a toast
    );
    return () => {
      live = false;
    };
  }, [w, a, p, routingVersion]);

  if (!w || a === null || p === null) return null;
  return (
    <div class="looking-glass" style={S.panel}>
      <div style={S.row}>
        <select name="asn" aria-label="AS" value={a} onChange={(e) => setAsn(Number(e.currentTarget.value))}>
          {w.ases.map((x) => (
            <option key={x.asn} value={x.asn}>
              AS{x.asn} {x.name}
            </option>
          ))}
        </select>
        <select name="prefix" aria-label="Prefix" value={p} onChange={(e) => setPrefix(Number(e.currentTarget.value))}>
          {prefixOptions(w).map((o) => (
            <option key={o.id} value={o.id}>
              {o.label}
            </option>
          ))}
        </select>
      </div>
      {rows === null ? null : rows.length === 0 ? (
        <p style={S.muted}>No route.</p>
      ) : (
        <table style={S.table}>
          <thead>
            <tr>
              {/* Mark and rank share a column, and path and next hop wrap, so eight fields fit 360 px. */}
              {["#", "AS path", "Next hop", "LP", "MED", "Rel", "RPKI"].map((h) => (
                <th key={h} style={S.th}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.rank} class={r.best ? "best" : ""}>
                <td style={S.td}>
                  {r.mark}
                  {r.rank}
                </td>
                <td style={S.tdWrap} title={r.pathTitle}>
                  {r.pathText}
                </td>
                <td style={S.tdWrap}>{r.nextHopCity}</td>
                <td style={S.td}>{r.localPref}</td>
                <td style={S.td}>{r.med}</td>
                <td style={S.td}>{r.rel}</td>
                <td style={{ ...S.td, color: r.rpki === "invalid" ? "var(--c-red)" : r.rpki === "valid" ? "var(--c-green)" : "var(--c-grey)" }}>
                  {r.rpki}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
