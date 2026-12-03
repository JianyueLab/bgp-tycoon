/** Chapter 6, second city (game `city/story.ts`, `city/hints.ts`): story mail, guided-mode hints, the long-haul cut. */
export const ch6 = {
  "mail.ch6.budget.subject": "Budget for {city}",
  "mail.ch6.budget.body": `Hello,

{cto} wants us in {city}. What it costs us each month, before any customer pays:

  Transit from {upstream} (commit):  {transit, money}
  10G long-haul circuit, cheapest:   {cheap, money}
  10G long-haul circuit, dearest:    {dear, money}

I have budgeted {budget, money} a month: the transit commit and two circuits from different carriers, should we want
them. One circuit is cheaper; whether it is enough is for you and {cto} to decide. Setup fees and remote hands jobs
come on top, once.`,
  "mail.ch6.lead.subject": "A deal in two cities: {name}",
  "mail.ch6.lead.body": `Hi,

Big one: {name} has offices here and in {city}, and they want their Internet access from both: one circuit in
{home}, one in {dc}, the same AS on both. If either city goes dark, the other must carry them. Their IT people used
the word "dual-homed" four times on the call.

About {mbps} Mbps. Their enquiry is in your inbox. Let's not lose this one!`,
  "mail.ch6.relead.subject": "{name} is still interested",
  "mail.ch6.relead.body": `Hi,

{name} did not sign the last time, but they still want circuits in both cities. They have sent a fresh enquiry: a
fair quote this time, please.`,
  "mail.ch6.start.subject": "Our second city: {city}",
  "mail.ch6.start.body": `We are opening in {city}, {km} km from here. We have two racks in {dc} ({racks, list}), but no staff there:
every physical job is a remote hands ticket.

The plan:

1. Ship a router to {dc} and have remote hands rack and power it. Call it {router}.
2. Order a long-haul circuit between the two datacenters from a carrier.
3. Run OSPF and iBGP across it.
4. Turn up the transit upstream in {city}.
5. Deliver {name} on both legs ({sales} has the details).
6. Decide where traffic between the cities enters and leaves our network.

{finance} has sent the budget. Start with the router; I will write as we go.`,
  "mail.ch6.circuit.subject": "Re: Our second city: {city} — a long-haul circuit",
  "mail.ch6.circuit.body": `{router} is racked in {dc}. Now the circuit between the cities. Three carriers sell one, each on its own fibre route:

{rows, lines}

The direct route is dear and fast; the long way round is cheap and slow. Lead times are long, so order now. A second
circuit from another carrier, on another route, keeps the backbone up when one fibre is cut; one circuit is enough to
start.`,
  "mail.ch6.circuit.row": "  {carrier} ({short}): {km} km, {rtt} ms, {monthly, money} a month for 10G, {days} working days",
  "mail.ch6.core.subject": "Re: Our second city: {city} — the backbone",
  "mail.ch6.core.body": `Circuit {circuit} is ordered; the carrier hands it over on day {due}. Its cross-connects are already in both
meet-me rooms: {xcA} at home and {xcB} in the second city. Patch both ends now, with LR optics, so the link comes up the
day the carrier hands it over.

Then run OSPF across it for the loopbacks, with a higher cost than our links in town, and iBGP between {router} and
our routers at home: every router with an upstream needs a session with it.`,
  "mail.ch6.upstream.subject": "Re: Our second city — {upstream}",
  "mail.ch6.upstream.body": `The backbone is up. Now {upstream}: their port is cross-connect {xc} on {panel} port 1. Patch it to {router}
(remote hands), put the addresses from their mail on it and bring up BGP with AS{asn}, announcing our prefixes.
Their transit is billed from the first morning the port is up.`,
  "mail.ch6.dual.subject": "Re: Our second city — {name} on both legs",
  "mail.ch6.dual.body": `Traffic flows in {dc}. Time for {name} (AS{asn}): once they sign, send both LOAs. Two circuits, one in each city:

  {home}: {xcA}, our side {oursA}, theirs {peerA}
  {dc}: {xcB}, our side {oursB}, theirs {peerB}

One BGP session per family on each leg, the usual import filter on both, and AS{asn} in our as-set. The step is done
when a router in each city has their prefixes.`,
  "mail.ch6.potato.subject": "Re: Our second city — hot or cold potato",
  "mail.ch6.potato.body": `{name} is up in both cities. Last design question: where does traffic leave our network?

- Hot potato: each city hands traffic to its own upstreams as soon as it can. The backbone carries little; {upstream}
  carries {city}'s traffic.
- Cold potato: all traffic leaves through the upstreams of one city and we haul the rest over the backbone. Steer
  {name} the same way with MED, so they send their traffic into the leg in that city.

Local-pref decides where our routers leave; MED tells {name} which leg to use. Pick one; I will check the routers.`,
  "mail.ch6.drill.subject": "Re: Our second city — ready for a cut?",
  "mail.ch6.drill.body": `Checked: we run {potato, select, hot {hot potato: each city leaves through its own upstreams} other {cold potato: all traffic leaves through one city, and {name} follows by MED}}.

We have {circuits, plural, one {one long-haul circuit} other {# long-haul circuits}}. The carriers warn of roadworks along the routes this month. If a
fibre is cut, {name} must stay reachable from everywhere until the carrier splices it. Keep an eye on it.`,
  "mail.ch6.cut.subject": "Circuit {circuit} is down",
  "mail.ch6.cut.body": `{circuit} went dark this morning: loss of light at both ends. {carrier} has not said anything yet.

Raise a supplier ticket with {carrier} ({short}): they splice a cut within their SLA once they know, and much later if
nobody tells them. Meanwhile, check that {name} is still reachable from every upstream.`,
  "mail.ch6.failed.subject": "Re: Our second city — {name} went dark",
  "mail.ch6.failed.body": `The circuit is back, but during the cut {name} could not be reached from everywhere. That is exactly what they
pay for. Find out which path was missing (a session on one leg, an announcement, a filter) and fix it.

The carriers expect more roadworks around day {day}.`,
  "mail.ch6.done.subject": "Re: Our second city: {city} — done",
  "mail.ch6.done.body": `The circuit is spliced and {name} never noticed. {mode, select, backbone {The second circuit carried the backbone the whole time: traffic stayed on our network.} other {With the backbone gone, each city's upstreams carried its own leg: the Internet took the long way round, and it worked.}}

We are a two-city network now, running {potato, select, hot {hot} other {cold}} potato. {finance} will want the numbers. Nice work.`,
  "mail.ch6.finance.subject": "{city}: the first numbers",
  "mail.ch6.finance.body": `Hello,

{name} pays for two circuits and we kept them up through a fibre cut. We now rent {circuits, plural, one {one long-haul circuit} other {# long-haul circuits}}.
{mode, select, backbone {The second circuit earned its keep this month.} other {One circuit and transit in each city did the job; a second circuit stays on my list for when we can afford it.}}`,
  "mail.enquiry.dual": "{a} and {b}, one circuit in each (dual-homed)",
  "fault.cause.longhaul-cut": "A fibre cut on circuit {circuit}: construction works dug through our cable. We spliced the fibre and the circuit tested clean.",

  "hint.city-gear": `In the Catalogue, choose {dc} as the destination and order an r-small, LR optics and patch cables (3 working days). Then, in DCIM, pick {dc}: install {router} in {rack} first; every action there is a remote hands ticket. When the completion mail arrives, order both power supplies, on feeds A and B. One job in ten goes wrong: check DCIM before you go on.`,
  "hint.snippet.city-gear": `Catalogue, {dc}:
  1 × r-small
  4 × SFP+-10G-LR
  4 × patch cable SMF 3 m

DCIM, {dc} (remote hands, one ticket each):
  install {router} in {rack}, U20
  then: {router} PSU 1 → feed A, PSU 2 → feed B`,
  "hint.city-circuit": `Each carrier's portal is in the Browser bookmarks. Order a 10G circuit between {home} and {dc}: the setup fee is paid at once, billing starts at handover. The carrier mails the order and an LOA for each end, naming the cross-connect and the panel port it takes. For diversity, order a second circuit from another carrier.`,
  "hint.city-circuit.row": "  {site}: {carrier}, {km} km, {rtt} ms, {monthly, money}/month, {days} working days",
  "hint.snippet.city-circuit": `Browser → a carrier portal → Order → 10G
{rows, lines}`,
  "hint.city-core": `Patch {home} {homePort} at home and {router} {cityPort} in the second city (remote hands) to the circuit's panel ports, with LR optics. Give each end an address of a /31, put a loopback on {router}, run OSPF on the circuit with cost 100 and add iBGP sessions between the loopbacks of {router} and every home router. "birdc show ospf neighbors" shows Full once the carrier has handed the circuit over.`,
  "hint.snippet.city-core": `DCIM:
  optic SFP+-10G-LR in {home} {homePort}, cable {home} {homePort} → {panelA}
  {dc} (remote hands): optic SFP+-10G-LR in {router} {cityPort}, cable {router} {cityPort} → {panelB}

{homeNet}

# {home}: in /etc/bird/bird.conf, inside area 0 of protocol ospf
{homeOspf}

{homeIbgp}

{cityFiles}`,
  "hint.city-upstream": `{upstream}'s port waits on {panel} port 1. Have remote hands insert an LR optic in {router} {iface} and patch it to that port. Then a .network file with the addresses from their mail, and two BGP sessions with AS{asn} (one per family) exporting our announce filter. "birdc show protocols" on {router} should show both Established.`,
  "hint.snippet.city-upstream": `DCIM, {dc} (remote hands):
  optic SFP+-10G-LR in {router} {iface}, cable {router} {iface} → {panel} port 1

{network}

{sessions}`,
  "hint.city-dual": `Quote {name}'s enquiry at a fair price; when they sign, the Mail action sends both LOAs. Order each cross-connect onto a free panel port in its datacenter and patch it: at home to {home}, in the second city to {router} (remote hands). Add AS{asn} to our as-set, configure one session per family on each leg and add their prefixes to the announce filter on every router.`,
  "hint.snippet.city-dual": `Mail: quote {name}, then send the LOAs once they sign
DCIM: deliver {xcA} at home and {xcB} in the second city to free panel ports
  optic SFP+-10G-LR in {home} {homePort} and in {router} eth2, each patched to where its cross-connect landed
RIR portal: add AS{asn} to {asSet}

{homeFiles}

{cityFiles}

# every router: in /etc/bird/bird.conf, replace filter announce
{announce}`,
  "hint.city-potato": `"birdc show route for {probe} all" on {router} shows where it leaves today. Hot potato: give the {upstream} sessions the same local-pref as our preferred upstream at home, so each city leaves locally. Cold potato: leave {upstream} at local-pref 100, so the second city leaves through home, and export {name}'s routes with a lower MED on the home leg than on the second city's leg.`,
  "hint.snippet.city-potato": `Hot potato
# {router}: in /etc/bird/bird.conf, replace the {upstream} sessions
{hot}

Cold potato
# {home}: in /etc/bird/bird.conf, above protocol bgp {homeSession}
{near}
# then in protocol bgp {homeSession}: export filter med_near;
# {router}: in /etc/bird/bird.conf, above protocol bgp {citySession}
{far}
# then in protocol bgp {citySession}: export filter med_far;

birdc show route for {probe} all`,
  "hint.city-drill": `When a circuit is cut, look at what is left: which sessions are down, which routes moved, and whether {name}'s prefix is still announced in both cities. Raise a supplier ticket with {carrier} at once: the splice waits for it. A second circuit from another carrier keeps the backbone up next time.`,
  "hint.snippet.city-drill": `# on {home} and {router}
birdc show protocols
birdc show route for {probe} all
birdc show route for {prefix} all

Tickets → Supplier tickets → {carrier}: "Circuit {circuit} down, loss of light at both ends"
Optional: Browser → {site} → Order (a second, diverse circuit)`,
} as const;
