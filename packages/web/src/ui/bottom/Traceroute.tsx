import type { JSX } from "preact";
import { useState } from "preact/hooks";
import { request, world } from "../../store.ts";
import { prefixOptions, tracerouteLines, type TracerouteResult } from "../model/routes.ts";
import { setTutorialFlag } from "../uiState.ts";
import { S } from "../panels/style.ts";

/** Decision 6: forward path from one AS towards a prefix, one monospace line per hop. */
export function Traceroute(): JSX.Element | null {
  const w = world.value;
  const [from, setFrom] = useState<number | null>(null);
  const [prefix, setPrefix] = useState<number | null>(null);
  const [lines, setLines] = useState<string[] | null>(null);
  if (!w) return null;
  const f = from ?? w.playerAsn;
  const p = prefix ?? w.prefixes.find((x) => x.owner !== w.playerAsn)?.id ?? w.prefixes[0]?.id;
  if (p === undefined) return null;

  const run = (e: Event) => {
    e.preventDefault();
    request({ kind: "traceroute", fromAsn: f, prefix: p }).then(
      (r) => {
        setLines(tracerouteLines(w, r as TracerouteResult));
        setTutorialFlag("traceroute", true);
      },
      () => {}, // a worker failure, already shown as a toast
    );
  };

  return (
    <form class="traceroute" style={S.panel} onSubmit={run}>
      <div style={S.row}>
        <select name="from" aria-label="From AS" value={f} onChange={(e) => setFrom(Number(e.currentTarget.value))}>
          {w.ases.map((x) => (
            <option key={x.asn} value={x.asn}>
              AS{x.asn} {x.name}
            </option>
          ))}
        </select>
        <select name="prefix" aria-label="To prefix" value={p} onChange={(e) => setPrefix(Number(e.currentTarget.value))}>
          {prefixOptions(w).map((o) => (
            <option key={o.id} value={o.id}>
              {o.label}
            </option>
          ))}
        </select>
        <button type="submit">
          Trace
        </button>
      </div>
      {lines && <pre style={S.mono}>{lines.join("\n")}</pre>}
    </form>
  );
}
