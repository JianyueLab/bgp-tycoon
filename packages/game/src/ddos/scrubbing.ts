/**
 * On-demand scrubbing (M6 Task 5): an upstream sells DDoS protection for a prefix in the player's space from its
 * customer portal. While the order runs, attack traffic towards the prefix that enters through that upstream is
 * cleaned in its network; traffic through the other upstream is not.
 */
import { TextError, tx } from "@bgp-tycoon/i18n";
import { formatPrefix, parsePrefix, prefixContains, prefixCovers, type IpAddr } from "@bgp-tycoon/net";
import { byUpstream } from "../cast.ts";
import { allUpstreams } from "../city/index.ts";
import { send } from "../mail.ts";
import { book } from "../physical.ts";
import type { GameState } from "../state.ts";
import { isCabled } from "../world.ts";
import type { ScrubOrder } from "./types.ts";

/** One order: dollars, charged when ordered. */
export const SCRUB_FEE = 1200;
/** Days an order protects its prefix, the order day included. */
export const SCRUB_DAYS = 7;

/** Whether attack traffic for `dst` entering through upstream `upstream` is scrubbed today. */
export const scrubbed = (s: GameState, upstream: string, dst: IpAddr): boolean =>
  s.ddos.scrubs.some((o) => o.upstream === upstream && s.day >= o.day && s.day <= o.until && prefixContains(parsePrefix(o.prefix)!, dst));

/** IPv4 prefixes that may be protected: the player's own and its live customers'. */
const protectable = (s: GameState): string[] => [s.names.prefix4, ...s.business.customers.filter((c) => c.state === "live").map((c) => c.prefix4)];

/** Records a scrubbing order from today to `until` with the next order number; billing and mail are the caller's. */
export function placeScrub(s: GameState, upstream: string, prefix: string, until: number): ScrubOrder {
  const order: ScrubOrder = { id: `SCR-${String(s.ddos.scrubs.length + 1).padStart(4, "0")}`, upstream, prefix, day: s.day, until };
  s.ddos.scrubs.push(order);
  return order;
}

/** Orders scrubbing of `prefix` from upstream `upstream` (its id) for `SCRUB_DAYS` days; throws when not allowed. */
export function orderScrubbing(s: GameState, upstream: string, prefix: string): ScrubOrder {
  const u = allUpstreams(s).find((x) => x.id === upstream);
  if (!u || !isCabled(s.world, u)) throw new TextError(tx("error.scrub.upstream", { upstream }));
  const p = parsePrefix(prefix.trim());
  if (!p || typeof p.addr !== "number" || !protectable(s).some((x) => prefixCovers(parsePrefix(x)!, p))) throw new TextError(tx("error.scrub.prefix", { prefix: prefix.trim() }));
  const text = formatPrefix(p);
  const running = s.ddos.scrubs.find((o) => o.upstream === upstream && s.day <= o.until && (prefixCovers(parsePrefix(o.prefix)!, p) || prefixCovers(p, parsePrefix(o.prefix)!)));
  if (running) throw new TextError(tx("error.scrub.running", { prefix: running.prefix, until: running.until }));
  const order = placeScrub(s, upstream, text, s.day + SCRUB_DAYS - 1);
  book(s, tx("ledger.scrub", { id: order.id, name: u.name, prefix: text }), -SCRUB_FEE);
  send(s, { thread: `scrub-${order.id}`, subject: tx("mail.scrub.subject", { id: order.id, prefix: text }), ...byUpstream(s, u, "upstreamNoc", tx("mail.scrub.body", { id: order.id, prefix: text, until: order.until, fee: SCRUB_FEE })) });
  return structuredClone(order);
}

export interface ScrubbingView {
  fee: number;
  days: number;
  /** Orders, newest first. */
  orders: ScrubOrder[];
}

export const scrubbingView = (s: GameState): ScrubbingView => ({ fee: SCRUB_FEE, days: SCRUB_DAYS, orders: structuredClone(s.ddos.scrubs).reverse() });
