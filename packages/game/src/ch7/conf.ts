/**
 * Chapter 7's reference configuration, in this world's names: the interconnect's addresses, BIRD for our router on
 * it, and vendor-x set commands for the acquired routers. The hints print them; the end-to-end test types them in.
 */
import { formatIp, parsePrefix } from "@bgp-tycoon/net";
import { newAcquisition } from "../acq/generate.ts";
import type { AcqState } from "../acq/types.ts";
import { circuitPorts } from "../city/longhaul.ts";
import { freeSfpPort } from "../ix/story.ts";
import type { GameState } from "../state.ts";
import { loopback } from "../world.ts";

/** The acquired company as the hints need it: the real one, or the seeded one before it is on the network. */
export type AcqLike = Omit<AcqState, "day" | "owned" | "asnReturned">;
export const acqOf = (s: GameState): AcqLike => s.acq ?? newAcquisition(s.seed, s.names);

/** The port of the first acquired router the interconnect lands on: next to its transit port. */
export const ACQ_LH_PORT = "xe-0/0/45";
/** The interconnect's link nets: our router takes the first address, the acquired router the second. */
export const LINK = { ours4: "10.0.30.0", theirs4: "10.0.30.1", len4: 31, ours6: "fd00:30::", theirs6: "fd00:30::1", len6: 127 } as const;

/** The `k`th address of `prefix` (0-based). */
function nth(prefix: string, k: number): string {
  const p = parsePrefix(prefix)!;
  return formatIp(typeof p.addr === "number" ? ((p.addr + k) >>> 0) : p.addr + BigInt(k));
}

/** An acquired router's loopbacks (`k` 0: the first router), from the target's own space as its configuration has them. */
export const acqLoopback = (a: AcqLike, k: number) => ({ v4: nth(a.names.prefix4, k + 1), v6: nth(a.names.prefix6, k + 1) });

/** Our router and port on the interconnect: where the first circuit to the acquired site lands, or a free home port (null: none). */
export function homeEnd(s: GameState): { dev: string; port: string } | null {
  const c = s.city2?.circuits.find((x) => x.route !== "city");
  const a = c ? circuitPorts(s, c).a : null;
  if (a) return { dev: a.dev, port: a.iface };
  const free = freeSfpPort(s);
  return free && { dev: free.dev, port: free.iface };
}

/** Our router `dev`'s loopback: story routers by position, the second city's router the fourth address. */
export function ownLoopback(s: GameState, dev: string) {
  const i = s.names.routers.indexOf(dev);
  return loopback(s.names, i >= 0 ? i + 1 : 4);
}

/** BIRD names of our sessions with the first acquired router across the interconnect. */
export const linkProto = (a: AcqLike): string => `acq_${a.names.site}`;

/** systemd-networkd file for our end of the interconnect. */
export const homeNetwork = (port: string): string => `[Match]\nName=${port}\n\n[Network]\nAddress=${LINK.ours4}/${LINK.len4}\nAddress=${LINK.ours6}/${LINK.len6}`;

/** Our two BGP sessions with the first acquired router over the interconnect, one per family, towards AS `peerAs`. */
export function linkSessions(s: GameState, a: AcqLike, peerAs: number): string {
  const ibgp = peerAs === s.registry.asn;
  const channel = ibgp ? "import all; export all; next hop self;" : "import all; export none;";
  return `protocol bgp ${linkProto(a)} {
  local as ${s.registry.asn};
  neighbor ${LINK.theirs4} as ${peerAs};
  ipv4 { ${channel} };
}

protocol bgp ${linkProto(a)}_6 {
  local as ${s.registry.asn};
  neighbor ${LINK.theirs6} as ${peerAs};
  ipv6 { ${channel} };
}`;
}

/** iBGP from our router `me` to acquired router `k`'s loopback. */
export function ibgpTo(s: GameState, a: AcqLike, me: string, k: number): string {
  return `protocol bgp ibgp_edge${k + 1} {
  local as ${s.registry.asn};
  neighbor ${acqLoopback(a, k).v4} as ${s.registry.asn};
  source address ${ownLoopback(s, me).v4};
  ipv4 { import all; export all; next hop self; };
}`;
}

/**
 * `conf` with `rr client;` in every iBGP session to one of `peers` (our other routers' loopbacks): a router on the
 * interconnect without an upstream of its own reflects the acquired routes to the routers that have one.
 */
