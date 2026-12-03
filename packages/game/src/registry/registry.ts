import { tx, type MessageKey, type Params, type Text } from "@bgp-tycoon/i18n";
import { formatPrefix, parsePrefix, prefixCovers, type Af, type Prefix } from "@bgp-tycoon/net";
import { addWorkingDays, streamRand } from "../calendar.ts";

/** Who maintains a registry object: the player, or a customer by id (customer data arrives from provisioning). */
export type Holder = "self" | string;

export interface Allocation {
  prefix: string;
  /** Game day the RIR assigned it; 0 for the opening resources. */
  day: number;
}

export type ApplicationState = "pending" | "info" | "approved";

export interface Application {
  id: string;
  af: Af;
  /** Requested prefix length. */
  len: number;
  justification: string;
  submitted: number;
  /** Working day the RIR answers (approval or a request for more information). */
  dueDay: number;
  state: ApplicationState;
  /** Assigned prefix once approved. */
  prefix: string | null;
}

/** RPKI route origin authorisation. */
export interface Roa {
  prefix: string;
  maxLen: number;
  asn: number;
  holder: Holder;
}

/** IRR route / route6 object. */
export interface RouteObject {
  prefix: string;
  origin: number;
  holder: Holder;
}

export interface AsSet {
  name: string;
  /** Member ASNs (as-sets are not nested in this game). */
  members: number[];
}

export interface RegistryState {
  /** The player's ASN, the origin of its own objects and the head of its as-set. */
  asn: number;
  allocations: Allocation[];
  applications: Application[];
  roas: Roa[];
  routes: RouteObject[];
  /** The player's as-set; upstreams and route servers accept route objects whose origin is in it. */
  asSet: AsSet;
  /** Seeded `rir` stream: answer delays. */
  rng: { state: number };
  nextApp: number;
}

export type Result<T> = { ok: true; value: T } | { ok: false; error: Text };
const fail = (key: MessageKey, params?: Params): { ok: false; error: Text } => ({ ok: false, error: tx(key, params) });

/** RIR allocations to the player come from these: ordinary-looking RIPE-style space, clear of `world/exclusions.ts` and the world pools. */
export const RIR_POOLS: Record<Af, string> = { 4: "45.140.0.0/14", 6: "2a0f:c000::/34" };
/** Allowed request sizes and the "one block" unit of the approval rule (plan decision 6). */
export const RIR_LENS: Record<Af, { min: number; max: number; block: number }> = { 4: { min: 20, max: 24, block: 24 }, 6: { min: 32, max: 48, block: 48 } };
export const MIN_JUSTIFICATION = 40;

const pfx = (s: string): Prefix => parsePrefix(s)!;
const afOfPrefix = (p: Prefix): Af => (typeof p.addr === "number" ? 4 : 6);
const size = (af: Af, len: number): bigint => 1n << BigInt((af === 4 ? 32 : 128) - len);

export function newRegistry(opts: { asn: number; prefixes: string[]; seed: number }): RegistryState {
  return {
    asn: opts.asn,
    allocations: opts.prefixes.map((prefix) => ({ prefix, day: 0 })),
    applications: [],
    roas: opts.prefixes.map((prefix) => ({ prefix, maxLen: pfx(prefix).len, asn: opts.asn, holder: "self" })),
    routes: opts.prefixes.map((prefix) => ({ prefix, origin: opts.asn, holder: "self" })),
    asSet: { name: `AS${opts.asn}:AS-CUSTOMERS`, members: [] },
    rng: { state: (opts.seed ^ 0x52495200) >>> 0 },
    nextApp: 1,
  };
}

/** Addresses the player holds in a family. */
function used(reg: RegistryState, af: Af): bigint {
  return reg.allocations.map((a) => pfx(a.prefix)).filter((p) => afOfPrefix(p) === af).reduce((n, p) => n + size(af, p.len), 0n);
}

/** Approval rule: a justification of at least 40 characters and at most 2 × current use + one block. */
export function wouldApprove(reg: RegistryState, af: Af, len: number, justification: string): boolean {
  return justification.trim().length >= MIN_JUSTIFICATION && size(af, len) <= 2n * used(reg, af) + size(af, RIR_LENS[af].block);
}

function schedule(reg: RegistryState, day: number): number {
  return addWorkingDays(day, 3 + Math.floor(streamRand(reg.rng)() * 3));
}

export function apply(reg: RegistryState, day: number, req: { af: Af; len: number; justification: string }): Result<Application> {
  const l = RIR_LENS[req.af];
  if (req.af !== 4 && req.af !== 6) return fail("error.rir.family");
  if (!Number.isInteger(req.len) || req.len < l.min || req.len > l.max) return fail("error.rir.length", { min: l.min, max: l.max });
  const app: Application = { id: `rir${reg.nextApp++}`, af: req.af, len: req.len, justification: req.justification, submitted: day, dueDay: schedule(reg, day), state: "pending", prefix: null };
  reg.applications.push(app);
  return { ok: true, value: app };
}

/** Answers a request for more information; the RIR reviews again in 3–5 working days. */
export function reply(reg: RegistryState, day: number, id: string, upd: { justification: string; len?: number }): Result<Application> {
  const app = reg.applications.find((a) => a.id === id);
  if (!app) return fail("error.rir.noApplication", { id });
  if (app.state !== "info") return fail("error.rir.notWaiting", { id });
  const len = upd.len ?? app.len;
  const l = RIR_LENS[app.af];
  if (!Number.isInteger(len) || len < l.min || len > l.max) return fail("error.rir.length", { min: l.min, max: l.max });
  app.len = len;
  app.justification = upd.justification;
  app.state = "pending";
  app.dueDay = schedule(reg, day);
  return { ok: true, value: app };
}

