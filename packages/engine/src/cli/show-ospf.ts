import { formatIp, type World } from "@bgp-tycoon/core";
import type { NetState } from "../net/types.ts";
import { protocolsOf } from "./show-protocols.ts";

/** `show ospf neighbors [name]`: one block per OSPF protocol; down neighbours carry the mismatch reason. */
export function showOspfNeighbors(net: NetState, world: World, router: number, name: string | null): string {
  const rn = net.routers[router]!;
  const protos = [...new Set(rn.ospf.map((n) => n.proto))].filter((p) => name === null || p === name);
  const v3 = new Set((protocolsOf(world, router) ?? []).flatMap((p) => (p.kind === "ospf" && p.version === 3 ? [p.name] : [])));
  if (name !== null && protos.length === 0) return `syntax error, unexpected ${name}`;
  const blocks = protos.map((proto) => {
    const lines = [`${proto}:`, "Router ID   \tPri\t     State     \tDTime\tInterface  Router IP"];
    for (const n of rn.ospf.filter((x) => x.proto === proto)) {
      const peer = world.routers[n.neighborRouter]!.interfaces.find((i) => net.topo.neighbors(router, n.iface).some((l) => l.router === n.neighborRouter && l.iface === i.name));
      // OSPFv3 neighbours are addressed by link-local, OSPFv2 by the interface address.
      const addr = peer ? (v3.has(proto) ? peer.ll6 : (peer.v4?.addr ?? null)) : null;
      const state = `${n.state}/PtP`;
      lines.push(
        `${formatIp({ af: 4, v: n.neighborId }).padEnd(12)}\t${"1".padStart(3)}\t${state.padEnd(15)}\t${"30.000".padStart(6)}\t${n.iface.padEnd(10)} ${addr ? formatIp(addr) : "?"}${n.state === "Down" && n.reason ? `  (${n.reason})` : ""}`,
      );
    }
    return lines.join("\n");
  });
  return blocks.join("\n\n");
}

const dotted = (id: number) => formatIp({ af: 4, v: id });

/**
 * `show ospf state [name]`: per OSPF protocol and area, every router reachable over Full adjacencies of the same
 * OSPF version, nearest first, with its SPF distance and its adjacencies with their costs. Stub networks are not
 * listed (the network state does not keep them per router).
 */
export function showOspfState(net: NetState, router: number, name: string | null): string {
  const own = net.routers[router]!.ospf;
  const protos = [...new Set(own.map((n) => n.proto))].filter((p) => name === null || p === name);
  if (name !== null && protos.length === 0) return `syntax error, unexpected ${name}`;
  const blocks = protos.map((proto) => {
    const mine = own.filter((n) => n.proto === proto);
    const version = mine[0]!.version;
    const lines = [`${proto}:`];
    for (const area of [...new Set(mine.map((n) => n.area))].sort((a, b) => a - b)) {
      const edges = (r: number) => net.routers[r]!.ospf.filter((n) => n.state === "Full" && n.version === version && n.area === area);
      // Dijkstra from this router; the graphs are a handful of routers, so a linear scan for the minimum is enough.
      const dist = new Map<number, number>([[router, 0]]);
      const done: number[] = [];
      while (true) {
        let next: number | null = null;
        for (const [r, d] of dist) if (!done.includes(r) && (next === null || d < dist.get(next)!)) next = r;
        if (next === null) break;
        done.push(next);
        for (const e of edges(next)) {
          const d = dist.get(next)! + e.cost;
          if (d < (dist.get(e.neighborRouter) ?? Infinity)) dist.set(e.neighborRouter, d);
        }
      }
      lines.push("", `area ${dotted(area)}`);
      for (const r of done) {
        lines.push("", `\trouter ${dotted(net.routers[r]!.routerId)}`, `\t\tdistance ${dist.get(r)}`);
        for (const e of edges(r)) lines.push(`\t\trouter ${dotted(e.neighborId)} metric ${e.cost}`);
      }
    }
    return lines.join("\n");
  });
  return blocks.join("\n\n");
}