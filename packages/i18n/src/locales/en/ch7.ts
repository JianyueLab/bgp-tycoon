/** Chapter 7, the acquisition (game `ch7/`): story mail, guided-mode hints, contract notice in Finance. */
export const ch7 = {
  "mail.ch7.start.subject": "A proposal: buying {target}",
  "mail.ch7.start.body": `Hello,

I want us to buy {target}. They are a regional ISP in {city}: their own AS{asn}, their own address space, two
routers and {customers} business customers, about {revenue, money} of revenue a month. The owners want out, and
the board has agreed that we take a serious look.

Buying them gets us a third city and a customer base in one step, if the price is right and the network is not a
mess. That is what I need from you:

1. Go through their data room and their routers. Their board is sending you the access today.
2. File the due-diligence report under {finance}'s mail: every problem you find comes off the price.
3. Then we make an offer.

{cto} will plan the migration with you once they are ours. I would like a recommendation, not a summary.`,
  "mail.ch7.offer.subject": "Re: A proposal: buying {target} — the offer",
  "mail.ch7.offer.body": `Thank you for the report. Now the offer, from the same form under {finance}'s mail.

Start below their asking price: they expect it. They may accept, counter or walk away; if they walk, they will be
back in a few weeks, a little dearer. The bank lends up to {share}% of the price at {rate}% a year; the rest is
cash we must have on the day.{limit, select, none {} other {

One more thing: after its last meeting, the board approves anything above {amount, money} itself. Ask it to approve
the price first (the offer form has the button) and give it the three working days it takes to answer.}}`,
  "mail.ch7.plan.subject": "Migrating {target}",
  "mail.ch7.plan.body": `They are ours: {edge1} and {edge2} in {dc} are our routers now, with full access, and their
{customers} customers are our customers. Every one of them must stay up while we move them in.

The plan:

1. Interconnect: a circuit from {home} (or {city}) to {dc}, and BGP between AS{asn} and AS{old} across it.
2. Our AS on their routers, with local-as AS{old} towards their customers: no customer changes anything.
3. Their routers into our OSPF and iBGP backbone.
4. Their prefixes and their customers' from our AS: ROAs and route objects to match, nothing left on AS{old}.
5. AS{old} back to the registry, and notice on their upstream contract.

The carriers' portals now sell circuits to {dc}. Land ours on {edge1} {port}, next to their transit. I check the
customers every morning; any one of them cut off counts against us.`,
  "mail.ch7.localAs.subject": "Re: Migrating {target} — local-as",
  "mail.ch7.localAs.body": `The networks talk. Now the big one: {routers, list} run AS{asn} from today, and towards their
{customers} customers they keep presenting AS{old} with local-as. The customers' routers still expect AS{old} and
must not notice a thing: if a session drops, it comes back the moment the AS matches again.

Their transit runs on AS{old} too for now; it keeps carrying their traffic until our backbone takes over.`,
  "mail.ch7.backbone.subject": "Re: Migrating {target} — the backbone",
  "mail.ch7.backbone.body": `Every customer session came up as AS{asn} with local-as. Next, {routers, list} join the backbone:
OSPF across the interconnect, with a high cost, and iBGP between their loopbacks and ours, so each of them learns
our routes and we learn theirs.`,
  "mail.ch7.prefixes.subject": "Re: Migrating {target} — prefixes and the old AS",
  "mail.ch7.prefixes.body": `They are in the backbone. Now their address space: {prefix4} and {prefix6} must come from AS{asn},
and their {customers} customers' prefixes through us.

1. RIR portal: ROAs and route objects for both prefixes with origin AS{asn}, and their customers' ASNs in our as-set.
   Then delete every ROA and route object that names AS{old}.
2. Announce them from our routers.
3. Withdraw everything from AS{old}: drop the transit session with {upstream}. Their traffic now goes through our
   upstreams.

Give the new ROAs a day to reach the RPKI caches before you pull the old ones, or the upstreams drop the prefixes
in between.`,
  "mail.ch7.retire.subject": "Re: Migrating {target} — retire AS{old}",
  "mail.ch7.retire.body": `Nothing originates in AS{old} any more. Two things left:

1. Return AS{old} in the RIR portal (Resources).
2. Give notice on {upstream}'s contract {contract} in Finance (Contracts). It runs to day {end}; after that they
   cease the cross-connect.`,
  "mail.ch7.done.subject": "Re: Migrating {target} — done",
  "mail.ch7.done.body": `That is it: {target} is part of our network, AS{old} is gone, and their customers peer with us.

The migration took {days} days. {outages, plural, =0 {No customer was cut off on any morning: grade {grade}.} other {Customers were cut off on {outages, plural, one {# customer-morning} other {# customer-mornings}}, {hit} of {customers} customers: grade {grade}.}}

Well done. The board will want to hear about it.`,
  "mail.ch7.ceoDone.subject": "{target} is ours",
  "mail.ch7.ceoDone.body": `Hello,

{target} is fully part of us, and the migration went at grade {grade}. The board holds its final review on day {day}:
{finance} is preparing the pack. Whatever they decide, this was the biggest thing we have done.

Thank you.`,
  "mail.ch7.down.subject": "{target}: {n, plural, one {a customer is down} other {# customers are down}}",
  "mail.ch7.down.body": `This morning {n, plural, one {this customer has} other {these customers have}} no route to the Internet
and back:

{names, lines}

Every customer-morning cut off counts against the migration ({total} so far). Find what broke: their sessions on our
routers, and whether their prefixes are still announced.`,

  "mail.deal.notice.subject": "Notice on contract {contract}",
  "mail.deal.notice.body": `Dear customer,

We confirm your notice on contract {contract} with {name}. It will not be renewed: the service ends on day {end},
and the day after we cease the cross-connect. Your last invoice covers the service up to that day.`,
  "mail.deal.ceased.subject": "Contract {contract}: service ceased",
  "mail.deal.ceased.body": `Dear customer,

Contract {contract} with {name} has ended. We have ceased cross-connect {xcs, list} today; the port is dark.`,
  "error.deal.notice": "{contract} is not a supplier contract that came with the acquisition, or notice was given already",

  "finance.notice": "Notice",
  "finance.giveNotice": "Give notice",
  "finance.noticeGiven": "notice given on day {day}",

  "hint.ch7-diligence": `Open {site} in the Browser and read every section: the financials, each customer and contract,
the upstream contract, the diagram and the registry objects. Then log into {edge1} and {edge2} as {user} and read
their BGP groups, static routes and policies. Tick a finding only where you saw it; a finding the seller can
disprove costs you.`,
  "hint.snippet.ch7-diligence": `Browser: {site} (Financials, Customers, Contracts, Network, Resources)

Terminal, on {edge1} and then {edge2}:
  ssh {user}@{edge1}
  show bgp summary
  show configuration protocols bgp
  show configuration routing-options static
  show configuration policy-options
  show route protocol static

Resources: is there a ROA for {prefix4} and for {prefix6}? A route object for a prefix nobody announces?`,
  "hint.ch7-offer": `Offer near the fair price the report left you, below their ask; a counter usually lands between the two.
Finance it with cash and up to {share}% from the bank, and keep enough cash for the months ahead. If the price is above
the board's capex limit, ask the board to approve it first.`,
  "hint.snippet.ch7-offer": `Mail, the finance lead's form for {target}:
  Price: the fair price, rounded down to a thousand
  Bank loan: up to {share}% of the price; cash today {cash, money}
{limit, select, none {} other {  Above {amount, money}: "Ask the board to approve", then wait for its answer before you offer
}}  Send the offer; on a counter, offer between your price and theirs, or accept theirs`,
  "hint.ch7-interconnect": `Order a 10G circuit from {home} to {dc} on a carrier portal. Patch our end on {router} and theirs
on {edge1} {port} (remote hands there: ship an LR optic to {dc} first). Give each end an address of a /31 and a /127,
then two eBGP sessions per side between AS{asn} and AS{old}: on {edge1} a group towards us that exports only their
own prefixes and their customers'.`,
  "hint.snippet.ch7-interconnect": `{portal}: order 10G on the route to {dc} ({carrier}, about {days} working days)
Catalogue: SFP+-10G-LR optics and SMF cables to {dc} and home
DCIM:
  optic SFP+-10G-LR in {home} {homePort}, cable {home} {homePort} → {panelA}
  {dc} (remote hands): optic SFP+-10G-LR in {edge1} {port}, cable {edge1} {port} → {panelB}

{homeNet}

{homeBgp}

{vx}`,
  "hint.ch7-local-as": `On {edge1} and {edge2} set our AS{asn} as the router's AS, and local-as {old} on the customer
group with private and no-prepend-global-as, so the customers keep seeing AS{old} and none of our AS. Keep the transit
on AS{old} with local-as for now. The session with {router} becomes iBGP: change its peer AS on both sides; let {edge1}
reflect {edge2}'s routes to us.`,
  "hint.snippet.ch7-local-as": `{vx1}

{vx2}

# {home}: in /etc/bird/bird.conf, replace protocol bgp {proto} and {proto}_6
{homeBgp}`,
  "hint.ch7-backbone": `Run OSPF on the interconnect on both ends, with cost 100 like our long-haul links, so the loopbacks
are reachable. Then iBGP between the loopbacks: {edge1} and {edge2} each with {router}, next hop self. "show ospf
neighbor" on {edge1} shows {router} Full; "show bgp summary" on {edge2} shows the session with {router} Established.`,
  "hint.snippet.ch7-backbone": `# {home}: in /etc/bird/bird.conf, inside area 0 of protocol ospf
{homeOspf}

{homeIbgp}

{vx1}

{vx2}`,
  "hint.ch7-prefixes": `In the RIR portal, add ROAs and route objects for both prefixes with origin AS{asn} and the customers'
ASNs to {asSet}; delete what names AS{old}. Add the prefixes to the announce filter on {router}. When the new ROAs have
reached the caches (the next morning), delete the transit group on {edge1}: nothing may reach an upstream through
AS{old}.`,
  "hint.ch7-prefixes.roa": "  {prefix}  max length {len}  AS{asn}",
  "hint.ch7-prefixes.route": "  {prefix}  AS{asn}",
  "hint.snippet.ch7-prefixes": `RIR portal, ROAs: add
  {prefix4}  max length 22  AS{asn}
  {prefix6}  max length 32  AS{asn}
RIR portal, route objects: add
  {prefix4}  AS{asn}
  {prefix6}  AS{asn}
RIR portal, as-set {asSet}: add {asns}
RIR portal, the next morning: delete these ROAs
{oldRoas, lines}
and these route objects
{oldRoutes, lines}

# {home}: in /etc/bird/bird.conf, replace filter announce
{announce}

The next morning:
{vx}`,
  "hint.ch7-retire": `Return AS{old} in the RIR portal (Resources): it refuses while anything still uses it. Then give
notice on {upstream}'s contract in Finance (Contracts).`,
  "hint.snippet.ch7-retire": `RIR portal, Resources: Return to registry next to AS{old}
Finance, Contracts: Give notice on {contract} ({upstream})`,
} as const;
