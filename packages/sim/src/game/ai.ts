import { ACQUIRE_BASE, CHURN_SAT, MAX_NEW_CUSTOMERS_PER_MONTH } from "../balance.ts";
import { idiv } from "../fixed.ts";
import { chance } from "../rng.ts";
import { routesOf, trafficOf, type Engine } from "./engine.ts";
import { asIndex, forwardWith } from "./routing.ts";
import { addLog, type Customer } from "./state.ts";
import { asTrafficOf } from "./traffic.ts";

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Decision 9: permille of non-player prefixes the player forwards to their real owner. */
export function playerReach(e: Engine): number {
  const s = e.state;
  const P = s.world.playerAsn;
  const routes = routesOf(e);
  const index = asIndex(routes);
  let total = 0;
  let ok = 0;
  for (const p of s.world.prefixes) {
    if (p.owner === P) continue;
    total++;
    if (forwardWith(s, routes, index, P, p.id).outcome === "delivered") ok++;
  }
  return total === 0 ? 0 : idiv(ok * 1000, total);
}

/**
 * Monthly: size each customer link to 125% of the customer's current traffic, rounded up to 100 Mbps
 * (minimum 100), and commit to the new capacity. Customers grow with demand instead of congesting.
 */
export function resizeCustomerLinks(e: Engine): void {
  const s = e.state;
  if (s.customers.length === 0) return;
  // Routes are not needed here, but computing them here keeps the "Routing did not settle" log where it always was.
  routesOf(e);
  const asTraffic = asTrafficOf(s);
  let changed = false;
  for (const c of s.customers) {
    const link = s.world.links[c.link];
    const ls = s.links[c.link];
    if (!link || !ls) continue;
    const wanted = idiv((asTraffic[s.world.ases.findIndex((a) => a.asn === c.asn)] ?? 0) * 1250, 1000);
    const capacity = Math.max(100, idiv(wanted + 99, 100) * 100);
    if (link.capacityMbps === capacity && ls.commitMbps === capacity) continue;
    link.capacityMbps = capacity;
    ls.commitMbps = capacity;
    changed = true;
  }
  if (changed) s.demandVersion++;
}

/**
 * Decision 9: each customer's satisfaction moves a quarter of the way to its target.
 * Reads this month's downDays, so it must run before `bill` resets them.
 */
export function updateSatisfaction(e: Engine): void {
  const s = e.state;
  const P = s.world.playerAsn;
  if (s.customers.length === 0) return;
  const reach = playerReach(e);
  const { loads } = trafficOf(e);
  for (const c of s.customers) {
    const links = s.world.links.filter(
      (l) => ((l.a === P && l.b === c.asn) || (l.a === c.asn && l.b === P)) && s.links[l.id]?.status !== "removed",
    );
    let maxUtil = 0;
    for (const l of links) {
      if (s.links[l.id]?.status !== "up" || l.capacityMbps <= 0) continue;
      maxUtil = Math.max(maxUtil, idiv((loads[l.id] ?? 0) * 1000, l.capacityMbps));
    }
    const congestion = Math.max(0, maxUtil - 800) * 2;
    const outage = links.length > 0 && links.every((l) => (s.links[l.id]?.downDays ?? 0) > 0) ? 400 : 0;
    const target = clamp(reach - congestion - outage, 0, 1000);
    c.satisfaction += idiv(target - c.satisfaction, 4);
  }
}

/** Decision 10: unhappy customers leave; their link is marked removed. */
export function churn(e: Engine): void {
  const s = e.state;
  const kept: Customer[] = [];
  for (const c of s.customers) {
    if (c.satisfaction < CHURN_SAT && chance(s.rng.ai, (CHURN_SAT - c.satisfaction) * 2)) {
      const ls = s.links[c.link];
      if (ls) {
        ls.status = "removed";
        ls.downUntil = -1;
      }
      s.blackholed = s.blackholed.filter((asn) => asn !== c.asn);
      s.routingVersion++;
      const name = s.world.ases.find((a) => a.asn === c.asn)?.name ?? `AS${c.asn}`;
      addLog(s, { tick: s.tick, kind: "customer", text: `${name} (AS${c.asn}) cancelled their contract.` });
    } else {
      kept.push(c);
    }
  }
  s.customers = kept;
}

/** Decision 11: AI eyeball/content ASes in the player's footprint may sign up. */
export function acquire(e: Engine): void {
  const s = e.state;
  const P = s.world.playerAsn;
  const me = s.world.ases.find((a) => a.asn === P);
  if (!me) return;
  const reach = playerReach(e);
  const priceFactor = s.playerPrice <= 0 ? 2000 : clamp(idiv(s.marketPrice * 1000, s.playerPrice), 0, 2000);
  const reputation =
    s.customers.length === 0 ? 700 : idiv(s.customers.reduce((sum, c) => sum + c.satisfaction, 0), s.customers.length);
  const permille = idiv(ACQUIRE_BASE * priceFactor * reputation * reach, 1_000_000_000);
  // Same log position as before; playerReach above has already computed the routes, so this does nothing.
  routesOf(e);
  const asTraffic = asTrafficOf(s);
  let signed = 0;
  // world.ases is sorted by asn: ascending order.
  s.world.ases.forEach((a, i) => {
    if (signed >= MAX_NEW_CUSTOMERS_PER_MONTH) return;
    if (a.kind !== "eyeball" && a.kind !== "content") return;
    if (!me.cities.includes(a.home) || s.customers.some((c) => c.asn === a.asn)) return;
    if (!chance(s.rng.ai, permille)) return;
    const capacity = Math.max(100, idiv((asTraffic[i] ?? 0) + 99, 100) * 100);
    const id = s.world.links.length;
    s.world.links.push({ id, a: P, b: a.asn, rel: "p2c", city: a.home, ix: null, capacityMbps: capacity });
    s.links.push({ id, status: "up", downUntil: -1, pricePerMbps: s.playerPrice, commitMbps: capacity, loadSum: 0, downDays: 0 });
    const at = s.customers.findIndex((c) => c.asn > a.asn);
    const customer: Customer = { asn: a.asn, link: id, satisfaction: 700, since: s.tick };
    if (at < 0) s.customers.push(customer);
    else s.customers.splice(at, 0, customer);
    s.routingVersion++;
    signed++;
    const city = s.world.cities[a.home]?.name ?? `city ${a.home}`;
    addLog(s, {
      tick: s.tick,
      kind: "customer",
      text: `${a.name} (AS${a.asn}) signed up for ${capacity} Mbps in ${city}.`,
    });
  });
}
