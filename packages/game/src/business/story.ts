/**
 * The M3 story (spec §8), after M2: a local hosting company's enquiry, signing, LOA and cabling, its BGP session
 * and filter after checking its IRR data, billing, visibility through an upstream, the first invoice; then open
 * play. An enquiry lost to a bad quote or no answer brings another hosting company the next morning.
 */
import { tx } from "@bgp-tycoon/i18n";
import { parsePrefix, prefixEq, type NetState } from "@bgp-tycoon/net";
import { fromCto, send } from "../mail.ts";
import type { GameState } from "../state.ts";
import { customerOf, newCustomer, xcIdOf } from "./customers.ts";
import { customerFrom } from "./mails.ts";
import { openEnquiry } from "./sales.ts";
import type { Customer } from "./types.ts";

/** The story customer's enquiry: 200 Mbps, delivery in 15 working days, 12 months. */
export const STORY_ENQUIRY = { demandMbps: 200, requestedDays: 15, requestedTermMonths: 12 } as const;

function storyEnquiry(s: GameState): Customer {
  const c = newCustomer(s, "hosting", STORY_ENQUIRY.demandMbps, 0);
  s.business.storyCustomer = c.id;
  openEnquiry(s, c, STORY_ENQUIRY);
  return c;
}

/** Morning: M3 starts the day after M2 ends; a lost story enquiry is replaced by another hosting company's. */
export function storyMorning(s: GameState): void {
  const b = s.business;
  // M2 ends the morning after its maintenance day (step 10); M3 starts the morning after that.
  if (b.story === 0 && s.scenario.step === 10 && s.day >= s.scenario.maintenanceDay! + 2) {
    b.story = 1;
    send(s, {
      thread: "m3",
      hint: "m3-quote",
      subject: tx("mail.m3.start.subject"),
      ...fromCto(
        s,
        tx("mail.m3.start.body", { m100: 8, m500: 6, m1000: 4.5, a: s.names.upstreams[0]!.name, aRate: 1.85, aCommit: 600, aBurst: 2.5, b: s.names.upstreams[1]!.name, bRate: 2.55, bBurst: 3.5 }),
      ),
    });
    storyEnquiry(s);
    return;
  }
  // Lost before it went live: to a bad quote, no answer, or a delivery so late the customer cancelled.
  if ((b.story === 1 || b.story === 2) && b.storyCustomer) {
    const c = customerOf(s, b.storyCustomer);
    if (c.state !== "churned") return;
    b.story = 1;
    send(s, { thread: "m3", hint: "m3-quote", subject: tx("mail.m3.lost.subject", { name: c.name }), ...fromCto(s, tx("mail.m3.lost.body", { name: c.name })) });
    storyEnquiry(s);
  }
}

/** An upstream has the customer's IPv4 prefix from the player. */
function visible(s: GameState, net: NetState, c: Customer): boolean {
  const p = parsePrefix(c.prefix4)!;
  return s.names.upstreams.some((u) => (net.rib.get(u.id) ?? []).some((r) => r.source === "bgp" && r.bgp?.peerAs === s.names.asn && prefixEq(r.prefix, p)));
}

/** After a network change: story steps checked against the simulation and the business state. */
export function storyCheck(s: GameState, net: NetState): void {
  const b = s.business;
  if (b.story === 0 || !b.storyCustomer) return;
  const c = customerOf(s, b.storyCustomer);
  if (b.story === 1 && c.contract !== null) {
    b.story = 2;
    send(s, {
      thread: "m3",
      hint: "m3-deliver",
      subject: tx("mail.m3.signed.subject", { name: c.name }),
      ...fromCto(s, tx("mail.m3.signed.body", { name: c.name, xc: xcIdOf(s.names, c), asSet: s.registry.asSet.name, panel: s.names.panels[0]!, router: s.names.routers[0]! })),
    });
  }
  if (b.story === 2 && c.state === "live") {
    b.story = 3;
    const shown = visible(s, net, c);
    send(s, {
      thread: "m3",
      ...(!shown && { hint: "m3-visible" }),
      subject: tx("mail.m3.live.subject", { name: c.name }),
      ...fromCto(s, tx("mail.m3.live.body", { name: c.name, shown: shown ? "yes" : "no", asn: c.asn, prefix4: c.prefix4, prefix6: c.prefix6, router: s.names.routers[0]! })),
    });
  }
  if (b.story === 3 && visible(s, net, c)) {
    b.story = 4;
    send(s, { thread: `customer-${c.id}`, from: customerFrom(s, c), subject: tx("mail.m3.visible.subject"), body: tx("mail.m3.visible.body", { prefix4: c.prefix4, name: c.name }) });
  }
  const bill = s.finance.bills.find((x) => x.contract === c.contract);
  if (b.story === 4 && bill) {
    b.story = 5;
    send(s, {
      thread: "m3",
      subject: tx("mail.m3.invoice.subject", { bill: bill.id }),
      ...fromCto(
        s,
        tx("mail.m3.invoice.body", { name: c.name, bill: bill.id, month: bill.month, total: bill.total, p95: bill.p95, commit: s.finance.contracts.find((k) => k.id === c.contract)!.commitMbps }),
      ),
    });
  }
}
