---
title: OSPF
section: Concepts
order: 2
topics: ospf, igp
---
OSPF (Open Shortest Path First) is an interior gateway protocol (IGP): it runs between the routers of one network and finds the shortest paths between them. You use it to make your routers' loopbacks and internal links reachable from each other. Customer and Internet routes do not belong in OSPF; they go in [BGP](bgp.md).

## How it works

Routers on a shared link become neighbours. Each router describes its links and their costs to all the others, so every router knows the whole map of the area. Each one then computes the shortest path to every destination itself. When a link fails, the routers recompute and traffic moves to the next best path.

## Costs

Each interface has a cost; a path's cost is the sum of the costs of the links it leaves through. The lowest total wins. Equal costs mean equal preference. Give slower or less preferred links a higher cost. In BIRD the default cost is 10.

## Areas

Large networks split OSPF into areas around a backbone, area 0. A small network uses area 0 only.

## Stub interfaces

A stub (passive) interface advertises its prefix but does not form neighbours. Loopbacks are always stubs. Also make interfaces towards other companies stubs, or leave them out of OSPF: you never want to form OSPF neighbours with a provider or a customer.

## OSPF versions

OSPFv2 carries IPv4 and OSPFv3 carries IPv6. A dual-stack network runs both. In BIRD they are two protocols: `protocol ospf v2` and `protocol ospf v3`. See [OSPF in BIRD](bird-protocols.md#ospf).

## Checking

`birdc show ospf neighbors` should show every neighbour in state `Full`. `birdc show route protocol NAME` lists the routes OSPF has computed. If a neighbour is missing, check that the link is up (`ip link`), that both sides have addresses in the same subnet, and that both sides run OSPF on the interface in the same area.
