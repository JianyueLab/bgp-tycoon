---
title: Walkthrough - the acquisition
section: Business
order: 10
topics: tutorial-acquisition, migration, interconnect
---
Chapter 7 buys a company: the CEO proposes it, you check it ([due diligence](due-diligence.md)), agree a price ([buying a company](acquisitions.md)) and then move its network into yours without a single customer noticing. This walkthrough follows the migration step by step. The examples use the target Kestrel Valley Internet (AS15623, `185.112.148.0/22` and `2a0b:7e40::/32`, routers `edge1.klm1` and `edge2.klm1` with loopbacks `185.112.148.1` and `185.112.148.2`), your router `br1.ald1` (loopback `185.232.112.1`) and your AS207257; use the names and addresses in your own mail.

## The order of the steps {#the-order-of-the-steps}

Every step is checked on the network, and every morning of the migration the CTO checks that each of the target's customers still reaches the Internet and back. A customer cut off on a morning counts against the migration's grade:

|Customer-mornings cut off|Grade|
|---|---|
|None|A|
|Up to 3|B|
|Up to 10|C|
|More|D|

The order below keeps every customer up: their routers keep the same neighbor and the same AS all along, and the old transit carries them until your backbone can.

## 1. Interconnect the networks {#1-interconnect-the-networks}

Once the deal closes, the carriers' portals sell circuits to the target's site, from home and from your second city ([long-haul circuits](carrier-portal.md)). Order one; ship LR optics and patch cables to both sites. At the target's site every job is a [remote hands](remote-hands.md) ticket: land the circuit on a free port of the first router, next to its transit port.

Give each end an address of a /31 and a /127:

```networkd 70-eth8.network
[Match]
Name=eth8

[Network]
Address=10.0.30.0/31
Address=fd00:30::/127
```

Then eBGP between the two ASNs, one session per family. Your side imports what the target sends and exports nothing yet:

```bird
protocol bgp acq_klm1 {
  local as 207257;
  neighbor 10.0.30.1 as 15623;
  ipv4 { import all; export none; };
}

protocol bgp acq_klm1_6 {
  local as 207257;
  neighbor fd00:30::1 as 15623;
  ipv6 { import all; export none; };
}
```

On the target's first router, a group towards you that exports only the target's own prefixes and its customers', with itself as next hop. The router already has its AS, the `all-customers` prefix list and the `from-transit` policy; the first lines are those, for reference:

```vendorx
set routing-options autonomous-system 15623
set policy-options prefix-list all-customers 31.172.201.0/24
set policy-options policy-statement from-transit then accept
set interfaces xe-0/0/45 description "interconnect: ald1"
set interfaces xe-0/0/45 unit 0 family inet address 10.0.30.1/31
set interfaces xe-0/0/45 unit 0 family inet6 address fd00:30::1/127
set policy-options policy-statement to-player term own from route-filter 185.112.148.0/22 exact
set policy-options policy-statement to-player term own from route-filter 2a0b:7e40::/32 exact
set policy-options policy-statement to-player term own then next-hop self
set policy-options policy-statement to-player term own then accept
set policy-options policy-statement to-player term customers from prefix-list all-customers
set policy-options policy-statement to-player term customers then next-hop self
set policy-options policy-statement to-player term customers then accept
set policy-options policy-statement to-player then reject
set protocols bgp group player type external
set protocols bgp group player peer-as 207257
set protocols bgp group player import from-transit
set protocols bgp group player export to-player
set protocols bgp group player neighbor 10.0.30.0
set protocols bgp group player neighbor fd00:30::
```

The sessions come up the day the carrier hands the circuit over.

## 2. local-as for the customers {#2-local-as-for-the-customers}

Now the target's routers run your AS. Their customers' routers still peer with AS15623 and must not notice: give the customer group [local-as](vx-local-as.md) 15623. `private` keeps AS15623 off the routes the customers send you; `no-prepend-global-as` keeps your AS off the routes you send them, so they see exactly what they saw before. The transit stays on AS15623 for now, and the group towards you becomes iBGP. On the first router, `cluster` makes it a route reflector for you, so the second router's customers reach you through it:

```vendorx
set routing-options autonomous-system 207257
set protocols bgp group customers type external
set protocols bgp group customers local-as 15623 private no-prepend-global-as
set protocols bgp group transit type external
set protocols bgp group transit peer-as 43219
set protocols bgp group transit local-as 15623
set protocols bgp group player type internal
set protocols bgp group player cluster 185.112.148.1
```

Change both routers in one go: while one runs AS207257 and the other AS15623, the iBGP session between them is down and the second router loses the transit. `delete protocols bgp group player peer-as` removes the old peer AS from the group towards you. On your side, the same sessions become iBGP and export your routes:

```bird
protocol bgp acq_klm1 {
  local as 207257;
  neighbor 10.0.30.1 as 207257;
  ipv4 { import all; export all; next hop self; };
}
```

`show bgp neighbor` on either router shows each customer session's `Local AS: 15623 Local System AS: 207257`.

## 3. The backbone {#3-the-backbone}

Run OSPF on the interconnect, with cost 100 like your long-haul links, in the area 0 you already run, so the loopbacks reach each other. Then iBGP between the loopbacks: each of the target's routers with your router, next hop self.

```bird
protocol ospf v2 core {
  area 0 {
    interface "eth3" { cost 10; };
    interface "eth8" { cost 100; };
    interface "lo" { stub; };
  };
}

protocol bgp ibgp_edge1 {
  local as 207257;
  neighbor 185.112.148.1 as 207257;
  source address 185.232.112.1;
  ipv4 { import all; export all; next hop self; };
}
```

On the target's routers (the OSPF line on the first one only):

```vendorx
set routing-options autonomous-system 207257
set protocols ospf area 0.0.0.0 interface xe-0/0/45.0 metric 100
set protocols bgp group core type internal
set protocols bgp group core neighbor 185.232.112.1 local-address 185.112.148.1
```

`show ospf neighbor` on the first router shows yours Full; `show bgp summary` on each shows the session with your loopback Established.

## 4. Prefixes from our AS {#4-prefixes-from-our-as}

The target's prefixes now come from AS207257, and its customers' through you:

1. In the [RIR portal](registry.md), add ROAs and route objects for both prefixes with origin AS207257, and the customers' ASNs to your as-set. The customers' own route objects came with the purchase.
2. Add the prefixes to the announce filter of the router with the interconnect.
3. The next morning, when the new ROAs have reached the [RPKI](rpki.md) caches, delete every ROA and route object that names AS15623, and drop the target's transit: nothing may reach an upstream through AS15623 any more.

```bird
filter announce {
  if source = RTS_STATIC then accept;
  if net ~ [ 185.112.148.0/22 ] then accept;
  if net ~ [ 2a0b:7e40::/32 ] then accept;
  if net ~ [ 31.172.201.0/24 ] then accept;
  reject;
}
```

```text
noc@edge1> configure
noc@edge1# delete protocols bgp group transit
noc@edge1# commit
commit complete
```

Do it the other way round and the upstreams drop the prefixes until the caches catch up: the target's own space goes dark for a day.

## 5. Retire the old AS {#5-retire-the-old-as}

In the RIR portal's Resources, return AS15623; the registry refuses while anything still uses it ([returning the old AS](due-diligence.md#returning-the-old-as)). The customers' local-as does not count. Then give notice on the target's upstream contract in [Finance](app-finance.md) under Contracts: it is not renewed, and the day after its last day the upstream ceases its cross-connect.

That ends the chapter. The CTO grades the migration, and the [board](board.md) holds its final review five working days later.
