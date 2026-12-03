/** M3 story mail (game `business/story.ts`). */
export const m3Mail = {
  "mail.m3.start.subject": "Time to sell: our first customer",
  "mail.m3.start.body": `Two routers, two upstreams, both feeds: we are ready to sell transit.

A local hosting company is about to send us an enquiry. Quote it from the Mail app: port speed, commit, commit
and burst price per Mbps, term and delivery time. The market pays about {m100, money} per Mbps below 100 Mbps, {m500, money} up to
500 Mbps and {m1000, money} up to 1 Gbps; quote too high and they go elsewhere, too low and we lose money on transit.
Upstream A costs us {aRate, money} per Mbps on a {aCommit} Mbps commit ({aBurst, money} above it), Upstream B {bRate, money} ({bBurst, money} above).

Dana`,
  "mail.m3.lost.subject": "Re: Time to sell: {name} went elsewhere",
  "mail.m3.lost.body": `We lost {name}. Another hosting company has asked for a quote; let's get this one.

Dana`,
  "mail.m3.signed.subject": "Re: Time to sell — {name} signed",
  "mail.m3.signed.body": `{name} signed. Now deliver before the due day, or we pay a penalty for every working day late:

1. Send the LOA (the button on their mail). The datacenter then lists their circuit as cross-connect
   {xc}.
2. In DCIM, order that cross-connect onto a free port of patch panel p1 (remote hands). Order an LR optic and a
   patch cable if we have none left.
3. When it is delivered, insert the optic in a free r1 port (eth4 is free) and patch it to that panel port.
4. They will mail their ASN, prefixes and link addresses. Check their route objects in the RIR portal, add
   their ASN to our as-set {asSet} so our upstreams accept their prefixes, then configure the
   sessions on r1 with an import filter that accepts only their prefixes. Send them our routes, and announce
   their prefixes to our upstreams.

Dana`,
  "mail.m3.live.subject": "Re: Time to sell — {name} is live",
  "mail.m3.live.body": `{name}'s sessions are up and billing has started: their first invoice goes out on the first day of next
month. {shown, select, yes {Their prefixes are visible through our upstreams too.} other {But our upstreams do not have their prefixes yet: check our as-set lists AS{asn} and that r1 announces {prefix4} and {prefix6} upstream.}}

From now on enquiries, renewals, faults and notices will keep coming: keep an eye on Mail and Tickets.

Dana`,
  "mail.m3.visible.subject": "We are visible worldwide",
  "mail.m3.visible.body": `Looking glasses everywhere show {prefix4} through you now. Great work!

{name}`,
  "mail.m3.invoice.subject": "Our first invoice: {bill}",
  "mail.m3.invoice.body": `We sent {name} invoice {bill} for month {month}: {total, money} (95th percentile {p95} Mbps against a
{commit} Mbps commit). Finance has the details, our P&L and the cash forecast.

The sell → provision → bill loop works. Keep it going!

Dana`,
} as const;
