---
title: Route leaks
section: Business
order: 3
topics: leak, route-leak, hijack
---
Customers make mistakes too. A typo in a customer's router configuration can announce a prefix that belongs to someone else. If you accept it, your routers send that traffic to the customer instead of its real owner, and your upstreams may pass the mistake on to the whole Internet. This is a route leak, and to the owner of the prefix it looks like a hijack.

## How it happens in the game

A live customer whose sessions accept more than its own prefixes will, sooner or later, announce `192.0.2.0/25`, part of Upstream A's network. When it does:

- your routers prefer the more specific route and send traffic for it to the customer,
- Upstream A's NOC writes to complain, and a high-priority security ticket opens,
- you get a security mark, and your reputation drops by 10%.

The ticket is resolved as soon as the leaked prefix no longer reaches your routing table. The customer notices and fixes its typo by itself after 5 working days, but by then the SLA has long passed.

A customer whose sessions only accept its own prefixes never leaks into your network: the game does not even let the mistake happen.

## Preventing it

Limit every customer session's import to the prefixes registered to that customer, as in [Provisioning a customer](provisioning.md#5-configure-the-sessions). When a customer gets a new prefix, check its route object in the RIR portal and add it to the filter.

## Fixing it

Add the missing filter, or tighten it, and run `birdc configure`. `birdc show route protocol <name>` shows what you accept from the customer, and `birdc show route 192.0.2.0/25` where the traffic would go.
