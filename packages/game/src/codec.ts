import { STATE_VERSION, type GameState } from "./state.ts";

/**
 * Save format: JSON with each `bigint` (IPv6 addresses) written as `{"$bigint": "<decimal>"}`. A plain string
 * would be ambiguous: file contents are strings too.
 */
export function encodeState(state: GameState): string {
  return JSON.stringify(state, (_, v: unknown) => (typeof v === "bigint" ? { $bigint: v.toString() } : v));
}

export function decodeState(data: string): GameState {
  let parsed: unknown;
  try {
    parsed = JSON.parse(data, (_, v: unknown) => {
      if (v !== null && typeof v === "object" && !Array.isArray(v) && "$bigint" in v && Object.keys(v).length === 1) {
        const big = v.$bigint;
        if (typeof big === "string" && /^-?\d+$/.test(big)) return BigInt(big);
      }
      return v;
    });
  } catch {
    throw new Error("not a bgp-tycoon save");
  }
  const s = parsed as Partial<GameState> | null;
  if (s === null || typeof s !== "object" || typeof s.version !== "number") throw new Error("not a bgp-tycoon save");
  if (s.version !== STATE_VERSION) throw new Error(`save version ${s.version} is not supported (expected ${STATE_VERSION})`);
  if (typeof s.day !== "number" || typeof s.cash !== "number" || !s.world || !Array.isArray(s.mail) || !s.scenario || !Array.isArray(s.ledger)) {
    throw new Error("save is incomplete");
  }
  if (!isObject(s.dc) || !isObject(s.rng) || !Array.isArray(s.tickets) || !Array.isArray(s.orders) || !Array.isArray(s.maintenance) || !isObject(s.monitor)) throw new Error("save is incomplete");
  const problem = worldProblem(s.world) ?? (s.mail.every(isMail) ? null : "a mail message is malformed") ?? dcProblem(s.dc) ?? rngProblem(s.rng) ?? monitorProblem(s.monitor);
  if (problem) throw new Error(`save is damaged: ${problem}`);
  return s as GameState;
}

const isObject = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
const isStrings = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === "string");

function isMail(m: unknown): boolean {
  return isObject(m) && ["id", "thread", "from", "to", "subject", "body"].every((k) => typeof m[k] === "string") && typeof m.day === "number" && typeof m.read === "boolean";
}

/** What is wrong with the world's shape, or null. The engine indexes these fields without further checks. */
function worldProblem(w: unknown): string | null {
  if (!isObject(w)) return "world is not an object";
  const topo = w.topology;
  if (!isObject(topo) || !Array.isArray(topo.devices) || !Array.isArray(topo.links)) return "topology is malformed";
  if (!topo.devices.every((d) => isObject(d) && typeof d.id === "string" && isStrings(d.ifaces))) return "a topology device is malformed";
  const end = (e: unknown): boolean => isObject(e) && typeof e.dev === "string" && typeof e.iface === "string";
  if (!topo.links.every((l) => isObject(l) && end(l.a) && end(l.b) && typeof l.up === "boolean")) return "a topology link is malformed";
  if (!Array.isArray(w.devices) || w.devices.length === 0) return "no player devices";
  for (const d of w.devices) {
    if (!isObject(d) || typeof d.id !== "string" || typeof d.hostname !== "string" || d.persona !== "linux-bird") return "a player device is malformed";
    if (!isObject(d.fs) || !Object.values(d.fs).every((t) => typeof t === "string")) return `device ${d.id} has a malformed file system`;
    if (d.applied !== null && !isObject(d.applied)) return `device ${d.id} has a malformed running config`;
  }
  if (!Array.isArray(w.ai) || !w.ai.every((d) => isObject(d) && typeof d.id === "string" && isObject(d.config))) return "an AI device is malformed";
  return null;
}

const DC_LISTS = ["datacenters", "racks", "devices", "inventory", "panels", "cables", "crossConnects"] as const;

/** Shallow check of the DC state; the DC functions index these lists without further checks. */
function dcProblem(dc: unknown): string | null {
  return isObject(dc) && DC_LISTS.every((k) => Array.isArray(dc[k]) && dc[k].every(isObject)) ? null : "the datacenter state is malformed";
}

function rngProblem(rng: unknown): string | null {
  return isObject(rng) && isObject(rng.remoteHands) && typeof rng.remoteHands.state === "number" ? null : "the remote hands stream is malformed";
}

function monitorProblem(m: unknown): string | null {
  return isObject(m) && Array.isArray(m.samples) && Array.isArray(m.alerts) && isStrings(m.seen) && typeof m.nextAlert === "number" ? null : "the monitor state is malformed";
}