/** The first free, aligned block of `len` in the family pool. */
function allocate(reg: RegistryState, af: Af, len: number): string | null {
  const pool = pfx(RIR_POOLS[af]);
  const held = reg.allocations.map((a) => pfx(a.prefix)).filter((p) => afOfPrefix(p) === af);
  const step = size(af, len);
  const start = BigInt(pool.addr);
  for (let a = start; a < start + size(af, pool.len); a += step) {
    const cand: Prefix = { addr: af === 4 ? Number(a) : a, len };
    if (!held.some((h) => prefixCovers(h, cand) || prefixCovers(cand, h))) return formatPrefix(cand);
  }
  return null;
}

export type RirEvent = { kind: "approved"; app: Application } | { kind: "info"; app: Application };

/** Answers every pending application due by `day`, oldest first. */
export function rirMorning(reg: RegistryState, day: number): RirEvent[] {
  const out: RirEvent[] = [];
  for (const app of reg.applications) {
    if (app.state !== "pending" || app.dueDay > day) continue;
    const prefix = wouldApprove(reg, app.af, app.len, app.justification) ? allocate(reg, app.af, app.len) : null;
    if (prefix) {
      app.state = "approved";
      app.prefix = prefix;
      reg.allocations.push({ prefix, day });
      out.push({ kind: "approved", app });
    } else {
      app.state = "info";
      out.push({ kind: "info", app });
    }
  }
  return out;
}

const held = (reg: RegistryState, p: Prefix): boolean => reg.allocations.some((a) => prefixCovers(pfx(a.prefix), p));
const sameKey = (a: string, b: string) => formatPrefix(pfx(a)) === formatPrefix(pfx(b));

function ownPrefix(reg: RegistryState, s: string, holder: Holder): Result<Prefix> {
  const p = parsePrefix(s);
  if (!p) return fail("error.rir.notPrefix", { prefix: s });
  if (holder === "self" && !held(reg, p)) return fail("error.rir.notHeld", { prefix: s });
  return { ok: true, value: p };
}

export function addRoa(reg: RegistryState, roa: Omit<Roa, "holder"> & { holder?: Holder }): Result<Roa> {
  const holder = roa.holder ?? "self";
  const p = ownPrefix(reg, roa.prefix, holder);
  if (!p.ok) return p;
  const bits = afOfPrefix(p.value) === 4 ? 32 : 128;
  if (!Number.isInteger(roa.maxLen) || roa.maxLen < p.value.len || roa.maxLen > bits) return fail("error.rir.maxLength", { min: p.value.len, max: bits });
  if (!Number.isInteger(roa.asn) || roa.asn < 0 || roa.asn > 0xffffffff) return fail("error.rir.badAsn");
  const v: Roa = { prefix: formatPrefix(p.value), maxLen: roa.maxLen, asn: roa.asn, holder };
  if (reg.roas.some((r) => sameKey(r.prefix, v.prefix) && r.maxLen === v.maxLen && r.asn === v.asn)) return fail("error.rir.roaExists");
  reg.roas.push(v);
  return { ok: true, value: v };
}

export function removeRoa(reg: RegistryState, roa: { prefix: string; maxLen: number; asn: number }): boolean {
  const i = reg.roas.findIndex((r) => sameKey(r.prefix, roa.prefix) && r.maxLen === roa.maxLen && r.asn === roa.asn);
  if (i >= 0) reg.roas.splice(i, 1);
  return i >= 0;
}

export function addRoute(reg: RegistryState, obj: Omit<RouteObject, "holder"> & { holder?: Holder }): Result<RouteObject> {
  const holder = obj.holder ?? "self";
  const p = ownPrefix(reg, obj.prefix, holder);
  if (!p.ok) return p;
  if (!Number.isInteger(obj.origin) || obj.origin < 0 || obj.origin > 0xffffffff) return fail("error.rir.badAsn");
  const v: RouteObject = { prefix: formatPrefix(p.value), origin: obj.origin, holder };
  if (reg.routes.some((r) => sameKey(r.prefix, v.prefix) && r.origin === v.origin)) return fail("error.rir.routeExists");
  reg.routes.push(v);
  return { ok: true, value: v };
}

export function removeRoute(reg: RegistryState, obj: { prefix: string; origin: number }): boolean {
  const i = reg.routes.findIndex((r) => sameKey(r.prefix, obj.prefix) && r.origin === obj.origin);
  if (i >= 0) reg.routes.splice(i, 1);
  return i >= 0;
}

export function setAsSetMembers(reg: RegistryState, members: number[]): Result<AsSet> {
  if (members.some((m) => !Number.isInteger(m) || m < 0 || m > 0xffffffff)) return fail("error.rir.badAsn");
  reg.asSet.members = [...new Set(members)].sort((a, b) => a - b);
  return { ok: true, value: reg.asSet };
}

export type RovStatus = "valid" | "invalid" | "notfound";

/** RFC 6811 origin validation against the registry's ROAs. */
export function rov(reg: RegistryState, prefix: string, origin: number): RovStatus {
  const p = pfx(prefix);
  const covering = reg.roas.filter((r) => prefixCovers(pfx(r.prefix), p));
  if (covering.length === 0) return "notfound";
  return covering.some((r) => r.asn === origin && p.len <= r.maxLen) ? "valid" : "invalid";
}

/** ASNs an upstream accepts as origins from the player: its own ASN plus its as-set members. */
export const asSetOrigins = (reg: RegistryState): number[] => [reg.asn, ...reg.asSet.members.filter((m) => m !== reg.asn)];
