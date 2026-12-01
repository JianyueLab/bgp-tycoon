# @bgp-tycoon/engine

Router-level engine for bgp-tycoon v2. So far it holds the world generator: `generateWorld(seed)` returns a
`World` (types in `@bgp-tycoon/core`) with cities, datacenters, IXes, ASes, routers, links, IX memberships and
a generated `bird.conf` for every AI router. The same seed gives a deep-equal world and byte-identical configs.

Spec: `specs/2026-12-01-bgp-tycoon-v2-design.md` §2–§3. Plan: `plans/2026-12-01-bgp-tycoon-v2-03-world.md`.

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
|eyeball|18||home, 14 of them + 1|one per city (1–2)|small|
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

## Tests

    bun test packages/engine

Shared invariants live in `test/invariants.ts` and run on the staged pipeline (`test/pipeline.ts`) and on the
final world.
