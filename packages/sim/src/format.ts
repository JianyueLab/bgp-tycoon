import { assertInt, idiv } from "./fixed.ts";
import type { GameState } from "./game/state.ts";

/** Cents as whole dollars, truncated toward zero, with thousands separators: "$12,000", "-$3,250". */
export function formatMoney(cents: number): string {
  const dollars = idiv(assertInt(cents, "formatMoney"), 100);
  const digits = String(Math.abs(dollars));
  let out = digits.slice(0, digits.length % 3 || 3);
  for (let i = out.length; i < digits.length; i += 3) out += `,${digits.slice(i, i + 3)}`;
  return `${dollars < 0 ? "-" : ""}$${out}`;
}

/**
 * A link as a player reads it, from the player's side when they are on it:
 * "transit from Aster Global in Corvel", "peering with Kite Net at IX-Corvel", "customer Vela in Brisk".
 */
export function describeLink(state: GameState, linkId: number): string {
  const w = state.world;
  const l = w.links[linkId];
  if (!l) return `link ${linkId}`;
  const name = (asn: number) => w.ases.find((a) => a.asn === asn)?.name ?? `AS${asn}`;
  const where = l.ix !== null ? `at ${w.ixes[l.ix]?.name ?? `IX ${l.ix}`}` : `in ${w.cities[l.city]?.name ?? `city ${l.city}`}`;
  const P = w.playerAsn;
  if (l.rel === "p2p") {
    if (l.a === P || l.b === P) return `peering with ${name(l.a === P ? l.b : l.a)} ${where}`;
    return `peering between ${name(l.a)} and ${name(l.b)} ${where}`;
  }
  if (l.b === P) return `transit from ${name(l.a)} ${where}`;
  if (l.a === P) return `customer ${name(l.b)} ${where}`;
  return `transit from ${name(l.a)} to ${name(l.b)} ${where}`;
}
