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
