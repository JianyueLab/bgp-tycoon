/** Open-play mail (game `business/generator.ts`, `leaks.ts`). */
export const openPlayMail = {
  "mail.renewed.subject": "Renewed: {contract} until day {end}",
  "mail.renewed.body": `Thank you, we are glad to stay for another {months} months.

{name}`,
  "mail.supplierRenewed.subject": "Contract {contract} renewed until day {end}",
  "mail.supplierRenewed.body": `Your transit contract {contract} renews automatically for another {months} months at the same terms.

{name}`,
  "mail.renewal.subject": "Renewal of {contract}",
  "mail.renewal.body": `Our contract {contract} ends on day {end}. We would like to renew it for another {months} months at the same terms.

{name}`,
  "mail.goodbye.subject": "Goodbye: {contract} has ended",
  "mail.goodbye.body": `Our contract ended without a renewal, so we have moved to another provider and shut our side of the link.

{name}`,
  "mail.supplierMaintenance.subject": "Planned maintenance on your transit port, day {day}",
  "mail.supplierMaintenance.body": `Hello,

We will upgrade the line card behind your transit port on day {day}. The port will be down for that day.
Make sure your traffic can fail over to another upstream.

Upstream {label} NOC`,
  "mail.peering.subject": "Peering request from {name}",
  "mail.peering.body": `Hello,

{name} has joined the City1 IX and we would like to peer with {company}. We have an open peering policy
and are also on the route server. Details are in the IX portal.

{name} Peering`,
  "mail.pduMaintenance.subject": "Planned maintenance: PDU feed {feed}, day {day}",
  "mail.pduMaintenance.body": `Hello,

On day {day} we will service the {feed}-feed PDUs in {racks, list}. Feed {feed} will be off for the whole day.
Equipment fed only from {feed} will lose power.

City1 Datacenter NOC`,
  "mail.rirAnnual.subject": "Annual membership fee and registry check",
  "mail.rirAnnual.body": `Your annual membership fee of {fee, money} has been charged.

Please check that your route objects and ROAs match what you announce. {n, plural, =0 {Every allocation has a ROA.} other {These allocations have no ROA: {without}.}}

RIR Hostmaster`,
  "mail.leak.subject": "Hijack of our {prefix} through AS{playerAsn}",
  "mail.leak.body": `Hello,

Our customers report that traffic from your network to {prefix} never reaches us. Your routers send it to
AS{asn} ({name}), which announces our prefix to you. Please filter your customer's announcements:
accept only the prefixes registered to them.

This has been logged as a security incident against AS{playerAsn}.

Upstream {label} NOC`,
  "mail.leakFixed.subject": "We announced {prefix} by mistake",
  "mail.leakFixed.body": `Apologies: a typo in our router configuration announced {prefix}, which is not ours. It is fixed now.

{name}`,
} as const;
