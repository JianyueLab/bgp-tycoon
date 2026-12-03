import { formatIp, formatPrefix, type Action, type Interface, type Match, type Policy, type PrefixRange, type RunningConfig } from "@bgp-tycoon/net";
import type { BirdConfig } from "../linux/bird/compile.ts";

const range = (r: PrefixRange): string => `${formatPrefix(r.prefix)}{${r.ge},${r.le}}`;

function match(m: Match): string {
  switch (m.kind) {
    case "prefix":
      return `${m.negate ? "!" : ""}net ~ [${m.set.map(range).join(", ")}]`;
    case "asPath":
      return `${m.negate ? "!" : ""}bgp_path ~ [= ${m.pattern.map((t) => (t.kind === "asn" ? t.asn : t.kind === "any" ? "*" : "?")).join(" ")} =]`;
    case "community":
      return `${m.negate ? "!" : ""}bgp_community ~ [${m.values.map(([a, b]) => `(${a},${b})`).join(", ")}]`;
    case "largeCommunity":
      return `${m.negate ? "!" : ""}bgp_large_community ~ [${m.values.map((v) => `(${v.map((n) => n ?? "*").join(",")})`).join(", ")}]`;
    case "source":
      return `source = ${m.source}`;
    case "roa": {
      const origin = m.origin === null ? (m.needsPath ? "" : ", net, bgp_path.last") : `, net, ${m.origin}`;
      return `roa_check(${m.tables.join("|")}${origin}) ${m.negate ? "!~" : "~"} [${m.states.map((s) => `ROA_${s.toUpperCase()}`).join(", ")}]${m.badTable ? ` (runtime error, line ${m.line})` : ""}`;
    }
  }
}

function action(a: Action): string {
  switch (a.kind) {
    case "localPref":
      return `bgp_local_pref = ${a.value}`;
    case "med":
      return `bgp_med = ${a.value}`;
    case "prepend":
      return `prepend ${a.asn} x${a.count}`;
    case "communityAdd":
      return `community add (${a.value[0]},${a.value[1]})`;
    case "communityDelete":
      return `community delete (${a.value[0]},${a.value[1]})`;
    case "largeCommunityAdd":
      return `large community add (${a.value.join(",")})`;
    case "largeCommunityDelete":
      return `large community delete (${a.value.join(",")})`;
  }
}

export function describePolicy(p: Policy): unknown {
  if (p.kind !== "rules") return p.kind;
  return { rules: p.rules.map((r) => ({ match: r.match.map(match), actions: r.actions.map(action), terminal: r.terminal })), default: p.default };
}

export const describeInterfaces = (list: Interface[]): string[] =>
  list.map((i) => `${i.name} ${i.up ? "up" : "down"} mtu ${i.mtu}${i.addrs.map((a) => ` ${formatIp(a.addr)}/${a.len}`).join("")}`);

/** Readable form of a compiled BIRD config for golden files. */
export function describeBird(c: BirdConfig): unknown {
  return { routerId: formatIp(c.routerId), protocols: c.protocols.map((p) => `${p.name} ${p.proto}${p.version ? ` v${p.version}` : ""}`), ...describeRouting(c) };
}

/** Readable form of a whole running config (vendor-x goldens). */
export function describeRunning(c: RunningConfig): unknown {
  return { hostname: c.hostname, routerId: formatIp(c.routerId), interfaces: describeInterfaces(c.interfaces), ...describeRouting(c) };
}

function describeRouting(c: Omit<RunningConfig, "hostname" | "interfaces" | "routerId">) {
  return {
    statics: c.statics.map((s) => `${formatPrefix(s.net)} ${s.via !== null ? `via ${formatIp(s.via)}` : s.blackhole ? "blackhole" : "unreachable"}`),
    ospf: c.ospf.map((o) => ({
      version: o.version,
      areas: o.areas.map((a) => ({ id: formatIp(a.id), ifaces: a.ifaces.map((i) => `${i.name} cost ${i.cost}${i.passive ? " passive" : ""}`) })),
    })),
    bgp: c.bgp && {
      localAs: c.bgp.localAs,
      sessions: c.bgp.sessions.map((s) => ({
        name: s.name,
        peer: `${formatIp(s.peer)} AS${s.peerAs}`,
        source: s.source === null ? null : formatIp(s.source),
        flags: [s.multihop && "multihop", s.rrClient && "rr-client"].filter(Boolean),
        families: s.families.map((f) => ({
          af: f.af,
          import: describePolicy(f.import),
          export: describePolicy(f.export),
          ...(f.nextHopSelf ? { nextHopSelf: true } : {}),
          ...(f.keepFiltered ? { keepFiltered: true } : {}),
          ...(f.limits ? { limits: Object.entries(f.limits).map(([dir, l]) => `${dir} limit ${l.max} action ${l.action}`) } : {}),
        })),
      })),
    },
    originate: c.originate.map(formatPrefix),
    originateOspf: c.originateOspf,
    ...(c.roaTables?.length ? { roaTables: c.roaTables.map((t) => `roa${t.af} table ${t.name}`) } : {}),
    ...(c.rpki?.length ? { rpki: c.rpki.map((r) => `${r.name} ${formatIp(r.remote)} port ${r.port}${r.tables.map((t) => ` roa${t.af}=${t.table}`).join("")}`) } : {}),
  };
}
