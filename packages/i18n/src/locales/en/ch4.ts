/** Chapter 4, join the IX (game `ix/story.ts`, `ix/hints.ts`): story mail and guided-mode hints. */
export const ch4 = {
  "mail.ch4.bills.subject": "Our transit bills: {total, money} last month",
  "mail.ch4.bills.body": `Hello,

Last month's transit bills:

{rows, lines}

That is {total, money} for one month, and it grows with every customer we add. A good part of that traffic goes to
networks that sit at {ix}, such as {members, list}: we pay our upstreams for every megabit of it, in and out.

{cto} says we can exchange that traffic with them directly at the exchange instead. I would like to see the transit
line come down; please keep me posted.`,
  "mail.ch4.bills.row": "  {name}: {total, money} (95th percentile {p95} Mbps, commit {commit} Mbps)",
  "mail.ch4.start.subject": "Peering at {short}: let's join the IX",
  "mail.ch4.start.body": `{finance} is right: traffic to the networks at {short} crosses our upstreams, and we pay for every megabit. At an
Internet exchange (IX) we can hand it to them directly over one port.

The plan:

1. Apply for a {speed} port in the {short} member portal ({site} in the Browser). {free, select, none {No router has a free SFP+ port: rack another router first.} other {{dev} {iface} is free.}} Setup is
   {setup, money}, then {monthly, money} a month from the day the port goes live.
2. Patch the cross-connect {ix} orders for us.
3. Bring up BGP with both route servers, IPv4 and IPv6, with proper import filters.
4. Ask members for bilateral peering.
5. Make sure peering beats transit, and watch the traffic move.

Start with step 1; I will write as we go.`,
  "mail.ch4.patch.subject": "Re: Peering at {short} — patch {xc}",
  "mail.ch4.patch.body": `{short} has ordered cross-connect {xc} to our datacenter. In DCIM, have it delivered to a free port on {panel}
(remote hands), insert an LR optic in {dev} {iface}, and patch {iface} to the panel port the cross-connect really lands on.
The port goes live the morning after its link comes up.`,
  "mail.ch4.rs.subject": "Re: Peering at {short} — route servers",
  "mail.ch4.rs.body": `The port is live. Put our LAN addresses on {dev} {iface}:

  IPv4  {v4}
  IPv6  {v6}

Then run BGP with both route servers, rs1 and rs2 (AS{rsAsn}), one session per family with each. Send them only our
routes (our announce filter), and filter what comes in: never accept a default route or our own prefixes from a peer,
or one bad announcement at the exchange pulls our own traffic away. With all four sessions up we get the routes of
every member on the route servers.`,
  "mail.ch4.unfiltered.subject": "Re: Peering at {short} — filter the route servers",
  "mail.ch4.unfiltered.body": `The route-server sessions are up, but our import there still accepts a default route or our own prefixes
({prefix4}, {prefix6}). Give those sessions an import filter that rejects them before we rely on the exchange.`,
  "mail.ch4.bilateral.subject": "Re: Peering at {short} — bilateral sessions",
  "mail.ch4.bilateral.body": `Route servers done: {rsCount} members now reach us through them.

Some members do not use the route servers, and others prefer a direct session. Request bilateral peering from at least
{target} members in the portal ({site}), for example {suggest, list}. {selective} peers selectively: ask anyway and see
what they say.

A member that accepts configures its side and mails its addresses; then add the sessions on {dev}, with the same import
filters.`,
  "mail.ch4.localpref.subject": "Re: Peering at {short} — peering before transit",
  "mail.ch4.localpref.body": `Bilateral sessions with {peers, list} are up. One thing before the traffic moves: the members buy transit too, so our
upstreams also carry their prefixes, and routes from {upstream} have local-pref 200. Right now {example} still leaves
through transit.

Give routes learned at the exchange a higher local-pref than any transit route, for example 300, in IPv4 and IPv6.`,
  "mail.ch4.share.subject": "Re: Peering at {short} — watch the share",
  "mail.ch4.share.body": `Peering wins now. Let it run: I want the exchange to carry at least {target}% of our external traffic (transit plus
peering, busier direction) for {days} days in a row. Today it is {pct}%.

Monitor shows the IX port next to the transit links. More members, over the route servers or bilateral sessions, raise
the share.`,
  "mail.ch4.savings.subject": "Transit after {short}: the numbers",
  "mail.ch4.savings.body": `Hello,

Transit traffic per upstream, 95th percentile, over the {days} days before the IX port went live and the last {days} days:

{rows, lines}

At our contract prices that is worth {saving, money} a month: {burst, money} less in burst charges now, and {commit, money}
once we lower our commits at renewal to match the traffic. The {speed} port costs {fee, money} a month, so
{ahead, select, yes {we come out {net, money} a month ahead} other {we are still {net, money} a month behind, until we grow}}.

Thank you; this is the first time the transit line has gone the right way.`,
  "mail.ch4.savings.row": "  {name}: {before} Mbps → {after} Mbps (commit {commit} Mbps), worth {saving, money} a month",
  "mail.ch4.done.subject": "Re: Peering at {short} — done",
  "mail.ch4.done.body": `{pct}% of our traffic now goes over {short}, and {finance} has sent the transit numbers. Traffic to the members takes
the short way, and our transit links have room to grow.

Members that declined may say yes once we are bigger; the portal shows who still goes over transit. Nice work.`,
  "mail.ch4.retry.subject": "Ask {name} again?",
  "mail.ch4.retry.body": `Our external traffic reached {mbps} Mbps, above the {min} Mbps {name} asked for. Send them a new peering request
from the portal ({site}).`,

  "hint.ix-apply": `Open {site} in the Browser and apply for a {speed} port on its Ports page. Choose {dev} and a port with no optic or cable in it ({iface} is free). The setup fee is paid at once; the monthly fee starts when the port goes live. The exchange mails our LAN addresses and orders a cross-connect.`,
  "hint.ix-patch": "In DCIM, open the rack with {panel}, click a free panel port and deliver cross-connect {xc} there (remote hands, 1–2 working days). Order an LR optic and a patch cable meanwhile if we have none. When the job is done, check where it really landed, insert the optic in {dev} {iface} and patch it to that panel port. The port goes live the next morning.",
  "hint.ix-rs": `On {dev}, a .network file puts {v4} and {v6} on {iface}. In bird.conf, add two import filters (IPv4, IPv6) that reject a default route, our own prefixes ({prefix4}, {prefix6}) and anything longer than /24 or /48, and accept the rest. Then four BGP sessions: rs1 and rs2, AS{rsAsn}, one per family each, importing through those filters and exporting with our announce filter. "birdc show protocols" should list all four as Established.`,
  "hint.ix-bilateral": `In {site}, open Members and request peering from at least {target} members: open members accept within two working days. {selective} is selective and may decline until we are bigger. Each acceptance mails the member's addresses: add one session per family on {dev}, with the IX import filters.`,
  "hint.ix-bilateral.selective": "{member}, selective: may decline",
  "hint.ix-localpref": `"birdc show route for {prefix} all" on {dev} lists the member's prefix twice: from the exchange, and from transit with {upstream}'s local-pref 200. The higher local preference wins, so set bgp_local_pref above 200 (300, say) in both IX import filters and run "birdc configure".`,
  "hint.ix-share": `Nothing to configure, only to watch: Monitor shows {dev} {iface} next to the transit links, and the share counts each link's busier direction. If it stays low, look in {site} for members whose traffic still comes over transit and ask them to peer.`,
  "hint.ix-share.row": "  {member}: {status}",
  "hint.ix-share.rs": "over the route servers",
  "hint.ix-share.bilateral": "bilateral session",
  "hint.ix-share.pending": "request pending",
  "hint.ix-share.restrictive": "over transit: restrictive, does not peer",
  "hint.ix-share.declined": "over transit: declined, asks for {min} Mbps",
  "hint.ix-share.ask": "over transit: request peering",
  "hint.snippet.ix-apply": `Browser: {site} → Ports
  Router  {dev}
  Port    {iface}
  Speed   {speed}
  → Apply for a port`,
  "hint.snippet.ix-patch": `Catalogue, {dc}:
  1 × SFP+-10G-LR
  1 × patch cable SMF 3 m

DCIM:
  {panel} port {port}: deliver {xc} here
  optic SFP+-10G-LR in {dev} {iface}
  cable {dev} {iface} → {panel} port {port} (or wherever {xc} landed)`,
  "hint.snippet.ix-rs": `# {dev}: /etc/systemd/network/50-{iface}.network
{network}

# {dev}: add to /etc/bird/bird.conf
{bird}`,
  "hint.snippet.ix-bilateral": `Browser: {site} → Members → Request peering
{members, lines}

# {dev}: add to /etc/bird/bird.conf, once each member accepts
{sessions}`,
  "hint.snippet.ix-localpref": `# {dev}: in /etc/bird/bird.conf, replace the IX filters
{filters}

birdc show route for {prefix} all`,
  "hint.snippet.ix-share": `Monitor: {dev} {iface}

{rows, lines}`,
  "cast.role.peeringCoordinator": "Peering Coordinator",
} as const;
