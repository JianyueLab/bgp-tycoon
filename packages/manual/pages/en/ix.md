---
title: Internet exchanges and peering
section: Concepts
order: 5
topics: ix, peering
---
Transit costs money for every megabit. Peering is cheaper: two networks exchange traffic for each other's own customers, usually for free.

## Peering

In a peering session each side exports only its own routes and its customers' routes, never routes from its providers or other peers. Each side receives a small part of the Internet: the peer's own network. Everything else still goes through transit. Give peer routes a higher local preference than transit routes, so traffic to the peer takes the cheap path.

## Internet exchanges

An Internet exchange (IX) is a shared switch in a datacenter. Each member connects one port to it and gets an address in the exchange's peering network. Over that one port a member can peer with any other member, with no new cables. You pay for the port.

Most IXs run route servers. A route server collects routes from every member and passes them on, so a single BGP session (or two, for redundancy) gives you routes from every member that uses it. Route servers do not insert their own AS into the path.

Filter what you receive at an IX carefully: only accept the prefixes a member is entitled to announce, and never accept a default route or your own prefixes.

## In the game

The AMIX member portal, `my.amix.net` in the [Browser](app-browser.md), lists the members with their peering policies, the route servers and the port prices. Its route servers build their filters from IRR data as upstreams do; see [RIR and IRR](registry.md#irr-objects).

Joining the exchange step by step, from the port application to peering that beats transit, is in [Walkthrough - joining the IX](join-ix.md).
