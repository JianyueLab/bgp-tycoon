import { useState } from "preact/hooks";
import { formatIp, type IfaceAddr, type Interface, type World } from "@bgp-tycoon/core";
import { ROUTER_RESALE_PERCENT } from "@bgp-tycoon/engine";
import type { View } from "../protocol.ts";
import { recordOrientation, selectedRouter, view, world } from "../store.ts";
import { CircuitList, TransitList } from "./Contracts.tsx";
import { submit } from "./modals/Modal.tsx";
import { asByAsn, playerRouters } from "./quote.ts";
import { Term } from "./Term.tsx";
import { openTab } from "./uiState.ts";

const addr = (a: IfaceAddr | null) => (a ? `${formatIp(a.addr)}/${a.len}` : "");

/** What an interface connects to: the loopback, an IX, or the router (player hostname or AS) at the link's far end. */
function counterpart(w: World, v: View, router: number, i: Interface): string {
  if (i.name === "lo") return "loopback";
  if (i.ix !== null) return w.ixes[i.ix]?.name ?? `IX ${i.ix}`;
  const l = i.link === null ? undefined : w.links[i.link];
  if (!l) return "";
  const far = w.routers[l.a.router === router && l.a.iface === i.name ? l.b.router : l.a.router]!;
  if (far.asn === w.playerAsn) return far.hostname;
  const purpose = v.assets.customers.some((c) => c.link === l.id)
    ? "customer"
    : (v.assets.circuits.find((c) => c.link === l.id)?.purpose ?? "");
  return `AS${far.asn} ${asByAsn(w, far.asn)?.name ?? ""}${purpose && purpose !== "backbone" ? ` (${purpose})` : ""}`;
}

function utilOf(v: View, router: number, i: Interface): number | null {
  // A port without traffic has no load entry.
  if (i.ix !== null) return v.ports.find((p) => p.router === router && p.iface === i.name)?.util ?? 0;
  if (i.link !== null) return v.links.find((l) => l.id === i.link)?.util ?? null;
  return null;
}

function UtilBar({ util }: { util: number }) {
  const pct = Math.round(util * 100);
  return (
    <span class="util" title={`${pct}%`}>
      <span class="bar">
        <span class={util < 0.7 ? "fill" : util < 0.9 ? "fill warm" : "fill hot"} style={{ width: `${Math.min(100, pct)}%` }} />
      </span>{" "}
      {pct}%
    </span>
  );
}

function RouterList({ w }: { w: World }) {
  return (
    <div class="router-panel">
      <p class="dim">Click a router on the map, or pick one:</p>
      <ul class="router-list">
        {playerRouters(w).map((r) => (
          <li>
            <button
              type="button"
              onClick={() => {
                selectedRouter.value = r.id;
                recordOrientation({ kind: "select" });
              }}
            >
              {r.hostname}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function RouterPanel() {
  const w = world.value;
  const v = view.value;
  const id = selectedRouter.value;
  const [confirmSell, setConfirmSell] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (!w || !v) return null;
  const r = id === null ? undefined : w.routers[id];
  if (!r || r.asn !== w.playerAsn) return <RouterList w={w} />;
  const rv = v.assets.routers.find((x) => x.id === r.id);
  const owned = v.assets.routers.length;
  const dc = w.datacenters[r.datacenter]!;
  const sessions = v.sessions.filter((s) => s.router === r.id);
  const sell = async () => {
    const err = await submit({ type: "sellRouter", router: r.id });
    setConfirmSell(null);
    setError(err);
    if (err === null) selectedRouter.value = null;
  };
  return (
    <div class="router-panel">
      <header>
        <h2>{r.hostname}</h2>
        <button type="button" class="close" title="Close" onClick={() => (selectedRouter.value = null)}>
          ×
        </button>
      </header>
      <p>
        {r.model} · {dc.name}, {w.cities[dc.city]!.name}
        {rv ? ` · ports ${rv.portsUsed}/${rv.portsTotal}` : ""}
      </p>
      <div class="router-buttons">
        <button type="button" onClick={() => openTab("config")}>
          Open config
        </button>
        <button type="button" onClick={() => openTab("terminal")}>
          Open terminal
        </button>
        {confirmSell === r.id ? (
          <button type="button" class="danger" onClick={sell}>
            Confirm sell ({ROUTER_RESALE_PERCENT}% refund)
          </button>
        ) : (
          <button type="button" disabled={owned <= 1} title={owned <= 1 ? "You cannot sell your last router" : `Sell ${r.hostname}`} onClick={() => setConfirmSell(r.id)}>
            Sell
          </button>
        )}
      </div>
      {error ? (
        <p class="error" role="alert">
          {error}
        </p>
      ) : null}
      <h3>Interfaces</h3>
      <table class="ifaces">
        <thead>
          <tr>
            <th>Name</th>
            <th>Addresses</th>
            <th>To</th>
            <th>Load</th>
          </tr>
        </thead>
        <tbody>
          {r.interfaces.map((i) => {
            const util = utilOf(v, r.id, i);
            return (
              <tr>
                <td>{i.name}</td>
                <td>
                  {addr(i.v4)}
                  <br />
                  <span class="dim">{addr(i.v6)}</span>
                </td>
                <td>{counterpart(w, v, r.id, i)}</td>
                <td>{util === null ? "" : <UtilBar util={util} />}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <TransitList w={w} v={v} router={r.id} />
      <CircuitList w={w} v={v} router={r.id} />
      <h3>Sessions</h3>
      {sessions.length === 0 ? (
        <p class="dim" data-orient="sessions">
          No BGP sessions configured.
        </p>
      ) : (
        <table class="sessions" data-orient="sessions">
          <thead>
            <tr>
              <th>Protocol</th>
              <th>Peer</th>
              <th>State</th>
              <th>Info</th>
            </tr>
          </thead>
          <tbody>
            {sessions.map((s) => (
              <tr class={s.state === "Established" ? "up" : "down"}>
                <td>{s.proto}</td>
                <td title={s.peerAsn === null ? "No router owns the neighbour address (an IX route server, or nobody)" : undefined}>
                  {s.ibgp && s.peerRouter !== null ? (w.routers[s.peerRouter]?.hostname ?? "") : s.peerAsn !== null ? `AS${s.peerAsn}` : "—"}
                </td>
                <td>{s.state === "Established" ? <Term id="established" /> : s.state}</td>
                <td>{s.info}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
