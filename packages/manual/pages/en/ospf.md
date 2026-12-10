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

Large networks split OSPF into areas around a backbone, area 0, and each router knows the full map of its own areas only. A router with interfaces in area 0 and in another area is an area border router (ABR): it summarises each area's routes into the others, always through area 0. A route inside the area (`RTS_OSPF`, shown ` I` by birdc) always wins over a route from another area (`RTS_OSPF_IA`, ` IA`), whatever their costs. An area with no ABR to area 0 gets no routes from the other areas. A small network uses area 0 only.

## Broadcast segments

Routers whose interfaces are cabled to the same switch share one segment. They elect a designated router (DR) and a backup (BDR): the highest `priority` wins (default 1; `priority 0` never becomes DR), then the highest router id. Every router becomes a `Full` neighbour of the DR and the BDR; two routers that are neither stay `2-Way`, which is normal. A cable between two routers needs no DR.

## Stub interfaces

A stub (passive) interface advertises its prefix but does not form neighbours. Loopbacks are always stubs. Also make interfaces towards other companies stubs, or leave them out of OSPF: you never want to form OSPF neighbours with a provider or a customer.

## OSPF versions

OSPFv2 carries IPv4 and OSPFv3 carries IPv6. A dual-stack network runs both. In BIRD they are two protocols: `protocol ospf v2` and `protocol ospf v3`. See [OSPF in BIRD](bird-protocols.md#ospf).

## Checking

`birdc show ospf neighbors` should show every neighbour in state `Full` (or `2-Way` between two routers on a switch that are neither DR nor BDR). `birdc show ospf interface` shows each interface's area, state and cost, and `birdc show route protocol NAME` lists the routes OSPF has computed. If a neighbour is missing, check that the link is up (`ip link`), that both sides have addresses in the same subnet, and that both sides run OSPF on the interface in the same area.
