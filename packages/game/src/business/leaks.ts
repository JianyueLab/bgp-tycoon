/**
 * Customer route leaks (spec §8): a customer announces someone else's prefix by mistake. It reaches the player's
 * network only when the player's import filter for that customer is missing; then it hijacks traffic, arrives as
 * a complaint and a security mark, and opens a security ticket resolved once the leak no longer gets in.
 */
import { parsePrefix, prefixEq, type NetState } from "@bgp-tycoon/net";
import { addWorkingDays } from "../calendar.ts";
import { send } from "../mail.ts";
import type { GameState } from "../state.ts";
import { UPSTREAM_A } from "../world.ts";
import { customerOf, refreshCustomer } from "./customers.ts";
import { customerFrom } from "./mails.ts";
import { FOREIGN, unfilteredFamilies } from "./provisioning.ts";
import { adjustReputation, openTicket, REPUTATION, resolveTicket, slaDue } from "./tickets.ts";
import type { Customer } from "./types.ts";

/** Working days until the customer notices and fixes its leak by itself. */
export const LEAK_DAYS = 5;

const NOC_A = `Upstream ${UPSTREAM_A.label} NOC <noc@upstream-${UPSTREAM_A.label.toLowerCase()}.example>`;

/**
 * The customer's router starts announcing a foreign prefix, in a family the player's import policy would accept
 * (IPv4 first); returns whether it did.
 */
export function misannounce(s: GameState, c: Customer): boolean {
  const open = unfilteredFamilies(s, c);
  if (c.state !== "live" || c.misannounce !== null || open.length === 0) return false;
  c.misannounce = FOREIGN[open[0]!];
  refreshCustomer(s, c);
  s.business.securityMarks += 1;
  adjustReputation(s, c, REPUTATION.securityMark);
  const t = openTicket(s, {
    type: "security",
    priority: "high",
    subject: `Route leak: AS${c.asn} announces ${c.misannounce}`,
    body: `${c.name} (AS${c.asn}) announces ${c.misannounce}, which belongs to Upstream ${UPSTREAM_A.label} (AS${UPSTREAM_A.asn}), and your routers accept it. Limit your import filter for the customer to its own prefixes (${c.prefix4}, ${c.prefix6}). Resolved once the leak no longer reaches your routing table.`,
    customer: c,
    dueDay: slaDue(s, "high"),
  });
  send(s, {
    thread: `leak-${t.id}`,
    from: NOC_A,
    subject: `Hijack of our ${c.misannounce} through AS${s.registry.asn}`,
    body: `Hello,

Our customers report that traffic from your network to ${c.misannounce} never reaches us. Your routers send it to
AS${c.asn} (${c.name}), which announces our prefix to you. Please filter your customer's announcements:
accept only the prefixes registered to them.

This has been logged as a security incident against AS${s.registry.asn}.

Upstream ${UPSTREAM_A.label} NOC`,
    action: { kind: "ticket", ticket: t.id },
  });
  return true;
}

/** Whether a player router has the customer's leaked prefix from the customer. */
function leakIn(s: GameState, net: NetState, c: Customer): boolean {
  const p = parsePrefix(c.misannounce!)!;
  return s.world.devices.some((d) => (net.rib.get(d.id) ?? []).some((r) => r.source === "bgp" && r.bgp?.peerAs === c.asn && prefixEq(r.prefix, p)));
}

/** After a network change: security tickets resolve once their leak no longer gets in. */
export function leaksCheck(s: GameState, net: NetState): void {
  for (const t of s.business.tickets) {
    if (t.type !== "security" || t.state === "resolved" || !t.customer) continue;
    const c = customerOf(s, t.customer);
    if (c.misannounce === null || !leakIn(s, net, c)) resolveTicket(s, t, "The leaked prefix no longer reaches your routing table");
  }
}

/** Morning: a customer fixes its leak by itself `LEAK_DAYS` working days after it started. */
export function leaksMorning(s: GameState): void {
  for (const c of s.business.customers) {
    if (c.misannounce === null) continue;
    const t = [...s.business.tickets].reverse().find((x) => x.type === "security" && x.customer === c.id);
    if (t && s.day < addWorkingDays(t.opened, LEAK_DAYS)) continue;
    const leaked = c.misannounce;
    c.misannounce = null;
    refreshCustomer(s, c);
    send(s, { thread: `customer-${c.id}`, from: customerFrom(c), subject: `We announced ${leaked} by mistake`, body: `Apologies: a typo in our router configuration announced ${leaked}, which is not ours. It is fixed now.\n\n${c.name}` });
  }
}
