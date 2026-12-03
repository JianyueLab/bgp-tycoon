---
title: Blackholing and DDoS
section: Concepts
order: 9
topics: blackhole, blackholing, ddos, scrubbing, rfc7999
---
A volumetric DDoS attack sends more traffic towards one address than the links on the way can carry. The flood arrives through your upstreams, so it fills your port to the upstream before it reaches the customer. Dropping it on your own router does not help: by then the link is already full, and every other customer behind it suffers too.

There are two ways to stop it before it reaches you:

- **Blackholing**: you ask the upstream to drop all traffic to the attacked address in its own network. The address goes dark, everything else works again.
- **Scrubbing**: the upstream cleans the traffic for a prefix, drops the attack and delivers the rest. Nothing goes dark, but it costs money.

## The BLACKHOLE community {#the-blackhole-community}

RFC 7999 defines a well-known BGP community for blackholing: `65535:666`, called BLACKHOLE. You announce a more specific route for the attacked address, usually a host route (`/32` in IPv4), tagged with it. An upstream that supports blackholing:

- accepts the more specific route, though its prefix filter would normally drop anything longer than your registered prefix, as long as it lies inside a prefix registered to you or to one of your customers,
- adds `NO_EXPORT` (`65535:65281`) to it, so it goes no further,
- sends all traffic for it to a discard route in its own network.

Without the community, the upstream's filter drops the host route like any other more specific, and nothing changes.

## Announcing a blackhole route {#announcing-a-blackhole-route}

Put the attacked address in the routing table with a static discard route, and tag it on the way out to the upstream. In this example the attacked host is `185.232.112.10`:

```bird
define OWN4 = [ 185.232.112.0/24 ];

protocol device {}

protocol static {
  ipv4;
  route 185.232.112.0/24 blackhole;
}

protocol static ddos {
  ipv4;
  route 185.232.112.10/32 blackhole;
}

filter to_upstream {
  if net = 185.232.112.10/32 then {
    bgp_community.add((65535, 666));
    accept;
  }
  if net ~ OWN4 then accept;
  reject;
}

protocol bgp bit {
  local as 207257;
  neighbor 212.103.28.48 as 25834;
  ipv4 { import all; export filter to_upstream; };
}
```

Announce it to the upstream the attack comes through; to be safe, to every upstream. The attacked address can be a customer's: the customer's prefix must be registered (its route object in the IRR, its AS in your as-set), as it already is for the upstream to accept the customer's prefix at all. See [RIR and IRR](registry.md).

Check it:

- `birdc show route for 185.232.112.10` on your router shows the static `blackhole` route.
- `birdc show route all for 185.232.112.10/32 export bit` shows the route as the export filter sends it, with `BGP.community: (65535,666)`.
- In Monitor, the upstream link and the customer's link empty again.

When the attack is over and the customer wants the address back, remove the `ddos` protocol and run `birdc configure`.

## Scrubbing {#scrubbing}

Your transit suppliers sell on-demand scrubbing in their portals, under **DDoS protection** in the [Browser](app-browser.md#supplier-portals). An order protects one IPv4 prefix in your space or a live customer's for 7 days and is charged when you place it. It cleans only the attack traffic that enters that supplier's network: order it from the upstream the attack comes through.

## Which one to use {#which-one-to-use}

|Blackholing|Scrubbing|
|---|---|
|free|costs money per order|
|the attacked address is unreachable while it lasts|the attacked address keeps working|
|needs a config change on your routers|an order in a portal|
|works at every upstream you announce it to|works only at the upstream you order it from|
