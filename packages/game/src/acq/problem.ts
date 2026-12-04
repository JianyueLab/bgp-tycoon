/** Save check of `GameState.acq` (M7 Task 1): its shape, and that the target's routers read back. */
import { parsePrefix } from "@bgp-tycoon/net";
import { vxStateProblem } from "@bgp-tycoon/persona";
import { FINDING_KINDS } from "./types.ts";

const isObject = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
const isPrefix = (v: unknown): boolean => typeof v === "string" && parsePrefix(v) !== null;
const isAsn = (v: unknown): boolean => Number.isInteger(v) && (v as number) > 0 && (v as number) < 2 ** 32;
const isNum = (v: unknown): boolean => typeof v === "number" && Number.isFinite(v);
const strings = (o: Record<string, unknown>, keys: readonly string[]): boolean => keys.every((k) => typeof o[k] === "string" && o[k] !== "");
const isDay = (v: unknown): boolean => v === null || Number.isInteger(v);

/** What is wrong with a saved acquisition target, or null (also when there is none). */
export function acqProblem(a: unknown): string | null {
  if (a === null) return null;
  if (!isObject(a) || !isObject(a.names) || !Array.isArray(a.routers) || !Array.isArray(a.customers) || !isObject(a.upstream) || !Array.isArray(a.months) || !isObject(a.registry) || !Array.isArray(a.flaws)) return "the acquisition target is malformed";
  const n = a.names;
  if (!strings(n, ["name", "short", "domain", "city", "site", "siteCode", "rack", "panel"]) || !isObject(n.dc) || !isAsn(n.asn) || !isPrefix(n.prefix4) || !isPrefix(n.prefix6)) return "the acquisition target's names are malformed";
  for (const r of a.routers) {
    if (!isObject(r) || !strings(r, ["id", "hostname"])) return "an acquired router is malformed";
    const problem = vxStateProblem(r.vx);
    if (problem) return `acquired router ${r.id}: ${problem}`;
  }
  if (a.routers.length !== 2) return "the acquisition target needs two routers";
  const customer = (c: unknown) =>
    isObject(c) && strings(c, ["id", "name", "router", "port", "contract"]) && isAsn(c.asn) && [c.prefix4, c.prefix6, c.link4, c.link6].every(isPrefix) && (c.device === null || typeof c.device === "string") && [c.portMbps, c.commitMbps, c.commitRate, c.burstRate, c.monthsLeft, c.demandMbps, c.overdue].every(isNum);
  if (!a.customers.every(customer)) return "an acquired customer is malformed";
  const u = a.upstream;
  if (!isObject(u.spec) || !strings(u.spec, ["id", "remote", "name", "hostname", "xc"]) || !isAsn(u.spec.asn) || typeof u.contract !== "string" || !isObject(u.quote) || !isNum(u.monthsLeft)) return "the acquisition target's upstream is malformed";
  if (!a.months.every((m) => isObject(m) && [m.ago, m.revenue, m.transit, m.colocation, m.staff, m.other].every(isNum))) return "the acquisition target's financials are malformed";
  const reg = a.registry;
  if (!Array.isArray(reg.roas) || !Array.isArray(reg.routes)) return "the acquisition target's RIR objects are malformed";
  if (!a.flaws.every((f) => isObject(f) && typeof f.id === "string" && (FINDING_KINDS as readonly unknown[]).includes(f.kind) && typeof f.subject === "string" && isNum(f.impact))) return "an acquisition finding is malformed";
  return Number.isInteger(a.day) && isDay(a.owned) && isDay(a.asnReturned) ? null : "the acquisition target's dates are malformed";
}
