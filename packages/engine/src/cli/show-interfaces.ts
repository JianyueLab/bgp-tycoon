import { formatIp, formatPrefix, ipAdd, maxLen, prefixOf, type IfaceAddr, type World } from "@bgp-tycoon/core";
import type { NetState } from "../net/types.ts";

/** Address line; point-to-point subnets (/31, /127) name the opposite end as BIRD does. */
function addrLine(a: IfaceAddr): string {
  const net = prefixOf(a.addr, a.len);
  const scope = a.addr.af === 4 ? "site" : "global";
  if (a.len !== maxLen(a.addr.af) - 1) return `\t${formatIp(a.addr)}/${a.len} (Preferred, scope ${scope})`;
  const opposite = ipAdd(a.addr, net.v === a.addr.v ? 1 : -1);
  return `\t${formatPrefix(net)} (Preferred${a.addr.af === 4 ? `, opposite ${formatIp(opposite)}` : ""}, scope ${scope})`;
}

/** `show interfaces`. */
export function showInterfaces(net: NetState, world: World, router: number): string {
  const lines: string[] = [];
  world.routers[router]!.interfaces.forEach((i, k) => {
    const up = net.topo.up(router, i.name);
    const lo = i.name === "lo";
    lines.push(`${i.name} ${up ? "up" : "down"} (index=${k + 1})`);
    lines.push(`\t${lo ? "MultiAccess" : i.ix !== null ? "MultiAccess Broadcast Multicast" : "PtP Multicast"} AdminUp ${up ? "LinkUp" : "LinkDown"}${lo ? " Loopback Ignored MTU=65536" : " MTU=1500"}`);
    for (const a of [i.v4, i.v6]) if (a) lines.push(addrLine(a));
    if (i.ll6) lines.push(`\t${formatIp(i.ll6)}/64 (scope link)`);
  });
  return lines.join("\n");
}
