---
title: BGP
section: Concepts
order: 1
topics: bgp
---
The Internet is made of tens of thousands of networks, each run by one organisation and identified by an autonomous system number (ASN). BGP, the Border Gateway Protocol, is how they tell each other which addresses they can reach.

## Sessions

Two routers that exchange BGP routes have a session between them. Each side configures the other's address and AS number. When the two AS numbers differ, it is an external session (eBGP), usually between companies. When they are the same, it is an internal session (iBGP) between routers of one network. See [iBGP](ibgp.md).

## Session states

|State|Meaning|
|---|---|
|`Established`|The session is up and routes are exchanged.|
|`Idle`|BGP is not trying, usually because there is no route to the neighbour (`Socket: No route to host`) or the source address is not on this router (`Socket: Cannot assign requested address`).|
|`Connect`|Packets go out but nothing comes back (`Socket: Connection timed out`). Check the path and the far end's routes back to you.|
|`Active`|The neighbour answered but refused, because it has no session for your address (`Socket: Connection refused`), or the AS numbers do not match (`Error: Bad peer AS`).|

`birdc show protocols` shows the state and reason. See [birdc](cmd-birdc.md#show-protocols).

## Routes and attributes

A BGP route is a prefix plus attributes:

- **AS path:** the ASes the announcement passed through, nearest first. The last AS is the origin. A router drops routes whose path already contains its own AS, which prevents loops.
- **Next hop:** the address to forward traffic to.
- **Local preference:** a number you assign on import. It stays inside your AS. Default 100.
- **MED** (multi-exit discriminator): a hint from a neighbour about which of several links to use into its network. Lower is better.
- **Communities:** tags such as `(64600, 100)` that networks use to signal things to each other: where a route was learned, or how to treat it.
- **Origin:** how the route entered BGP: IGP, EGP or incomplete.

## Best path selection

When several routes for the same prefix arrive, the router picks one, comparing in this order:

1. highest local preference,
2. shortest AS path,
3. lowest origin (IGP before EGP before incomplete),
4. lowest MED, compared only between routes from the same neighbouring AS,
5. eBGP before iBGP,
6. lowest IGP cost to the next hop (hot-potato routing: hand traffic off at the nearest exit),
7. lowest router id of the neighbour (or originator, for reflected routes),
8. shortest cluster list, then lowest neighbour address.

A route whose next hop cannot be reached is not used at all.

Local preference is the strongest tool you have for outbound traffic. For inbound traffic you can only influence others, for example by prepending your own AS to make a path look longer, or with communities your provider documents.

## Route selection across protocols

BIRD may have routes for the same prefix from several protocols. The one with the highest preference is used: connected interfaces 240, static 200, OSPF 150, BGP 100.

## Filters

Every session has an import filter and an export filter. Import filters protect you from bad routes; export filters decide what you tell the world. A network that exports everything it learns from one provider to another becomes a free transit between them, which is called a route leak. Export only your own prefixes and your customers' prefixes to providers and peers. See [Filters](bird-filters.md).
