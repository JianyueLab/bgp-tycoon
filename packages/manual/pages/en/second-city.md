---
title: Walkthrough - a second city
section: Business
order: 7
topics: tutorial-second-city, dual-homing, hot-potato, cold-potato
---
Chapter 6 opens a second city: a [remote datacenter](remote-datacenter.md) hundreds of kilometres away, a long-haul circuit to reach it, a transit upstream there and a customer that wants a circuit in each city. It ends with a fibre cut. This walkthrough follows the chapter step by step. The examples use the second city Vossberg (site `vsb1`, router `br1.vsb1`), home routers `br1.ald1` and `br2.ald1` and AS207257; use the names and addresses in your own mail.

## 1. A router in the second city

In the [Catalogue](app-catalogue.md), choose the remote datacenter as the destination and order an r-small, LR optics and patch cables. Delivery takes 3 working days. Nobody of yours works there, so every action in [DCIM](app-dcim.md) on that site becomes a [remote hands](remote-hands.md) ticket: install the router first, then, when the completion mail arrives, connect both power supplies to feeds A and B. One job in ten goes wrong; check each one in DCIM before you go on.

## 2. A long-haul circuit

Each carrier sells the same route between your two datacenters over its own fibre: see [Long-haul circuits](carrier-portal.md). The direct route is dear and has the shortest delay; the long way round is cheap and slow. Lead times run to several weeks, so order early. The order mail and the two LOAs name the cross-connect and the panel port at each end.

One circuit is enough to connect the cities. A second one, from another carrier on another route, keeps the backbone up when a fibre is cut. That is diversity: two circuits from the same carrier often share a duct, and one digger takes out both.

## 3. OSPF and iBGP across the cities

Patch both ends now, with an LR optic of the circuit's speed, so the link comes up the day the carrier hands the circuit over. Give each end an address of a /31 and put a loopback on the new router:

```networkd 30-eth3.network
[Match]
Name=eth3

[Network]
Address=10.0.13.1/31
Address=fd00:13::1/127
```

The new router runs OSPF on the circuit, with a higher cost than links inside a city, and iBGP to the loopback of every home router. On each home router, add the matching iBGP session, and add the circuit's interface to area 0 of the OSPF protocol you already run: a second OSPF protocol would be a separate domain, and the home routers would not learn each other's routes through it.

```bird
router id 185.232.112.4;
protocol device {}
protocol kernel { ipv4 { export all; }; }
protocol direct { ipv4; ipv6; interface "lo"; }
protocol static { ipv4; route 185.232.112.0/24 blackhole; }
filter announce { if source = RTS_STATIC then accept; reject; }

protocol ospf v2 core {
  area 0 {
    interface "eth3" { cost 100; };
    interface "lo" { stub; };
  };
}

protocol bgp ibgp_br1 {
  local as 207257;
  neighbor 185.232.112.1 as 207257;
  source address 185.232.112.4;
  ipv4 { import all; export all; next hop self; };
}

protocol bgp ibgp_br2 {
  local as 207257;
  neighbor 185.232.112.2 as 207257;
  source address 185.232.112.4;
  ipv4 { import all; export all; next hop self; };
}
```

`birdc show ospf neighbors` shows the far router Full once the circuit is up, and `ping` across it shows the delay of its route.

## 4. Upstream in the second city

The second city's upstream delivers its port as a cross-connect on the remote datacenter's first panel, port 1. Have remote hands patch it to the router, put the addresses from its mail on that port and bring up one session per family, exactly as with your [first upstream](first-upstream.md). Export only your own and your customers' routes:

```bird
filter announce { if source = RTS_STATIC then accept; reject; }

protocol bgp vlt {
  local as 207257;
  neighbor 91.207.55.10 as 41234;
  ipv4 { import all; export filter announce; };
}
```

## 5. A customer in both cities

A dual-homed customer has one circuit in each city and the same AS on both. When it signs, the Mail action sends both LOAs, one to each datacenter. Deliver each cross-connect to a free panel port in its datacenter and patch it: at home to a home router, in the second city to the router there. Add the customer's AS to your as-set and its prefixes to the announce filter on every router, then run one session per family on each leg with the usual [import filter](provisioning.md#5-configure-the-sessions):

```bird
protocol bgp cust_c6_b {
  local as 207257;
  neighbor 10.255.6.3 as 202997;
  ipv4 { import where net ~ [ 31.172.6.0/24 ]; export all; };
}
```

The customer is up in both cities once a router in each has its prefixes. If either city loses its link, the other still carries the customer.

## 6. Hot or cold potato

With routers in two cities, you decide where traffic leaves your network:

|Policy|What happens|How|
|---|---|---|
|Hot potato|Each city hands traffic to its own upstreams as soon as it can. The circuit carries little.|Give the second city's upstream the same local-pref as your preferred upstream at home.|
|Cold potato|All traffic leaves through one city's upstreams; the other city's traffic is hauled over the backbone.|Keep the far upstream at a lower local-pref, and send the dual-homed customer a lower MED on the leg in the exit city.|

Local-pref decides which way your routers leave ([best path selection](bgp.md#best-path-selection)). MED is the customer's side of it: both legs come from the same AS, so the customer's router compares their MEDs and sends its traffic into the leg with the lower one. Check the result with `birdc show route for <address> all` on each router. Your choice counts only while every upstream is working: on an upstream's maintenance day, or while it has a fault, routes go around it whatever you chose, so the choice is read once it is back.

```bird
filter med_near { bgp_med = 10; accept; }
filter med_far { bgp_med = 50; accept; }

protocol bgp cust_c6 {
  local as 207257;
  neighbor 10.255.6.1 as 202997;
  ipv4 { import where net ~ [ 31.172.6.0/24 ]; export filter med_near; };
}
```

The leg in the other city exports with `med_far`.

## 7. The cut

Sooner or later a digger finds the fibre. Both ends of the circuit lose light, OSPF drops the adjacency and the iBGP sessions across the circuit go down. What happens next depends on what you built:

- With a second, diverse circuit, OSPF moves to it and nothing else changes: traffic stays on your backbone.
- With one circuit, each city is on its own. A dual-homed customer stays reachable, because each city's upstream still hears its prefix from the leg in that city. A customer connected in one city only loses the Internet behind the other city's upstream.

Raise a [supplier ticket](app-tickets.md#supplier-tickets) with the carrier at once: it splices the fibre within its SLA once it knows, and much later if nobody tells it. The chapter is done when the customer stays reachable from every upstream for the whole cut. An upstream down for its own maintenance or fault does not count against you.
