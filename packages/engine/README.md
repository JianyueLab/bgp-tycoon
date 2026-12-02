# @bgp-tycoon/engine

Router-level engine for bgp-tycoon v2. It holds the world generator — `generateWorld(seed)` returns a `World`
(types in `@bgp-tycoon/core`) with cities, datacenters, IXes, ASes, routers, links, IX memberships and a
generated `bird.conf` for every AI router; the same seed gives a deep-equal world and byte-identical configs —
and the network computation (`computeNetwork`, `forward`, `routeFlows`, see [Network computation](#network-computation)),
and the game that runs on both (see [Game](#game)).

Spec: `specs/2026-12-01-bgp-tycoon-v2-design.md` §2–§4. Plans: `plans/2026-12-01-bgp-tycoon-v2-03-world.md`,
`plans/2026-12-01-bgp-tycoon-v2-04-protocols.md`, `plans/2026-12-01-bgp-tycoon-v2-05-game.md`.

## Pipeline

`src/world/generate.ts` runs small steps in order. Each random step draws from its own xoshiro128** stream
(`stepStream(seed, step)` in `src/rng.ts`), so changing one step does not reshuffle the others.

|Step|File|Produces|
|---|---|---|
|geo|`geo.ts`|12 cities on a 120×68 tile map (1 tile = 20 km), 1–3 datacenters per city by population, 4 IXes in the 4 most populous cities; the 2 largest IXes run a route server (AS64999 at `.1` / `::1`).|
|ases|`ases.ts`|58 ASes with address blocks, presence (cities) and relations.|
|routers|`routers.ts`|Routers with hostname, model and datacenter.|
|links|`links.ts`|Intra-AS and inter-AS links, IX memberships, interfaces.|
|addressing|`addressing.ts`|Loopbacks, link and IX addresses, link-locals.|
|configs|`configs/ai.ts`|`bird.conf` for every AI router; the player's is empty.|

## World model

|Kind|Count|ASN|Cities|Routers|Model|
|---|---|---|---|---|---|
|player|1|64512|home|1 (`br1.<city>.yournetwork`)|medium|
|tier1|5|64600+|8 of 12, ≥2 tier 1 per city|one per city, two in its 2 most populous cities (10)|large|
|tier2|12||home + 2–3|one per city (3–4)|medium|
|eyeball|18||home, 14 of them + 1; at least one in the player's home city (the first eyeball moves there if none is)|one per city (1–2)|small|
|content|10||home, 8 of them + 1|one per city (1–2)|small|
|hosting|8||home, 6 of them + 1|one per city (1–2)|small|
|bad|4||home|1|small|

A world has 155–167 routers. Hostnames are `<role><n>.<city3>.<asslug>`: role `cr` for tier 1/2, `br`
otherwise; `city3` is the first three letters of the city; `asslug` is the AS name without spaces.

**Relations** (`AsRelation`, `p2c` means `a` is the provider of `b`): the tier 1s form a full `p2p` clique;
a tier 2 buys from 2 tier 1s present in its home city; eyeball, content and hosting buy from 1–2 tier 1/2
upstreams there; a bad AS buys from 1 tier 2 there (a tier 1 if no tier 2 is present). Every non-tier-1 AI AS
in an IX city joins the IX; members peer publicly (`p2p`) with a probability set by both peering policies.

**Links.** Inside an AS, routers form a ring ordered by the angle of their city around the AS's centroid;
tier 1s with 3+ cities get chords so every router has at least two long-haul links. Each `p2c` relation is
one link in the customer's home city; each tier-1 pair is one link in a shared city. Public peering is an IX
membership, not a link. Same datacenter → `xconnect` (50 µs), same city → `metro` (500 µs), else
`longhaul` (10 µs per map km).

|Link|Capacity|
|---|---|
|tier-1 / tier-2 / other backbone|400 / 100 / 20 Gbps|
|transit to tier 2 / content / eyeball, hosting / bad|100 / 40 / 20 / 10 Gbps|
|tier-1 clique|100 Gbps|

**Interfaces.** `lo` holds the loopbacks; then `eth0`, `eth1`, … in link creation order; then one `eth` per
IX membership. An interface's `speedMbps` is its link's capacity; an IX port is 10G on a small router and
100G otherwise.

## Address plan

All space is fictional and never overlaps public Internet space.

|Pool|Use|
|---|---|
|`10.0.0.0/8`, then `100.64.0.0/10`|AS v4 blocks: tier 1 `/16`, tier 2 `/18`, others and the player `/22`|
|`fd00::/8`|AS v6 blocks: tier 1 `/29`, tier 2 and the player `/32`, others `/40`|
|`198.18.0.0/15`|IX LANs, one `/24` each|
|`fd99::/16`|IX LANs, one `/64` each|

An AS's first `/24` and first `/48` are its infrastructure range; the rest is customer space. Each AS
originates exactly its blocks.

- Loopbacks: `/32` + `/128` from the infrastructure range, starting at `.1` / `::1`.
- Links: `/31` + `/127` from the infrastructure range of the AS at end `a` — the AS itself for internal
  links, the provider for transit, the lower ASN for the tier-1 clique. End `a` takes the lower address.
- IX ports: the next free address of the LAN; the network address and the route server's are reserved.
- Every interface except `lo` has a link-local `fe80::/64` address derived from the seed, hostname and
  interface name.

## Generated configs

Every AI router gets a BIRD 2 config inside the game's dialect subset (`packages/bird`), in this order:

1. `router id` = the v4 loopback.
2. `define`s: `OWN4/6` (the AS's blocks, exported), `OWN_SPACE4/6` (the blocks and everything inside them,
   never imported or exported as more-specifics), `BOGONS4/6`, and `CUSTOMER_<asn>_4/6` per customer on this
   router: the customer's cone (its blocks and, recursively, its customers' blocks) up to `/24` / `/48`.
3. Filters, only the ones this router uses:
   - `import_from_customer_<asn>_N`, `import_from_peer_N`, `import_from_provider_N`: reject own space and
     bogons (customers: anything outside their cone), delete our own communities, tag `(ASN, 1|2|3)` for
     customer/peer/provider and set local-pref 200/100/50.
   - `export_to_customer_N`: own blocks and every BGP route. `export_to_peer_N` (peers and providers): own
     blocks and routes tagged customer. Both strip our relation communities.
   - `ibgp_out_N`: own blocks and BGP routes, never infrastructure prefixes.
4. `protocol device`; `protocol direct` on `lo` and the internal interfaces.
5. `protocol static originate4/6`: blackhole routes for the AS's blocks, only on routers with eBGP sessions.
6. `ospf v2 ospf4` and `ospf v3 ospf6`, area 0: `lo` as stub, internal interfaces `type ptp` with cost
   `round(latencyUs / 100)`, at least 1.
7. iBGP between loopbacks with `source address`, `multihop` and `next hop self`, via templates `ibgp4`/`ibgp6`.
   ASes with up to 4 routers run a full mesh; larger ones use the two routers with the most internal links
   as route reflectors (`rr client`, `rr cluster id` = the reflector's loopback), and every other router
   peers with both. Route reflectors drop `next hop self` (rewriting reflected next hops makes clients forward
   through the reflector and loop); their `ibgp_out_N` sets `bgp_next_hop` to the loopback only for routes not
   learned over iBGP (`proto !~ "ibgp_*"`), which is BIRD's `next hop self ebgp`.
8. eBGP, one session per address family per inter-AS link end, IX route server and bilateral IX peer.
   Names are `<cust|up|peer|rs>_<asn>_<iface>_<4|6>`.

Bad ASes use the same layout; their hijacks and leaks are config edits made by events.

`regenerateRouterConfig(world, id)` returns one router's config exactly as full generation would for that world.
The game regenerates AI counterparts the same way (`withConfigs` on the changed world) after the player connects
to them, replacing only the configs that changed.
`generatePlayerConfigs(world, { defaultOnly })` runs the same generator for the player's routers (Easy
difficulty). Its only differences: the header, and customers in `defaultOnly` receive just `0.0.0.0/0` and `::/0`
from blackhole statics `default4`/`default6`, which `ibgp_out_N` and the full-table customer export reject.

Example: a single-router eyeball network with one upstream (`generateWorld("2026-12-01")`, `br1.cor.onyxcable`):

```
# br1.cor.onyxcable (AS64630 Onyx Cable), generated by bgp-tycoon

router id 10.0.56.1;

define OWN4 = [ 10.0.56.0/22 ];
define OWN6 = [ fd00:35:d00::/40 ];
define OWN_SPACE4 = [ 10.0.56.0/22+ ];
define OWN_SPACE6 = [ fd00:35:d00::/40+ ];
define BOGONS4 = [ 0.0.0.0/8+, 127.0.0.0/8+, 169.254.0.0/16+, 224.0.0.0/3+ ];
define BOGONS6 = [ ::/8+, fe80::/10+, ff00::/8+ ];

filter import_from_provider_4 {
  if net ~ OWN_SPACE4 then reject;
  if net ~ BOGONS4 then reject;
  bgp_community.delete([(64630, *)]);
  bgp_community.add((64630, 3));
  bgp_local_pref = 50;
  accept;
}

filter export_to_peer_4 {
  if net ~ OWN4 then accept;
  if net ~ OWN_SPACE4 then reject;
  if (64630, 1) ~ bgp_community then {
    bgp_community.delete([(64630, *)]);
    accept;
  }
  reject;
}

filter import_from_provider_6 {
  if net ~ OWN_SPACE6 then reject;
  if net ~ BOGONS6 then reject;
  bgp_community.delete([(64630, *)]);
  bgp_community.add((64630, 3));
  bgp_local_pref = 50;
  accept;
}

filter export_to_peer_6 {
  if net ~ OWN6 then accept;
  if net ~ OWN_SPACE6 then reject;
  if (64630, 1) ~ bgp_community then {
    bgp_community.delete([(64630, *)]);
    accept;
  }
  reject;
}

protocol device {
}

protocol direct {
  ipv4;
  ipv6;
  interface "lo";
}

protocol static originate4 {
  ipv4;
  route 10.0.56.0/22 blackhole;
}

protocol static originate6 {
  ipv6;
  route fd00:35:d00::/40 blackhole;
}

protocol ospf v2 ospf4 {
  ipv4 { import all; export none; };
  area 0 {
    interface "lo" { stub yes; };
  };
}

protocol ospf v3 ospf6 {
  ipv6 { import all; export none; };
  area 0 {
    interface "lo" { stub yes; };
  };
}

protocol bgp up_64604_eth0_4 {
  local as 64630;
  neighbor 10.5.0.52 as 64604;
  ipv4 { import filter import_from_provider_4; export filter export_to_peer_4; };
}

protocol bgp up_64604_eth0_6 {
  local as 64630;
  neighbor fd00:28::34 as 64604;
  ipv6 { import filter import_from_provider_6; export filter export_to_peer_6; };
}
```

## Network computation

`computeNetwork(world, configs, opts)` turns a `World` and one `CompiledConfig` per router (indexed by router id;
`null` for a router without a valid config, which only knows its connected networks) into the converged state:
session states, OSPF neighbours, per-router routing tables and FIBs. There are no timers: one call converges
everything. `forward(net, src, dst)` walks a packet hop by hop and `routeFlows(net, flows)` loads links and IX
ports. Same inputs give a deep-equal result (routers by id, sessions by router and protocol order, prefixes by
`comparePrefix`).

### Pipeline

`src/net/` is a chain of functions over immutable inputs; `compute.ts` wires them.

|Stage|File|Does|
|---|---|---|
|L2|`l2.ts`|`Topology`: interface state (up when `lo`, its link is up, or an IX port whose IX is not in `opts.ixDown`), neighbours over up links and IX LANs, address owners.|
|Connected|`connected.ts`|Prefixes of up interfaces; `protocol direct` (shell patterns `*`, `?`) and `protocol static` routes through their channel import filters. A static `via` must be on a connected network, else it is logged and not installed.|
|OSPF|`ospf.ts`|v2 (IPv4 interface addresses) and v3 (IPv6, link-local next hops) separately. Adjacency when both ends match a non-stub clause of a same-version protocol with equal area, type, hello and dead (and, for v2, the same interface prefix); otherwise a `Down` neighbour with `area mismatch`, `network mismatch`, `network type mismatch`, `hello interval mismatch` or `dead interval mismatch`. One LSDB per (version, area): router links plus stub networks (every interface matched by a clause, `stub` and `lo` included). SPF per instance; equal cost keeps the lower first-hop router id.|
|IGP|`igp.ts`|Per router LPM of connected networks, non-blackhole static and OSPF routes (240 > 200 > 150); resolves BGP next hops one level deep and tests multihop reachability.|
|Sessions|`sessions.ts`|BGP session state per `protocol bgp` (below).|
|BGP|`bgp.ts`|Per family and prefix, a worklist of speakers (routers and IX route servers) until no Adj-RIB-In changes; 64 rounds at most.|
|Tables, FIB|`fib.ts`|Per prefix the route of highest preference (direct 240, static 200, OSPF 150, BGP 100; ties keep the earlier protocol). The FIB holds every selected usable route plus connected networks as the kernel knows them.|
|Forwarding|`forward.ts`|Delivered at a router holding the address; else LPM and on to the layer-2 neighbour holding the next hop. Outcomes `delivered`, `no-route`, `blackhole`, `loop` (TTL 64), `down`.|
|Traffic|`traffic.ts`|Flows → loads per direction (links are full duplex): `linkLoads[id] = { ab, ba }` (from end `a` to `b` and back), IX ports `inMbps`/`outMbps` (the sender's out, the receiver's in). A segment's utilisation is the load in the direction the flow travels over capacity; delivered share = worst capacity/load on the path, latency = link latencies (+50 µs per IX crossing) + 2 ms per 10 points of utilisation above 70%. `busierMbps` gives a link's busier direction (what the map, the router panel and transit billing use). Dropped flows (no route, blackhole, loop, down) still load every link and port they crossed before the drop, as real packets do; a looping flow loads each link direction or port side once.|

### Session state

For `neighbor N as A` on router R, the peer is the router owning N; its matching protocol has `neighbor` equal to
R's address for the session (`source address`, or R's address on the shared subnet). First failing check wins:

|Condition|State|Info|
|---|---|---|
|Nobody owns N, or N is unreachable|Connect|`Socket: No route to host`|
|The owner has no matching protocol|Active|`Socket: Connection refused`|
|Not directly connected and either end lacks `multihop` (or the path exceeds its TTL)|Connect|`Socket: No route to host`|
|Our `neighbor ... as` is wrong / the peer's is|Idle|`BGP Error: Bad peer AS` / `Received: Bad peer AS`|
|Passwords differ|Connect|`Error: Authentication failed`|
|`import limit` exceeded after convergence (BGP then runs once more without the session)|Idle / peer Active|`Automatic shutdown: Route limit exceeded` / `Received: Maximum number of prefixes reached`|

Error prefixes follow BIRD's error classes (`proto/bgp/bgp.c`, `bgp_err_classes`): the end that rejects the OPEN
shows `BGP Error:`, the end that receives the notification `Received:`. Negotiated families are the channels
both ends configure. An IX with a `routeServer` answers every member on its LAN: it is a transparent route
server (RFC 7947: no AS prepend, next hop kept) that exports its best route to every other member.

### BGP

- **Best path** (BIRD `bgp_rte_better`): resolvable next hop; highest local-pref; shortest AS path; lowest
  origin; lowest MED between routes from the same neighbour AS; eBGP over iBGP; lowest IGP metric; lowest
  router id (originator id for reflected routes); shortest cluster list; lowest neighbour address. Non-BGP
  routes in the table win by preference and are what BGP then exports.
- **Import**: eBGP sets `bgp_local_pref` to `default bgp_local_pref` before the filter; MED is kept. Loops are
  rejected: own AS in the path, own router id as originator id (iBGP), own cluster id in the cluster list (on
  `rr client` sessions, as BIRD).
- **Export**: a route never goes back to the session it came from. Before the export filter a non-BGP route gets
  default attributes (empty path, origin IGP as BIRD sets it, `default bgp_local_pref`, no MED, next hop = the
  local session address) so filters can set `bgp_*` on it. After the filter, eBGP prepends the local AS, drops
  local-pref, and keeps MED only when the filter set it. Next hop (BIRD `bgp_update_next_hop_ip`): `next hop self`;
  else kept when set by the filter, for iBGP, and between single-hop sessions on the same interface (IX
  third-party next hop); else the route's gateway towards iBGP or the same interface; else self. MP-BGP next
  hops of the other family use the shared interface's address or the loopback.
- **iBGP**: iBGP-learned routes go to iBGP peers only through a route reflector (source or destination session
  is `rr client`); reflection sets the originator id (the peer the route came from) and prepends the cluster id
  (`rr cluster id`, default the router id).
- **Next-hop resolution**: single-hop sessions need the next hop on a connected network; multihop sessions
  resolve it through the IGP. An unresolved route stays in the table (`iface` null), is never selected, never
  exported and never installed.
- **Convergence**: a round processes every queued speaker in id order; a changed Adj-RIB-In queues the receiver
  for the next round. After 64 rounds the prefix is listed in `NetState.oscillating`, the routers still queued log
  it, and the last round's state is kept.

### Phase-1 limitations

- Master tables only: a channel `table X` other than `master4`/`master6` is logged and treated as master.
- OSPF `export` applies to direct and static routes only; exported routes become E2 (type 2) externals with
  metric 0, always worse than intra-area routes. Among externals the closest ASBR wins (ties: lower first-hop
  router id), and the route's `igpMetric` is the distance to that ASBR.
- Each OSPF area is computed separately: no inter-area routes (a router in several areas logs it).
- No ECMP, no DR election on broadcast LANs, no `next hop self ebgp` or `next hop keep` options.

### Output

Types live in `src/net/types.ts`: `NetState { routers, sessions, oscillating, computeMs, topo }`, `RouterNet
{ router, routerId, tables, fib, ospf, logs }` (tables keyed by `formatPrefix`, best entry first), `SessionState`,
`OspfNeighbor`, `TableEntry`, `ForwardResult`/`Hop` (hops exclude the source; `addr` is the ingress interface
address for traceroute) and `TrafficResult`. Route sources in the FIB: `direct`, `static`, `ospf`, `bgp`, and
`device` (proto `kernel`) for connected networks no `protocol direct` covers.

Scenario tests in `src/net/scenarios/` build small worlds with `miniWorld` and compile real configs with
`compileAll` (`src/net/testkit.ts`). `test/network.test.ts` runs every generated AI config on five seeds:
all AI sessions Established, every AI prefix in every AI FIB, forwarding delivered, no oscillation, determinism
and timing (about 170 ms warm for 159 routers on an Apple-silicon dev machine).

## Game

`src/game/` runs the phase-1 game on top of the world and the network computation: a day-by-day sandbox with
no end state except bankruptcy. Plan: `plans/2026-12-01-bgp-tycoon-v2-05-game.md`.

### State and engine

`GameState` (`state.ts`) is plain data: the world (player routers and links live in it, AS 64512), racks,
owned routers, circuits, transit contracts, IX ports, peerings, customers, open offers, per-router config
drafts and history, events, the ledger, the score history, the log, named RNG streams and `netVersion`.
`serialize`/`deserialize` (`serialize.ts`, `GAME_VERSION = 2`; version 1 saves, from before full-duplex links and
95th-percentile transit, are rejected) write it as JSON with addresses as text, so a
saved game survives `JSON.parse(JSON.stringify())`.

An `Engine` (`engine.ts`) wraps the state with caches that are never saved: compiled configs by text, the
`NetState` of the current `netVersion` (`netOf`) and named values (`derive(e, name, key, fn)`). Anything that
changes configs, links or `ixDown` bumps `netVersion`; nothing else recomputes the network.

    const e = createEngine(seed, "easy");
    applyAction(e, { type: "orderTransit", provider, router, portMbps: 10_000, commitMbps: 3000 }); // throws ActionError
    step(e); // one day

`step` (`day.ts`) runs, in order: RPKI unlock (day 365) → events expire and start → transit samples → on bill days
(30, 60, …) new offers, then bills and booked revenue → traffic and daily revenue accrual → score and churn →
bankruptcy.
`applyAction` runs on a copy of the state, so a rejected action leaves the state byte-identical; structural
actions then regenerate counterpart AI configs and the player's configs per difficulty (`syncConfigs`).

### Actions

|Action|Effect|
|---|---|
|`rentRack { datacenter }` / `releaseRack`|A rack holds up to 4 routers.|
|`buyRouter { datacenter, model }` / `sellRouter`|Needs a rack with space; selling refunds 50%.|
|`orderCircuit { a, b, mbps }` / `cancelCircuit`|Cross-connect, metro or long haul between two player routers, by location, at a speed of `PORT_SPEEDS_MBPS`.|
|`resizeCircuit { circuit, mbps }`|A backbone circuit (link id) up or down, at once, no setup fee; the next bill charges the new monthly price. Interfaces keep their names.|
|`joinIx { ix, router, speedMbps }` / `leaveIx`|10G or 100G port; a router elsewhere in the IX city pays a metro hop. Adds the route-server session.|
|`orderTransit { provider, router, portMbps, commitMbps }` / `cancelTransit`|Tier 1 or 2 with a router in the city; a port of `PORT_SPEEDS_MBPS` (the link capacity) and a commit in 100 Mbps steps up to the port. Adds a link and a `p2c` relation and regenerates the provider's config.|
|`resizeTransit { provider, portMbps?, commitMbps? }`|Changes the port, the commit or both, at once, no setup fee. The period's commit is billed pro rata by days; a new port re-sizes the link and the circuit price.|
|`requestPeering { asn, via: { ix } \| { pni } }` / `cancelPeering`|Accepted by policy: open always, selective with ≥3 customers, restrictive with ≥10. PNI is a 10G circuit.|
|`acceptOffer { offer, router }` / `declineOffer`|Wires the customer: link, `p2c` relation, regenerated customer config.|
|`applyConfig { router, text }` / `rollbackConfig { router, index }`|Compiles with BIRD 2 (`roa_check` locked until RPKI unlocks); errors throw with diagnostics; history keeps 50 per router.|

Interfaces on player routers are created on demand from the model's ports: 10G ports run services up to 10G,
fast ports (`ports100g`) any service up to the model's `fastPortMbps` (100G; 400G on the large model). A service
up to 10G takes a 10G port, or a fast port once those are used; a faster one needs a fast port. An interface's
`speedMbps` is the service speed. Running out is an `ActionError`. Player infrastructure and customer links take
addresses from the player's first `/24` and `/48`, transit links from the provider's range, IX ports from the LAN.

### Balance

Money is in cents (`balance.ts`); recurring prices are per month, billed in full on every bill day.

|Item|Price|
|---|---|
|Start cash|$250,000|
|Rack|$2,250|
|Router|small $8,000 · medium $40,000 · large $180,000 (one-off; the starting router is free)|
|Power|$0.225/kWh × model draw (150 / 450 / 1,500 W) × 720 h|
|Cross-connect|$500 setup + $300|
|Metro circuit|$1,000 setup + $2,250 per 10G unit|
|Long-haul circuit|$18 per km per 10G unit|
|IX port|10G $800 · 100G $3,500|
|Transit|commit × commit rate (tier 1 $0.60/Mbps, tier 2 $1.00/Mbps) + max(0, 95th percentile − commit) × burst rate (1.25 × commit rate); no port fee beyond the circuit|
|Customers|each offer carries its own price, $1.50–$4.00/Mbps|

Speeds (`PORT_SPEEDS_MBPS`): 1G, 10G, 25G, 40G, 100G, 400G. A 10G unit is a started 10G from 10G up and a
fraction below (1G is a tenth).

**Transit billing** (`billing.ts`): every day the transit link's load in its busier direction (at most the port)
is sampled. On a bill day the samples of the period are sorted descending, the top `floor(n × 5%)` dropped
and the next one is the 95th percentile: with 30 samples one spike day is free. The commit is billed pro rata by
days at each commit of the period (a contract ordered mid-period pays a full month, like every other asset); the
burst compares the 95th percentile with that day-weighted commit. Ledger lines: `Transit commit` and
`Transit burst (95th: N Mbps)`.

**Traffic** (`traffic.ts`): every content and hosting AS sends to every eyeball AS. Per-AS volumes are drawn
once (2–12 Gbps; hosting a quarter) and grow 2% per month; 30% of each flow is IPv6. A customer adds its
contracted Mbps, half outbound starting at the player router the customer connects to and half inbound ending at that router's loopback,
spread over the 5 largest ASes: the player carries it, not the customer's other providers. Flows are routed
with `routeFlows` and cached until `netVersion`, the month or the active events change.

**Revenue** accrues daily per customer, `price × mbps / 30 × min(1, deliveredShare / 0.95)`, and is booked on
bill days. The delivered share is 0 while the customer's session is down.

**Offers** (`offers.ts`): on each bill day, `round(score / 250)` plus 0–3 extra offers from eyeball and hosting
ASes with a router in a city where the player has one, at most one per AS. Each asks for 10–40% of the AS's
current traffic, rounded up to 100 Mbps, with `default` or `full` routes, and expires after 30 days. A customer
with a delivered share below 95% for 14 consecutive days churns; the first bad day of a streak logs a warning
with the delivered share.

**Bankruptcy**: cash below zero for 60 consecutive days ends the game. A truly idle game pays $2,322.90 a month
(rack and power of the starting medium router): cash goes negative on day 3240 and the game ends on day 3300.

A scripted Easy year (seed `scripted-2`: 10G tier-1 transit, a 10G IX port over a metro hop, the first two
offers of 700 and 3,300 Mbps) books $97.6k revenue against $91.2k of bills and ends with $256.4k. Across seeds
the same script ends between about −$39k and +$60k for the year: two customers carry a home-city setup only
when they are large enough.

### Events

Each kind is rolled daily with its monthly chance / 30, × 1.5 on Hard (`events.ts`). An event covers days
`[start, end)` and its expiry restores exactly what it changed; a target already under an event is not picked.

|Event|Effect|Chance / month|Days|
|---|---|---|---|
|Fibre cut|one up link, any owner, goes down|35%|2–7|
|IX outage|the IX LAN is down (`ixDown`)|6%|1–2|
|Route leak|a multi-homed AI router's `export_to_peer_*` filters become `export all;`|12%|2–5|
|Hijack|a `bad` AS originates a /24 of the player's or a player customer's space as a blackhole route and exports it; the first hijack unlocks RPKI|10%|2–5|
|DDoS|5× a customer's contracted traffic from the `bad` ASes toward it (does not count toward its share)|10% (needs a customer)|1–3|

Every event logs an alert whose `explain` names the BIRD-level fix: redundant paths and iBGP over loopbacks,
prefix filters on customer sessions, `roa_check` once unlocked, a blackhole community toward the upstream.

### Score

Five daily components, each 0–1000 (`score.ts`); the displayed score is the mean total of the last 30 days.

|Component|Weight|Daily value|
|---|---|---|
|Availability|30%|mbps-weighted delivered share of customer traffic × 1000 (1000 without customers)|
|Latency|15%|mean over delivering customers of `min(1, ideal / actual)` × 1000, so anything at or faster than the ideal scores 1000; ideal is 1.5 × the straight-line latency between the endpoint cities (10 µs per km)|
|Stability|15%|1000 − 100 per oscillating prefix touching the player − 50 per player session that changed state since yesterday|
|Security|20%|1000 − 300 per prefix outside the player's cone that a provider or peer holds from the player − 200 per player best route whose origin does not own the block|
|Financial|20%|1000 when this month's recurring profit ≥ 0; else linear in runway, 0 at 1 month, 1000 at 12|

The network-only checks (sessions, oscillation, security) are cached per `netVersion`.

### Difficulty

- **Easy**: the generator writes and applies every player router's config after each structural action.
- **Normal**: structural actions append a commented snippet (router skeleton, OSPF interface, iBGP, transit,
  peer or customer session with starter filters) to the router's draft; nothing applies until the player
  applies it. The first router starts with a commented minimal config.
- **Hard**: blank configs, nothing generated, event chances × 1.5.

On a dev machine (Apple silicon) a scripted Easy day takes about 0.2 ms when nothing changed and about 210 ms
(max about 310 ms) when the network is recomputed.

## CLI and config diff

`runCommand(net, world, router, line)` (`src/cli/`) answers one BIRD 2 CLI line in BIRD's output shape;
keywords may be abbreviated (`sh ro`), anything else returns `syntax error, unexpected <token>`.

|Command|Output|
|---|---|
|`show protocols [all] [name]`|`Name Proto Table State Since Info` in config order (the applied `bird.conf`); `all` adds neighbour, channel, filters and route counts|
|`show route [all] [count] [for <ip\|prefix>] [<prefix>] [table master4\|master6] [protocol <name>]`|`<prefix> unicast [<proto> <since>] * (<pref>) [AS<n>i] via <ip> on <iface>` per table entry, alternatives below the best; `all` adds `BGP.*` attributes; `for` picks the longest matching network in the table; `table` limits the output to one table|
|`show ospf neighbors [name]`|Router ID, state, interface and neighbour address per OSPF protocol; down neighbours carry the mismatch reason|
|`show ospf state [name]`|Per OSPF protocol and area: every router reachable over Full adjacencies, nearest first, with `distance` and `router <id> metric <cost>` per adjacency|
|`show interfaces`|State, flags and addresses per interface|
|`help`|The command list (`HELP`)|

There is no clock inside a day, so `Since` is always `00:00:00`. OSPF routes omit BIRD's `I`/`E2` type and
advertising router, which `RouteAttrs` does not carry; `show ospf state` lists no stub networks, which the network
state does not keep per router.

`diffLines(a, b)` returns Myers' shortest edit script as `DiffLine[]` (`{ op: " " | "+" | "-"; text }`, every line
of both texts); `formatUnified(lines)` renders it as a unified diff (`--- a`/`+++ b`, 3 lines of context), empty
when nothing changed.

## Tests

    bun test packages/engine

Shared invariants live in `test/invariants.ts` and run on the staged pipeline (`test/pipeline.ts`) and on the
final world.
