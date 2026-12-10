import { formatIp, formatPrefix, formatValue, type Action, type FExpr, type FilterProgram, type FSet, type FStmt, type Interface, type Match, type Policy, type PrefixRange, type Range, type RunningConfig } from "@bgp-tycoon/net";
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

const span = (r: Range): string => (r.lo === r.hi ? String(r.lo) : r.lo === 0 && (r.hi === 0xffff || r.hi === 0xffffffff) ? "*" : `${r.lo}..${r.hi}`);

function set(s: FSet): string {
  switch (s.k) {
    case "prefixes":
      return `[${s.ranges.map(range).join(", ")}]`;
    case "mask":
      return `[= ${s.pattern.map((t) => (t.kind === "asn" ? t.asn : t.kind === "any" ? "*" : "?")).join(" ")} =]`;
    case "pairs":
      return `[${s.items.map((p) => `(${p.map(span).join(",")})`).join(", ")}]`;
    case "lcs":
      return `[${s.items.map((p) => `(${p.map(span).join(", ")})`).join(", ")}]`;
    case "ints":
      return `[${s.items.map(span).join(", ")}]`;
    case "enums":
      return `[${s.values.join(", ")}]`;
  }
}

function expr(e: FExpr): string {
  switch (e.k) {
    case "const":
      return e.v.t === "string" ? JSON.stringify(e.v.v) : formatValue(e.v);
    case "var":
      return `$${e.slot}`;
    case "attr":
      return e.a;
    case "method":
      return `${expr(e.e)}.${e.m}`;
    case "cmp":
      return `(${expr(e.a)} ${e.op} ${expr(e.b)})`;
    case "in":
      return `(${expr(e.e)} ${e.negate ? "!~" : "~"} ${set(e.set)})`;
    case "contains":
      return `(${expr(e.item)} ${e.negate ? "!~" : "~"} ${expr(e.list)})`;
    case "and":
    case "or":
      return `(${expr(e.a)} ${e.k === "and" ? "&&" : "||"} ${expr(e.b)})`;
    case "not":
      return `!${expr(e.a)}`;
    case "call":
      return `${e.fn}(${e.args.map(expr).join(", ")})`;
    case "defined":
      return `defined(${expr(e.e)})`;
    case "pair":
      return `(${expr(e.a)}, ${expr(e.b)})`;
    case "lc":
      return `(${expr(e.a)}, ${expr(e.b)}, ${expr(e.c)})`;
    case "roa": {
      const origin = e.origin ? `, net, ${expr(e.origin)}` : e.needsPath ? "" : ", net, bgp_path.last";
      return `roa_check(${e.tables.join("|")}${origin})${e.badTable ? ` (runtime error, line ${e.line})` : ""}`;
    }
  }
}

function stmts(list: FStmt[], indent: string): string[] {
  return list.flatMap((s): string[] => {
    switch (s.k) {
      case "if":
        return [`${indent}if ${expr(s.cond)} then`, ...stmts(s.then, `${indent}  `), ...(s.else.length > 0 ? [`${indent}else`, ...stmts(s.else, `${indent}  `)] : [])];
      case "case":
        return [
          `${indent}case ${expr(s.e)}`,
          ...s.arms.flatMap((a) => [`${indent}  ${set(a.set)}:`, ...stmts(a.body, `${indent}    `)]),
          ...(s.else.length > 0 ? [`${indent}  else:`, ...stmts(s.else, `${indent}    `)] : []),
        ];
      case "accept":
      case "reject":
        return [`${indent}${s.k}`];
      case "let":
        return [`${indent}$${s.slot} = ${expr(s.e)}`];
      case "set":
        return [`${indent}${s.a} = ${expr(s.e)}`];
      case "modify":
        return [`${indent}${"attr" in s.target ? s.target.attr : `$${s.target.slot}`}.${s.op}(${s.set ? set(s.set) : s.arg ? expr(s.arg) : ""})`];
      case "call":
        return [`${indent}${s.fn}(${s.args.map(expr).join(", ")})`];
      case "return":
        return [`${indent}return${s.e ? ` ${expr(s.e)}` : ""}`];
      case "print":
        return [`${indent}${s.flush ? "print" : "printn"} ${s.args.map(expr).join(", ")}`];
    }
  });
}

/** Readable form of a filter program: pseudo-BIRD lines, then its functions. */
export function describeProgram(p: FilterProgram): string[] {
  return [...stmts(p.body, ""), ...Object.entries(p.functions).flatMap(([name, f]) => [`function ${name}/${f.params}:`, ...stmts(f.body, "  ")])];
}

export function describePolicy(p: Policy): unknown {
  if (p.kind === "program") return describeProgram(p.program);
  if (p.kind !== "rules") return p.kind;
  return { rules: p.rules.map((r) => ({ match: r.match.map(match), actions: r.actions.map(action), terminal: r.terminal })), default: p.default };
}

export const describeInterfaces = (list: Interface[]): string[] =>
  list.map(
    (i) =>
      `${i.name} ${i.up ? "up" : "down"} mtu ${i.mtu}${i.addrs.map((a) => ` ${formatIp(a.addr)}/${a.len}`).join("")}${i.vlan ? ` vlan ${i.vlan.parent}:${i.vlan.id}` : ""}${i.bond ? ` bond ${i.bond.mode}` : ""}${i.master ? ` master ${i.master}` : ""}`,
  );

/** Readable form of a compiled BIRD config for golden files. */
export function describeBird(c: BirdConfig): unknown {
  const kernel = (k: BirdConfig["kernel"][4]) => (k === null ? null : describePolicy(k.export));
  return { routerId: formatIp(c.routerId), protocols: c.protocols.map((p) => `${p.name} ${p.proto}${p.version ? ` v${p.version}` : ""}`), device: c.device, kernel: { ipv4: kernel(c.kernel[4]), ipv6: kernel(c.kernel[6]) }, ...describeRouting(c) };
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
      areas: o.areas.map((a) => ({ id: formatIp(a.id), ifaces: a.ifaces.map((i) => `${i.name} cost ${i.cost}${i.priority !== undefined ? ` priority ${i.priority}` : ""}${i.passive ? " passive" : ""}`) })),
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
