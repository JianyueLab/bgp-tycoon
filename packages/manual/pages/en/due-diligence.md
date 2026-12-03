---
title: Due diligence and the data room
section: Business
order: 8
topics: due-diligence, data-room, acquisition
---
Before you buy another network, you check what you are buying. The seller opens a data room in the Browser and gives you a read-only login on its routers; whatever you find wrong lowers the price you should pay. The examples use a target called Kestrel Valley Internet (AS15623, `185.112.148.0/22` and `2a0b:7e40::/32`, routers `edge1.klm1` and `edge2.klm1`); use the names in your own mail.

## The data room {#the-data-room}

The seller's mail gives its address, `dataroom.<their domain>`; it is also in the Browser's bookmarks. Its sections:

|Section|What it shows|
|---|---|
|Overview|The company, its AS and address space, last month's revenue, costs and margin|
|Financials|Twelve months of revenue and costs (transit, colocation and power, staff, other), oldest first|
|Customers|Every customer with its ASN, prefixes, the router and port it is on, contract number, port, commit, rates, months left and overdue invoices|
|Contracts|The upstream transit contract: supplier, contract number, circuit, commit, rates, term and months left|
|Network|The network diagram and the router logins|
|Resources|The ROAs and route objects the company holds at the RIR|

## Logging into their routers {#logging-into-their-routers}

The routers run vendor-x. Log in from the Terminal with the due-diligence account:

```text
$ ssh dd-audit@edge1.klm1
dd-audit@edge1> show bgp summary
```

The account's login class allows show commands, `ping` and `traceroute`. Anything that would change the router is refused:

```text
dd-audit@edge1> configure
error: permission denied
```

## What to look for {#what-to-look-for}

|Problem|Where to look|
|---|---|
|A customer session without an import filter|`show configuration protocols bgp group customers`: every neighbor should import a policy that accepts only that customer's prefixes. One that imports a policy ending in `then accept` takes anything the customer sends|
|Stale static routes|`show configuration routing-options static`: routes to former customers whose next hop is on no interface any more; `show route 176.124.190.0/24 exact` shows nothing for them|
|Missing ROAs|Resources: each of the company's prefixes should have a ROA for its AS. Without one, networks that drop RPKI-unknown routes may not reach it, and anyone can originate it|
|A single upstream|The diagram and `show bgp summary` on both routers: one transit session is one point of failure|
|An expiring contract|Contracts: the upstream contract's months left. Expiring soon means a new price, or no transit|
|No prefix limits|`show configuration protocols bgp group customers`: without `prefix-limit`, a customer leaking a full table fills the router|
|Stale route objects|Resources: a route object for a prefix the company no longer uses or announces|
|Overdue invoices|Customers: revenue that is billed but not paid|

Not every target has every problem: check each one rather than assume it. Write down where you saw each finding; the due-diligence report asks for it.

## After closing {#after-closing}

When the deal closes, the network is yours:

- The routers become your devices. Log in as yourself (`ssh edge1.klm1`) with full access; `configure` works.
- Their site appears in [DCIM](app-dcim.md) as a remote datacenter: the two routers in their rack, every customer and the upstream on a cross-connect. Work there goes through [remote hands](remote-hands.md).
- The company's address space, ROAs and route objects move into your account in the [RIR portal](registry.md), and its AS appears under Autonomous system numbers.

Then migrate: move the customers' sessions to your AS with [local-as](vx-local-as.md), announce their prefixes from your AS, fix ROAs and route objects.

## Returning the old AS {#returning-the-old-as}

The RIR portal's Resources section lists the ASNs you hold; the bought one has a Return to registry button. The registry refuses while the AS is still in use:

- route objects or ROAs still name it: delete them first;
- a router that runs as that AS (its `routing-options autonomous-system`, or a BIRD router whose protocols mostly use it) has a BGP session up;
- any router still holds a route originated by it.

A `local-as` with the old AS on a customer session does not count: the customers can keep peering with it after you return it.
