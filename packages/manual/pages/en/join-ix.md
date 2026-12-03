---
title: Walkthrough - joining the IX
section: Business
order: 4
topics: tutorial-ix, route-servers
---
Traffic between your network and the networks at the local Internet exchange crosses your transit links, and you pay for every megabit of it. This walkthrough joins the exchange, peers over its route servers and bilaterally, and makes sure the traffic takes the IX. The examples use the Aldermere Internet Exchange (AMIX) and AS207257; use the names and addresses in your own mail. For the concepts, see [Internet exchanges and peering](ix.md).

## 1. Apply for a port

Open the member portal (`my.amix.net`) in the [Browser](app-browser.md) and go to **Ports**. Choose the router, a free port with no optic or cable in it, and the speed: a 10G port takes an SFP+ LR optic. The setup fee is paid at once; the monthly fee starts the day the port goes live.

The exchange answers by mail with your addresses on its peering LAN, the route servers' addresses and a cross-connect it has ordered to your datacenter.

## 2. Patch the cross-connect

The cross-connect arrives in the meet-me room like a customer's. In [DCIM](app-dcim.md), click a free port on the patch panel in your router's rack and deliver the cross-connect there (a [remote hands](remote-hands.md) job). Insert an LR optic in the router port you applied with and patch it to the panel port the cross-connect really landed on. The port goes live the next morning, and the exchange mails to say so.

## 3. Route-server sessions

Put your LAN addresses on the port:

```networkd 50-eth8.network
[Match]
Name=eth8

[Network]
Address=185.1.53.147/24
Address=2001:7f8:d8::93:1/64
```

Everything that comes in at an exchange needs a filter. Never accept a default route, your own prefixes or anything longer than /24 (IPv4) or /48 (IPv6) from a peer: one wrong announcement would pull your own traffic away. Then run one session per family with each route server, importing through those filters and exporting only your own and your customers' routes, the announce filter your upstream sessions already use:

```bird
# already in bird.conf: the announce filter of your upstream sessions
filter announce { if source = RTS_STATIC then accept; reject; }

filter ix_in4 {
  if net = 0.0.0.0/0 then reject;
  if net ~ [ 185.232.112.0/24+ ] then reject;
  if net ~ [ 0.0.0.0/0{25,32} ] then reject;
  accept;
}

filter ix_in6 {
  if net = ::/0 then reject;
  if net ~ [ 2a0e:b7c0:100::/48+ ] then reject;
  if net ~ [ ::/0{49,128} ] then reject;
  accept;
}

protocol bgp amix_rs1 {
  local as 207257;
  neighbor 185.1.53.1 as 53236;
  ipv4 { import filter ix_in4; export filter announce; };
}

protocol bgp amix_rs1_v6 {
  local as 207257;
  neighbor 2001:7f8:d8::fffc:1 as 53236;
  ipv6 { import filter ix_in6; export filter announce; };
}

protocol bgp amix_rs2 {
  local as 207257;
  neighbor 185.1.53.2 as 53236;
  ipv4 { import filter ix_in4; export filter announce; };
}

protocol bgp amix_rs2_v6 {
  local as 207257;
  neighbor 2001:7f8:d8::fffc:2 as 53236;
  ipv6 { import filter ix_in6; export filter announce; };
}
```

The route servers accept from you only what your IRR data covers: your route objects and your as-set, as your upstreams do (see [RIR and IRR](registry.md#irr-objects)). `birdc show protocols` should list all four sessions as Established, and `birdc show route protocol amix_rs1` the members' prefixes, each with the member's own AS as the whole path.

The game checks your filter by offering your import policy a default route and your own prefix: a session that accepts either does not count.

## 4. Bilateral peering

Some members do not use the route servers, and others prefer a direct session. On the portal's **Members** page, click **Request peering** next to a member. Members answer by mail within two working days, from their peering coordinator:

- **open** members accept;
- **selective** members accept networks above a traffic threshold, and decline smaller ones with the threshold in their reply; ask again when you have grown;
- **restrictive** members do not peer with new networks.

A member that accepts configures its side and mails its addresses. Add one session per family to its LAN address, with the same filters:

```bird
# already in bird.conf from step 3: the announce and IX filters
filter announce { if source = RTS_STATIC then accept; reject; }
filter ix_in4 { if net = 0.0.0.0/0 then reject; if net ~ [ 185.232.112.0/24+ ] then reject; if net ~ [ 0.0.0.0/0{25,32} ] then reject; accept; }
filter ix_in6 { if net = ::/0 then reject; if net ~ [ 2a0e:b7c0:100::/48+ ] then reject; if net ~ [ ::/0{49,128} ] then reject; accept; }

protocol bgp amix_as47050 {
  local as 207257;
  neighbor 185.1.53.13 as 47050;
  ipv4 { import filter ix_in4; export filter announce; };
}

protocol bgp amix_as47050_v6 {
  local as 207257;
  neighbor 2001:7f8:d8::d:1 as 47050;
  ipv6 { import filter ix_in6; export filter announce; };
}
```

## 5. Peering before transit

The members buy transit too, so your upstreams carry their prefixes as well, with the upstream's AS in front. If you gave one upstream a local preference of 200 (see [Several upstreams](transit.md#several-upstreams)), its routes beat the exchange's, which have the default 100: `birdc show route for 158.181.48.0/20 all` shows the transit route first. The highest local preference wins before the path length is even looked at (see [Best path selection](bgp.md#best-path-selection)).

Give routes from the exchange a local preference above every transit route, in both import filters:

```bird
filter ix_in4 {
  if net = 0.0.0.0/0 then reject;
  if net ~ [ 185.232.112.0/24+ ] then reject;
  if net ~ [ 0.0.0.0/0{25,32} ] then reject;
  bgp_local_pref = 300;
  accept;
}
```

A common order is customers first, then peers, then transit.

## 6. Watch the share

[Monitor](app-monitor.md) shows the IX port next to the transit links. The portal's peering share is the IX port's traffic as a part of all external traffic (transit plus IX), each link counted in its busier direction. Members' traffic moves to the IX once they have a route to you there, and your customers' traffic to members moves once your best route to them is the exchange.

Transit is billed on the 95th percentile (see [Transit billing](billing.md)). Traffic that moves to the IX lowers it: you pay less burst at once, and at renewal you can commit to less. The port costs a flat monthly fee whatever it carries.
