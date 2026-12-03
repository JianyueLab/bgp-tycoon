/**
 * IPAM app: the player's own record of address space (prefix, purpose, who it is assigned to, status), an import of
 * what the network really uses, and a consistency check of the record against the network.
 */
import { TextError, tx } from "@bgp-tycoon/i18n";
import { comparePrefix, formatPrefix, maskAddr, parseCidr, parsePrefix, prefixContains, prefixCovers, prefixKey, prefixOf, type IpAddr, type NetState, type Prefix } from "@bgp-tycoon/net";
import { playerLan } from "../ix/model.ts";
import type { GameState } from "../state.ts";

export const IPAM_PURPOSES = ["allocation", "loopback", "link", "customer", "ix", "other"] as const;
export type IpamPurpose = (typeof IPAM_PURPOSES)[number];
export const IPAM_STATUSES = ["allocated", "assigned", "reserved", "free"] as const;
export type IpamStatus = (typeof IPAM_STATUSES)[number];

/** The longest "assigned to" text an entry keeps. */
export const IPAM_ASSIGNED_MAX = 80;

export interface IpamEntry {
  /** `P-<n>`. */
  id: string;
  /** Network prefix, normalised (`45.140.3.0/24`, `2a0f:c000:1::/48`). */
  prefix: string;
  purpose: IpamPurpose;
  /** Free text: a router and interface, a customer, an upstream. */
  assignedTo: string;
  status: IpamStatus;
}

/** Stored in `GameState.ipam`. */
export interface IpamState {
  entries: IpamEntry[];
  nextId: number;
}

/** What the player fills in; `id` edits that entry, without it a new one is added. */
export interface IpamInput {
  id?: string;
  prefix: string;
  purpose: IpamPurpose;
  assignedTo: string;
  status: IpamStatus;
}

/**
 * A finding of the consistency check:
 * - `sameAddress`: one address configured on two interfaces (`where`: the interfaces);
 * - `recordedTwice`: two entries for the same prefix (`entries`);
 * - `overlap`: an entry overlaps another one (`where`: the other prefix); RIR allocations and reserved blocks may hold others;
 * - `unused`: assigned, but no interface address or route of the network lies in it (`where`: its "assigned to");
 * - `unrecorded`: the network uses it, no entry covers it (`where`: who uses it);
 * - `outside`: an allocation, loopback or other entry in public space outside every RIR allocation.
 */
export type IpamIssueKind = "sameAddress" | "recordedTwice" | "overlap" | "unused" | "unrecorded" | "outside";

export interface IpamIssue {
  kind: IpamIssueKind;
  prefix: string;
  /** Ids of the entries concerned (none for `sameAddress` and `unrecorded`). */
  entries: string[];
  where: string[];
}

export interface IpamView {
  entries: IpamEntry[];
  issues: IpamIssue[];
}

export const emptyIpam = (): IpamState => ({ entries: [], nextId: 1 });