export function withRrClients(conf: string, asn: number, peers: readonly string[]): string {
  let out = conf;
  for (const m of [...conf.matchAll(/\bprotocol\s+bgp\s+\w+\s*\{/g)].reverse()) {
    let depth = 0;
    let close = m.index + m[0].length - 1;
    for (; close < conf.length; close++) {
      if (conf[close] === "{") depth++;
      else if (conf[close] === "}" && --depth === 0) break;
    }
    const body = conf.slice(m.index, close);
    const nb = /\bneighbor\s+(\S+)\s+as\s+(\d+)/.exec(body);
    if (!nb || Number(nb[2]) !== asn || !peers.includes(nb[1]!) || /\brr\s+client\b/.test(body)) continue;
    out = `${out.slice(0, close)}${body.endsWith("\n") ? "  " : " "}rr client;${body.endsWith("\n") ? "\n" : " "}${out.slice(close)}`;
  }
  return out;
}

/** The first acquired router's interconnect port, policy and BGP group towards us (step 3). */
export function vxInterconnect(s: GameState, a: AcqLike): string[] {
  const term = (t: string, from: string[]) => [...from.map((f) => `set policy-options policy-statement to-player term ${t} from ${f}`), `set policy-options policy-statement to-player term ${t} then next-hop self`, `set policy-options policy-statement to-player term ${t} then accept`];
  return [
    `set interfaces ${ACQ_LH_PORT} description "interconnect: ${s.names.site}"`,
    `set interfaces ${ACQ_LH_PORT} unit 0 family inet address ${LINK.theirs4}/${LINK.len4}`,
    `set interfaces ${ACQ_LH_PORT} unit 0 family inet6 address ${LINK.theirs6}/${LINK.len6}`,
    ...term("own", [`route-filter ${a.names.prefix4} exact`, `route-filter ${a.names.prefix6} exact`]),
    ...term("customers", ["prefix-list all-customers"]),
    "set policy-options policy-statement to-player then reject",
    "set protocols bgp group player type external",
    `set protocols bgp group player peer-as ${s.registry.asn}`,
    "set protocols bgp group player import from-transit",
    "set protocols bgp group player export to-player",
    `set protocols bgp group player neighbor ${LINK.ours4}`,
    `set protocols bgp group player neighbor ${LINK.ours6}`,
  ];
}

/**
 * Step 4 on acquired router `k`: our AS router-wide, the old AS towards the customers (`private`: their routes do
 * not get it; `no-prepend-global-as`: they do not see ours). The first router also keeps its transit on the old AS
 * and turns its group towards us into iBGP, reflecting the second router's routes to us.
 */
export function vxLocalAs(s: GameState, a: AcqLike, k: number): string[] {
  const old = a.names.asn;
  return [
    `set routing-options autonomous-system ${s.registry.asn}`,
    `set protocols bgp group customers local-as ${old} private no-prepend-global-as`,
    ...(k === 0
      ? [`set protocols bgp group transit local-as ${old}`, "set protocols bgp group player type internal", "delete protocols bgp group player peer-as", `set protocols bgp group player cluster ${acqLoopback(a, 0).v4}`]
      : []),
  ];
}

/** Step 5 on acquired router `k`: OSPF on the interconnect (the first router) and iBGP to our router's loopback. */
export function vxBackbone(s: GameState, a: AcqLike, k: number, home: string): string[] {
  return [
    ...(k === 0 ? [`set protocols ospf area 0.0.0.0 interface ${ACQ_LH_PORT}.0 metric 100`] : []),
    `set protocols bgp group core neighbor ${ownLoopback(s, home).v4} local-address ${acqLoopback(a, k).v4}`,
  ];
}

/** Our OSPF interface line for the interconnect, inside area 0. */
export const homeOspf = (port: string): string => `interface "${port}" { cost 100; };`;

/** `filter announce` with our statics, our signed customers, the acquired prefixes and the acquired customers'. */
export function announceWithAcq(s: GameState, a: AcqLike): string {
  const ours = s.business.customers.filter((c) => c.contract !== null && c.state !== "churned").flatMap((c) => [c.prefix4, c.prefix6]);
  const theirs = [a.names.prefix4, a.names.prefix6, ...a.customers.flatMap((c) => [c.prefix4, c.prefix6])];
  return `filter announce {
  if source = RTS_STATIC then accept;
${[...ours, ...theirs].map((p) => `  if net ~ [ ${p} ] then accept;\n`).join("")}  reject;
}`;
}

/** A block of set commands typed in configuration mode on `dev`, committed. */
export const vxBlock = (dev: string, lines: string[]): string => `# ${dev}: configure\n${lines.join("\n")}\ncommit`;
