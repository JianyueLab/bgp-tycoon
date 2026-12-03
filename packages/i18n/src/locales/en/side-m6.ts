/** M6 side stories (game `side/m6.ts`), blackholing and scrubbing (game `ddos/`), and their desktop controls. */
export const sideM6 = {
  "error.side.choice": "side story {story} has no answer {choice}",
  "side.choice.match": "Match the price",
  "side.choice.improve": "Improve the terms",
  "side.chose": "Sent. They will answer by mail.",
  "side.letGo": "Let them go",

  "side.competitor-undercut.offer.subject": "Renewal of {contract}: an offer from {competitor}",
  "side.competitor-undercut.offer.body": `Hello,

Our contract {contract} ends on day {end}. {competitor} has offered us transit at {theirRate, money} per Mbps commit and {theirBurst, money} burst for {months} months. We pay you {rate, money} and {burst, money}.

We would rather stay: the service has been good. If you can match their offer or give us something better by day {day}, we renew with you. Otherwise we sign with {competitor}.`,
  "side.competitor-undercut.sales.subject": "{name} may leave us for {competitor}",
  "side.competitor-undercut.sales.body": `{name} forwarded an offer from {competitor}: {theirRate, money} per Mbps instead of our {rate, money}, 20% under us. Their contract {contract} brings in {revenue, money} a month in commit alone.

Our options, by day {day}:

1. Match the price: {theirRate, money} commit, {theirBurst, money} burst, another {months} months. That costs us {matchLoss, money} a month.
2. Improve the terms: half the discount, {improveRate, money} commit and {improveBurst, money} burst, for {improveMonths} months. {improveLoss, money} a month less, but they are locked in for longer.
3. Let them go: they leave on day {end} and the {revenue, money} goes with them.

If we say nothing, they sign with {competitor} anyway.`,
  "side.competitor-undercut.match.subject": "We stay: {contract} renewed",
  "side.competitor-undercut.match.body": "Thank you for matching the offer. {contract} now runs to day {end} at {rate, money} per Mbps commit and {burst, money} burst, from our next invoice.",
  "side.competitor-undercut.improve.subject": "We stay: {contract} renewed for {months} months",
  "side.competitor-undercut.improve.body": "Thank you, the longer term works for us. {contract} now runs {months} months to day {end} at {rate, money} per Mbps commit and {burst, money} burst, from our next invoice.",
  "side.competitor-undercut.margin.subject": "Margin on {contract}",
  "side.competitor-undercut.margin.body": "{contract} now brings in {after, money} a month in commit, {loss, money} less than the {before, money} before. We keep the customer and its burst revenue.",
  "side.competitor-undercut.declined.subject": "We are moving to {competitor}",
  "side.competitor-undercut.declined.body": "Understood. We have signed with {competitor} and will move our traffic when {contract} ends on day {end}. Thank you for the service so far.",
  "side.competitor-undercut.failed.subject": "No answer, so we signed with {competitor}",
  "side.competitor-undercut.failed.body": "We asked for an answer by day {day} and heard nothing. We have signed with {competitor} and will leave when {contract} ends on day {end}.",

  "side.ix-transit.offer.subject": "Temporary transit for AS{asn}?",
  "side.ix-transit.offer.body": `Hi,

Our transit provider is migrating our port and we are without transit until day {until}. Could {company} give us temporary transit until then, over our existing bilateral sessions at {ix}?

- Send us a full table on those sessions.
- Accept only our prefixes from us: {prefix4} and {prefix6}, origin AS{asn}.
- Do not announce our prefixes anywhere else: our inbound traffic stays on our other links, and we do not want to see AS{playerAsn} in front of us on the Internet.

We have set our side to accept everything you send. We would pay {fee, money} for the period.`,
  "side.ix-transit.done.subject": "Transit no longer needed: thank you",
  "side.ix-transit.done.body": "Our new transit port is up, so we have moved our outbound traffic back. Thank you for helping us out; our invoice of {fee, money} is paid.",
  "side.ix-transit.failed.subject": "We found transit elsewhere",
  "side.ix-transit.failed.body": "We needed the full table by day {day} and never received it, so we bought transit from another member. No hard feelings.",
  "side.ix-transit.broke.subject": "We are ending the transit",
  "side.ix-transit.broke.body": "The transit you gave us stopped before day {day}: our sessions with you no longer carried the full table, or you started accepting more from us than {prefix4} and {prefix6}. We could not wait, so we bought transit from another member and will not pay for this one.",
  "side.ix-transit.declined.subject": "Understood",
  "side.ix-transit.declined.body": "Understood, thanks for letting us know. We will ask another member.",
  "side.ix-transit.leak.subject": "You are leaking our prefixes",
  "side.ix-transit.leak.body": "We asked you not to announce {prefix4} and {prefix6} anywhere else, and now they show up with AS{playerAsn} in front of AS{asn}. Stop it at once. We are ending the arrangement and will not pay for it.",
  "side.ix-transit.leakNotice.subject": "Route leak from AS{playerAsn}: {prefix4}",
  "side.ix-transit.leakNotice.body": `Our filters on the session with AS{playerAsn} dropped {prefix4} and {prefix6} with AS path {playerAsn} {asn}.

These prefixes are not registered for you. Please fix your export policy. This leak is recorded against AS{playerAsn}.`,

  "side.ddos-extortion.threat.subject": "Pay or {name} goes offline",
  "side.ddos-extortion.threat.body": `We are {crew}.

On day {day} we will take {name} (AS{asn}) offline with {gbps} Gbps. Your network will not stop it.

Send 2 BTC to {wallet} before then and nothing happens. Ask around: we keep our word.`,
  "side.ddos-extortion.offer.subject": "Extortion mail about {name}: don't pay",
  "side.ddos-extortion.offer.body": `We got a ransom note threatening {name}. We never pay: it only buys the next note. Most of these are empty threats, but some are real, so let's be ready for day {day}.

If it comes, the flood will fill our port to an upstream before it reaches {name}, so dropping it on our routers does not help. Two ways out:

1. Blackhole the attacked address at the upstream: announce the /32 to them with the BLACKHOLE community 65535:666. Our upstreams honour it for host routes in our and our customers' space. The address goes dark, everything else works.
2. Order scrubbing for the customer's prefix in the upstream's portal. It costs money, but nothing goes dark.

If you'd rather not deal with it, decline and I'll buy emergency scrubbing from {upstream} now ({fee, money}).`,
  "side.ddos-extortion.attack.subject": "Our link is full and {addr} is unreachable",
  "side.ddos-extortion.attack.body": "Since early this morning our link to you is completely full and our server {addr} does not answer. Everything else crawls. This looks like the attack someone threatened us with. Please help: we need this stopped by day {day}.",
  "side.ddos-extortion.noc.subject": "Volumetric attack towards {addr}",
  "side.ddos-extortion.noc.body": `We see about {gbps} Gbps of UDP towards {addr} entering our network, all of it for your port {iface}. The port is saturated.`,
  "side.ddos-extortion.done.subject": "The attack is under control",
  "side.ddos-extortion.done.blackhole": "Our link has room again and everything works, apart from {addr}, which is dark while the attack lasts. Thank you. Let us know when we can have the address back.",
  "side.ddos-extortion.done.scrub": "Our link has room again and everything works, {addr} included: the scrubbing takes the attack away. Thank you.",
  "side.ddos-extortion.over.subject": "The attackers gave up",
  "side.ddos-extortion.over.body": "Nice work: the flood no longer reaches us and {crew} has moved on. Remember to withdraw any blackhole route once the customer wants {addr} back.",
  "side.ddos-extortion.failed.subject": "Three days under attack",
  "side.ddos-extortion.failed.body": "We spent three days with a full link and {addr} offline, and nothing changed on your side. Our customers noticed. We are reviewing our options.",
  "side.ddos-extortion.declined.subject": "I ordered scrubbing from {upstream}",
  "side.ddos-extortion.declined.body": "I ordered emergency scrubbing for {name} from {upstream}: {fee, money}. If the attack comes, they clean it before it reaches us.",
  "mail.supplierTicket.advisedSubject": "[{id}] Volumetric attack in progress",
  "ticket.log.supplierAdvised": "{party}: attack confirmed, mitigation offered (ticket {id})",
  "side.ddos-extortion.ticket.body": `Ticket {id}: we see a volumetric attack of about {gbps} Gbps of UDP towards {addr}, saturating your port.

We do not filter attack traffic on transit ports. Two options:

1. RTBH: announce {addr}/32 to us with the BLACKHOLE community 65535:666. We discard traffic for it at our edge.
2. Scrubbing: order DDoS protection for {prefix} in our customer portal ({fee, money} for 7 days). Clean traffic keeps flowing.

No charge for this ticket.`,

  "error.scrub.upstream": "no cabled upstream {upstream}",
  "error.scrub.prefix": "{prefix} is not in your or a live customer's IPv4 space",
  "error.scrub.running": "scrubbing for {prefix} already runs until day {until}",
  "ledger.scrub": "Scrubbing {id}: {name}, {prefix}",
  "ledger.scrubEmergency": "Emergency scrubbing: {name}, {prefix}",
  "ledger.sideTransit": "Temporary transit: {name}",
  "mail.scrub.subject": "Scrubbing {id} active for {prefix}",
  "mail.scrub.body": `Order {id}: DDoS scrubbing for {prefix} is active now and runs until the end of day {until}.

Attack traffic for {prefix} entering our network is cleaned before it reaches your port; clean traffic is delivered as usual. Charged: {fee, money}.`,

  "supplier.ddos": "DDoS protection",
  "supplier.ddosText": "On-demand scrubbing: attack traffic towards the prefix that enters our network is cleaned before it reaches your port. We also honour the BLACKHOLE community 65535:666 on host routes within your registered prefixes.",
  "supplier.ddosPrice": "{fee, money} per prefix for {days} days",
  "supplier.ddosPrefix": "Prefix",
  "supplier.ddosOrder": "Order scrubbing",
  "supplier.ddosOrdered": "Scrubbing {id} ordered for {prefix}.",
  "supplier.ddosOrders": "{name} scrubbing orders",
  "supplier.ddosRow": "{id}: {prefix}, day {day} to {until}",
  "supplier.ddosNone": "No scrubbing orders.",
} as const;
