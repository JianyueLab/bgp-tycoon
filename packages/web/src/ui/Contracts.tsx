import type { World } from "@bgp-tycoon/core";
import { percentile95, speedLabel, type TransitContract } from "@bgp-tycoon/engine";
import { mbps } from "../format.ts";
import type { View } from "../protocol.ts";
import { asByAsn } from "./quote.ts";
import { Term } from "./Term.tsx";
import { openResize } from "./uiState.ts";

/** "1 Gbps commit / 10G port". */
export const transitTerms = (t: TransitContract): string => `${mbps(t.commitMbps)} commit / ${speedLabel(t.portMbps)} port`;

/** Today's load of a link in its busier direction. */
const loadOf = (v: View, link: number): number => v.links.find((l) => l.id === link)?.mbps ?? 0;

/** Transit contracts (of `router`, or all): terms, today's load, the period's running 95th percentile, and Resize. */
export function TransitList({ w, v, router }: { w: World; v: View; router?: number }) {
  const rows = v.assets.contracts.filter((t) => router === undefined || t.router === router);
  if (rows.length === 0) return null;
  return (
    <table class="contracts transit">
      <thead>
        <tr>
          <th>
            <Term id="transit">Transit</Term>
          </th>
          <th>Terms</th>
          <th>Load</th>
          <th>
            <Term id="p95">95th</Term> so far
          </th>
          <th />
        </tr>
      </thead>
      <tbody>
        {rows.map((t) => (
          <tr>
            <td>
              AS{t.provider} {asByAsn(w, t.provider)?.name ?? ""}
            </td>
            <td>{transitTerms(t)}</td>
            <td>{mbps(Math.round(loadOf(v, t.link)))}</td>
            <td>{mbps(Math.round(percentile95(t.samples)))}</td>
            <td>
              <button type="button" onClick={() => openResize({ kind: "transit", provider: t.provider })}>
                Resize
              </button>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Backbone circuits (touching `router`, or all): ends, speed, load, and Resize. */
export function CircuitList({ w, v, router }: { w: World; v: View; router?: number }) {
  const rows = v.assets.circuits.filter((c) => {
    const l = w.links[c.link];
    return c.purpose === "backbone" && l && (router === undefined || l.a.router === router || l.b.router === router);
  });
  if (rows.length === 0) return null;
  return (
    <table class="contracts circuits">
      <thead>
        <tr>
          <th>Circuit</th>
          <th>Speed</th>
          <th>Load</th>
          <th />
        </tr>
      </thead>
      <tbody>
        {rows.map((c) => {
          const l = w.links[c.link]!;
          return (
            <tr>
              <td>
                {w.routers[l.a.router]!.hostname} – {w.routers[l.b.router]!.hostname} <span class="dim">({c.kind})</span>
              </td>
              <td>{speedLabel(c.mbps)}</td>
              <td>{mbps(Math.round(loadOf(v, c.link)))}</td>
              <td>
                <button type="button" onClick={() => openResize({ kind: "circuit", link: c.link })}>
                  Resize
                </button>
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
