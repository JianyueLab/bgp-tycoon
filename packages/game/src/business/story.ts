/**
 * The M3 story (spec §8), after M2: a local hosting company's enquiry, signing, LOA and cabling, its BGP session
 * and filter after checking its IRR data, billing, visibility through an upstream, the first invoice; then open
 * play. An enquiry lost to a bad quote or no answer brings another hosting company the next morning.
 */
import { parsePrefix, prefixEq, type NetState } from "@bgp-tycoon/net";
import { cto, send } from "../mail.ts";
import type { GameState } from "../state.ts";
import { PLAYER, UPSTREAMS } from "../world.ts";
import { customerOf, newCustomer } from "./customers.ts";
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
      from: cto(s),
      subject: "Time to sell: our first customer",
      body: `Two routers, two upstreams, both feeds: we are ready to sell transit.

A local hosting company is about to send us an enquiry. Quote it from the Mail app: port speed, commit, commit
and burst price per Mbps, term and delivery time. The market pays about $8 per Mbps below 100 Mbps, $6 up to
500 Mbps and $4.50 up to 1 Gbps; quote too high and they go elsewhere, too low and we lose money on transit.
Upstream A costs us $1.85 per Mbps on a 600 Mbps commit ($2.50 above it), Upstream B $2.55 ($3.50 above).

Dana`,
    });
    storyEnquiry(s);
    return;
  }
  // Lost before it went live: to a bad quote, no answer, or a delivery so late the customer cancelled.
  if ((b.story === 1 || b.story === 2) && b.storyCustomer) {
    const c = customerOf(s, b.storyCustomer);
    if (c.state !== "churned") return;
    b.story = 1;
    send(s, { thread: "m3", hint: "m3-quote", from: cto(s), subject: `Re: Time to sell: ${c.name} went elsewhere`, body: `We lost ${c.name}. Another hosting company has asked for a quote; let's get this one.\n\nDana` });
    storyEnquiry(s);
  }
}

/** An upstream has the customer's IPv4 prefix from the player. */
function visible(s: GameState, net: NetState, c: Customer): boolean {
  const p = parsePrefix(c.prefix4)!;
  return UPSTREAMS.some((u) => (net.rib.get(u.id) ?? []).some((r) => r.source === "bgp" && r.bgp?.peerAs === PLAYER.asn && prefixEq(r.prefix, p)));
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
      from: cto(s),
      subject: `Re: Time to sell — ${c.name} signed`,
      body: `${c.name} signed. Now deliver before the due day, or we pay a penalty for every working day late:

1. Send the LOA (the button on their mail). The datacenter then lists their circuit as cross-connect
   xc-cust-${c.id}.
2. In DCIM, order that cross-connect onto a free port of patch panel p1 (remote hands). Order an LR optic and a
   patch cable if we have none left.
3. When it is delivered, insert the optic in a free r1 port (eth4 is free) and patch it to that panel port.
4. They will mail their ASN, prefixes and link addresses. Check their route objects in the RIR portal, add
   their ASN to our as-set ${s.registry.asSet.name} so our upstreams accept their prefixes, then configure the
   sessions on r1 with an import filter that accepts only their prefixes. Send them our routes, and announce
   their prefixes to our upstreams.

Dana`,
    });
  }
  if (b.story === 2 && c.state === "live") {
    b.story = 3;
    const shown = visible(s, net, c);
    send(s, {
      thread: "m3",
      ...(!shown && { hint: "m3-visible" }),
      from: cto(s),
      subject: `Re: Time to sell — ${c.name} is live`,
      body: `${c.name}'s sessions are up and billing has started: their first invoice goes out on the first day of next
month. ${shown ? "Their prefixes are visible through our upstreams too." : `But our upstreams do not have their prefixes yet: check our as-set lists AS${c.asn} and that r1 announces ${c.prefix4} and ${c.prefix6} upstream.`}

From now on enquiries, renewals, faults and notices will keep coming: keep an eye on Mail and Tickets.

Dana`,
    });
  }
  if (b.story === 3 && visible(s, net, c)) {
    b.story = 4;
    send(s, { thread: `customer-${c.id}`, from: `${c.name} <noc@${c.name.toLowerCase().replace(/[^a-z]+/g, "")}.example>`, subject: "We are visible worldwide", body: `Looking glasses everywhere show ${c.prefix4} through you now. Great work!\n\n${c.name}` });
  }
  const bill = s.finance.bills.find((x) => x.contract === c.contract);
  if (b.story === 4 && bill) {
    b.story = 5;
    send(s, {
      thread: "m3",
      from: cto(s),
      subject: `Our first invoice: ${bill.id}`,
      body: `We sent ${c.name} invoice ${bill.id} for month ${bill.month}: $${bill.total.toLocaleString("en-US")} (95th percentile ${bill.p95} Mbps against a
${s.finance.contracts.find((k) => k.id === c.contract)!.commitMbps} Mbps commit). Finance has the details, our P&L and the cash forecast.

The sell → provision → bill loop works. Keep it going!

Dana`,
    });
  }
}
