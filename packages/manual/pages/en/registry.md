---
title: RIR and IRR
section: Concepts
order: 7
topics: rir, irr, route-object, as-set
---
Addresses are handed out by regional Internet registries (RIRs). Each RIR keeps a database of who holds which block, and most also run an Internet Routing Registry (IRR) where networks publish which AS originates which prefix.

## Applying for addresses

You apply for a block in the RIR portal ([Browser](app-browser.md)): the family, the size, and a justification that says what the addresses are for. The RIR answers by mail in 3 to 5 working days.

|Rule|In the game|
|---|---|
|Justification|at least 40 characters|
|Size|IPv4 `/20` to `/24`, IPv6 `/32` to `/48`|
|Limit|at most twice what you already hold in the family, plus one block (`/24` or `/48`)|

When an application breaks a rule, the RIR asks for more information. Reply in the portal with a fuller justification or a smaller size, and it reviews the application again. An approved block is added to your allocations.

A new block is not usable on the Internet until you register it, because upstreams filter what you announce.

## IRR objects

|Object|Says|
|---|---|
|`route`, `route6`|this prefix is originated by this AS|
|`as-set`|these AS numbers are behind this network, usually its customers|

Your upstreams and the IX route servers build their import filters for your sessions from IRR data. For each `route` or `route6` object they accept that exact prefix when the AS path ends in its origin, and the origin is your AS or a member of your as-set. Everything else is dropped:

- a prefix with no route object,
- a more specific prefix than the route object,
- a prefix whose origin AS is not yours or in your as-set,
- a route that is RPKI invalid against the ROAs the upstreams' RPKI caches published that morning (see [RPKI](rpki.md)).

The filters are rebuilt the moment you change an object, so the effect on the network is immediate: a prefix that loses its route object stops reaching the Internet through that upstream. ROAs are the exception: they count from the caches' next publication, the following morning. Before you announce a new prefix, create its route object and ROA. When a customer starts announcing its own prefixes through you, add its AS to your as-set so your upstreams accept them.

## Example

You hold `185.232.112.0/24` and are approved for `172.20.0.0/24`. Your upstreams accept `185.232.112.0/24` from day one, but drop `172.20.0.0/24` until you create a `route` object for it with origin AS207257. A ROA for `172.20.0.0/24` with origin AS207257 and maximum length 24 makes it RPKI valid.
