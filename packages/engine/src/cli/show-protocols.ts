import { bird2 } from "@bgp-tycoon/bird";
import { formatIp, type Af, type Channel, type FilterRef, type Protocol, type World } from "@bgp-tycoon/core";
import type { NetState, SessionState } from "../net/types.ts";

/** The game has no wall clock inside a day; every protocol shows the same "since". */
export const SINCE = "00:00:00";

const PROTO_NAME: Record<Protocol["kind"], string> = { device: "Device", direct: "Direct", static: "Static", ospf: "OSPF", bgp: "BGP", rpki: "RPKI" };

/** The router's applied protocols in config order; null when its config does not compile. */
export function protocolsOf(world: World, router: number): Protocol[] | null {
  const text = world.routers[router]?.configs["bird.conf"] ?? "";
  return bird2.compile({ "bird.conf": text }, { locked: { rpki: false, communities: false } }).config?.protocols ?? null;
}

function channelsOf(p: Protocol): Channel[] {
  if (p.kind === "direct" || p.kind === "bgp") return p.channels;
  if (p.kind === "static" || p.kind === "ospf") return [p.channel];
  return [];
}

function tableOf(p: Protocol): string {
  const chans = channelsOf(p);
  return chans.length === 1 ? `master${chans[0]!.af}` : "---";
}

function filterText(f: FilterRef): string {
  return f.kind === "all" ? "ACCEPT" : f.kind === "none" ? "REJECT" : f.filter.name;
}

interface Row { name: string; proto: string; table: string; state: string; info: string; details: string[] }

function bgpRow(p: Extract<Protocol, { kind: "bgp" }>, s: SessionState | undefined): Row {
  const st = s?.state ?? "Idle";
  const up = st === "Established";
  const state = up ? "up" : s?.info.startsWith("Automatic shutdown") ? "down" : "start";
  const details = [
    `  BGP state:          ${st}`,
    `    Neighbor address: ${formatIp(p.neighbor.addr)}`,
    `    Neighbor AS:      ${p.neighbor.asn}`,
    `    Local AS:         ${p.localAs}`,
  ];
  if (!up && s) details.push(`    Last error:       ${s.info}`);
  for (const c of p.channels) {
    details.push(
      `  Channel ipv${c.af}`,
      `    State:          ${up && s!.families.includes(c.af) ? "UP" : "DOWN"}`,
      `    Table:          master${c.af}`,
      `    Preference:     100`,
      `    Input filter:   ${filterText(c.import)}`,
      `    Output filter:  ${filterText(c.export)}`,
    );
    if (up) details.push(`    Routes:         ${s!.routesImported[c.af]} imported, ${s!.routesExported[c.af]} exported`);
  }
  return { name: p.name, proto: "BGP", table: tableOf(p), state, info: up ? "Established" : `${st.padEnd(12)} ${s?.info ?? ""}`.trimEnd(), details };
}

function otherRow(p: Protocol, net: NetState, router: number): Row {
  const details: string[] = [];
  for (const c of channelsOf(p)) {
    const af: Af = c.af;
    let n = 0;
    for (const entries of net.routers[router]!.tables[af].values()) n += entries.filter((e) => e.route.proto === p.name).length;
    details.push(`  Channel ipv${af}`, `    State:          UP`, `    Table:          master${af}`, `    Routes:         ${n} imported, 0 exported`);
  }
  return { name: p.name, proto: PROTO_NAME[p.kind], table: tableOf(p), state: "up", info: p.kind === "ospf" ? "Running" : "", details };
}

/** `show protocols [all] [name]`. */
export function showProtocols(net: NetState, world: World, router: number, all: boolean, name: string | null): string {
  const protos = protocolsOf(world, router);
  const sessions = net.sessions.filter((s) => s.router === router);
  const rows: Row[] = protos
    ? protos.map((p) => (p.kind === "bgp" ? bgpRow(p, sessions.find((s) => s.proto === p.name)) : otherRow(p, net, router)))
    : sessions.map((s) => ({ name: s.proto, proto: "BGP", table: "---", state: s.state === "Established" ? "up" : "start", info: s.state === "Established" ? "Established" : `${s.state.padEnd(12)} ${s.info}`, details: [] }));
  const shown = name === null ? rows : rows.filter((r) => r.name === name);
  if (name !== null && shown.length === 0) return `syntax error, unexpected ${name}`;
  const w = Math.max(10, ...shown.map((r) => r.name.length));
  const line = (r: Pick<Row, "name" | "proto" | "table" | "state" | "info">, since: string) =>
    `${r.name.padEnd(w)} ${r.proto.padEnd(10)} ${r.table.padEnd(10)} ${r.state.padEnd(6)} ${since.padEnd(13)} ${r.info}`.trimEnd();
  const out = [line({ name: "Name", proto: "Proto", table: "Table", state: "State", info: "Info" }, "Since")];
  for (const r of shown) {
    out.push(line(r, SINCE));
    if (all) out.push(...r.details, "");
  }
  return out.join("\n").trimEnd();
}