/** Space nobody allocates: private, shared (CGNAT) and unique local addresses never sit in an RIR allocation. */
const PRIVATE = ["10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "100.64.0.0/10", "fc00::/7"].map((p) => parsePrefix(p)!);
const LINK_LOCAL = parsePrefix("fe80::/10")!;

const pfx = (s: string): Prefix => parsePrefix(s)!;
/** The host prefix of one address: `/32` or `/128`. */
const hostOf = (addr: IpAddr): Prefix => prefixOf(addr, typeof addr === "number" ? 32 : 128);
const netOf = (addr: IpAddr, len: number): Prefix => prefixOf(maskAddr(addr, len), len);

/** Something the network uses, as an import would record it. */
interface Observed {
  prefix: Prefix;
  purpose: IpamPurpose;
  status: IpamStatus;
  /** Who uses it, in the order found. */
  users: string[];
}

/** Everything the network uses: RIR allocations, interface addresses, BGP neighbours off every interface, customer assignments, the IX port. */
function observe(s: GameState, net: NetState): Observed[] {
  const found = new Map<string, Observed>();
  const add = (prefix: Prefix, purpose: IpamPurpose, user: string, status: IpamStatus = "assigned") => {
    const key = prefixKey(prefix);
    const o = found.get(key);
    if (!o) found.set(key, { prefix, purpose, status, users: [user] });
    else if (!o.users.includes(user)) o.users.push(user);
  };
  for (const a of s.registry.allocations) add(pfx(a.prefix), "allocation", s.company, "allocated");
  const lan = [pfx(s.names.ix.lan4), pfx(s.names.ix.lan6)];
  const ifaceNets: Prefix[] = [];
  for (const d of s.world.devices) {
    for (const i of net.ifaceState.get(d.id) ?? []) {
      for (const a of i.addrs) {
        if (prefixContains(LINK_LOCAL, a.addr)) continue;
        const where = `${d.hostname} ${i.name}`;
        if (i.loopback) {
          add(hostOf(a.addr), "loopback", where);
          ifaceNets.push(hostOf(a.addr));
          continue;
        }
        const p = netOf(a.addr, a.len);
        const peers = net.sessions.filter((x) => x.dev === d.id && prefixContains(p, x.peer)).map((x) => `AS${x.peerAs}`);
        add(p, lan.some((l) => prefixCovers(l, p)) ? "ix" : "link", peers.length ? `${where} ↔ ${[...new Set(peers)].join(", ")}` : where);
        ifaceNets.push(p);
      }
    }
  }
  // Neighbours no interface reaches (multihop, or configured on the wrong net): the session still uses the address.
  for (const x of net.sessions) {
    const d = s.world.devices.find((dev) => dev.id === x.dev);
    if (!d || ifaceNets.some((p) => prefixContains(p, x.peer))) continue;
    if ([...found.values()].some((o) => o.purpose === "loopback" && prefixContains(o.prefix, x.peer))) continue;
    add(hostOf(x.peer), "link", `${d.hostname} → AS${x.peerAs} (${x.name})`);
  }
  for (const c of s.business.customers) {
    if (c.state !== "signed" && c.state !== "provisioning" && c.state !== "live") continue;
    add(pfx(c.prefix4), "customer", c.name);
    add(pfx(c.prefix6), "customer", c.name);
    for (const l of [c.link4, c.link6]) {
      const cidr = l && parseCidr(l);
      if (cidr) add(netOf(cidr.addr, cidr.len), "link", c.name);
    }
  }
  const port = s.ix.port;
  if (port) {
    const a = playerLan(s.names, port.host);
    for (const l of [a.v4, a.v6]) {
      const cidr = parseCidr(l)!;
      add(netOf(cidr.addr, cidr.len), "ix", s.names.ix.name);
    }
  }
  return [...found.values()].sort((a, b) => comparePrefix(a.prefix, b.prefix));
}

/** Interface addresses of player devices, each with where it is configured. */
function addresses(s: GameState, net: NetState): { addr: IpAddr; len: number; where: string }[] {
  return s.world.devices.flatMap((d) =>
    (net.ifaceState.get(d.id) ?? []).flatMap((i) => i.addrs.filter((a) => !prefixContains(LINK_LOCAL, a.addr)).map((a) => ({ ...a, where: `${d.hostname} ${i.name}` }))),
  );
}

/** The consistency check: the record against itself, the network and the RIR allocations. */
export function ipamIssues(s: GameState, net: NetState): IpamIssue[] {
  const issues: IpamIssue[] = [];
  const entries = s.ipam.entries.map((e) => ({ e, p: pfx(e.prefix) }));
  const addrs = addresses(s, net);

  const byAddr = new Map<string, { addr: IpAddr; where: string[] }>();
  for (const a of addrs) {
    const key = prefixKey(hostOf(a.addr));
    const hit = byAddr.get(key);
    if (hit) hit.where.push(a.where);
    else byAddr.set(key, { addr: a.addr, where: [a.where] });
  }
  for (const { addr, where } of byAddr.values()) {
    if (where.length > 1) issues.push({ kind: "sameAddress", prefix: formatPrefix(hostOf(addr)), entries: [], where });
  }

  const held = entries.filter((x) => x.e.purpose !== "allocation");
  for (let i = 0; i < held.length; i++) {
    for (let j = i + 1; j < held.length; j++) {
      const a = held[i]!;
      const b = held[j]!;
      if (prefixKey(a.p) === prefixKey(b.p)) issues.push({ kind: "recordedTwice", prefix: a.e.prefix, entries: [a.e.id, b.e.id], where: [] });
      else if (prefixCovers(a.p, b.p) ? a.e.status !== "reserved" : prefixCovers(b.p, a.p) && b.e.status !== "reserved") {
        issues.push({ kind: "overlap", prefix: a.e.prefix, entries: [a.e.id, b.e.id], where: [b.e.prefix] });
      }
    }
  }

  const routes = s.world.devices.flatMap((d) => net.rib.get(d.id) ?? []);
  for (const { e, p } of held) {
    if (e.status !== "assigned") continue;
    const used = addrs.some((a) => prefixContains(p, a.addr)) || routes.some((r) => prefixCovers(p, r.prefix));
    if (!used) issues.push({ kind: "unused", prefix: e.prefix, entries: [e.id], where: e.assignedTo ? [e.assignedTo] : [] });
  }

  const recorded = (o: Observed) => entries.some(({ e, p }) => e.status !== "free" && (o.purpose === "allocation" ? e.purpose === "allocation" : e.purpose !== "allocation") && prefixCovers(p, o.prefix));
  for (const o of observe(s, net)) {
    if (!recorded(o)) issues.push({ kind: "unrecorded", prefix: formatPrefix(o.prefix), entries: [], where: o.users });
  }

  const allocations = s.registry.allocations.map((a) => pfx(a.prefix));
  for (const { e, p } of entries) {
    if (e.purpose !== "allocation" && e.purpose !== "loopback" && e.purpose !== "other") continue;
    if (e.purpose !== "allocation" && PRIVATE.some((x) => prefixCovers(x, p))) continue;
    if (!allocations.some((a) => prefixCovers(a, p))) issues.push({ kind: "outside", prefix: e.prefix, entries: [e.id], where: [] });
  }
  return issues;
}

export function ipamView(s: GameState, net: NetState): IpamView {
  const entries = [...s.ipam.entries].sort((a, b) => comparePrefix(pfx(a.prefix), pfx(b.prefix)) || a.id.localeCompare(b.id));
  return structuredClone({ entries, issues: ipamIssues(s, net) });
}

/** Adds or edits an entry; throws on a malformed prefix, an unknown purpose or status, or an unknown id. */
export function ipamSave(s: GameState, input: IpamInput): IpamEntry {
  const p = parsePrefix(String(input.prefix).trim());
  if (!p) throw new TextError(tx("error.ipam.prefix", { prefix: String(input.prefix) }));
  if (!IPAM_PURPOSES.includes(input.purpose) || !IPAM_STATUSES.includes(input.status)) throw new TextError(tx("error.ipam.field"));
  const fields = { prefix: formatPrefix(p), purpose: input.purpose, assignedTo: String(input.assignedTo).trim().replace(/\s+/g, " ").slice(0, IPAM_ASSIGNED_MAX), status: input.status };
  if (input.id !== undefined) {
    const e = s.ipam.entries.find((x) => x.id === input.id);
    if (!e) throw new TextError(tx("error.ipam.noEntry", { id: input.id }));
    Object.assign(e, fields);
    return { ...e };
  }
  const e: IpamEntry = { id: `P-${s.ipam.nextId++}`, ...fields };
  s.ipam.entries.push(e);
  return { ...e };
}

export function ipamRemove(s: GameState, id: string): void {
  const i = s.ipam.entries.findIndex((x) => x.id === id);
  if (i < 0) throw new TextError(tx("error.ipam.noEntry", { id }));
  s.ipam.entries.splice(i, 1);
}

/** Records what the network uses and no entry has yet (the player's entries are kept as they are); returns how many were added. */
export function ipamImport(s: GameState, net: NetState): number {
  const have = new Set(s.ipam.entries.map((e) => prefixKey(pfx(e.prefix))));
  let added = 0;
  for (const o of observe(s, net)) {
    if (have.has(prefixKey(o.prefix))) continue;
    s.ipam.entries.push({ id: `P-${s.ipam.nextId++}`, prefix: formatPrefix(o.prefix), purpose: o.purpose, assignedTo: o.users.join(", ").slice(0, IPAM_ASSIGNED_MAX), status: o.status });
    have.add(prefixKey(o.prefix));
    added++;
  }
  return added;
}

/** Save check for `GameState.ipam`. */
export function ipamProblem(v: unknown): string | null {
  if (v === null || typeof v !== "object" || Array.isArray(v)) return "the IPAM records are malformed";
  const ipam = v as Record<string, unknown>;
  if (!Array.isArray(ipam.entries) || !Number.isInteger(ipam.nextId) || (ipam.nextId as number) < 1) return "the IPAM records are malformed";
  const ok = (e: unknown) => {
    if (e === null || typeof e !== "object") return false;
    const x = e as Record<string, unknown>;
    return typeof x.id === "string" && typeof x.prefix === "string" && parsePrefix(x.prefix) !== null && IPAM_PURPOSES.includes(x.purpose as IpamPurpose) && IPAM_STATUSES.includes(x.status as IpamStatus) && typeof x.assignedTo === "string";
  };
  if (!ipam.entries.every(ok)) return "an IPAM entry is malformed";
  const ids = (ipam.entries as { id: string }[]).map((e) => e.id);
  if (new Set(ids).size !== ids.length) return "an IPAM entry repeats";
  // New entries are numbered from `nextId`: an id at or past it would be handed out again.
  return ids.every((id) => /^P-\d+$/.test(id) && Number(id.slice(2)) < (ipam.nextId as number)) ? null : "an IPAM id is out of sequence";
}
