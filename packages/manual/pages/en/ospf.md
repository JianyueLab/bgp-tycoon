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

## External routes

A router can bring routes from outside OSPF into it: the export filter of its OSPF channel picks static routes and `protocol direct` prefixes, and they become external routes. The router is then an AS boundary router (ASBR). BIRD gives them type 2 and metric 10000; birdc shows them as ` E2 (150/M1/10000)`, where M1 is the distance to the ASBR, and filters see `source = RTS_OSPF_EXT2`. Routes inside the area and from other areas win over external ones.

```bird
protocol ospf v2 core {
  ipv4 { import all; export where source = RTS_STATIC; };
  area 0 {
    interface "eth3";
  };
}
```

## Stub and NSSA areas

A stub area keeps external routes out: its ABR sends a default route (`0.0.0.0/0`, cost `default cost`, 1000 unless set) instead. Without `summary yes` the ABR sends nothing else, so the routers of the area see their own area and the default route only. An NSSA (not-so-stubby area) gets the default route too, and may have an ASBR of its own: its external routes travel inside the NSSA as type 7, and one ABR, the translator, turns them into ordinary external routes for the rest of the network. Of several ABRs the one with `translator yes` translates, otherwise the one with the highest router id.

Area 0 cannot be stub or NSSA. Every router of an area must agree on its type, or they drop each other's hellos: no neighbour appears and BIRD logs `area type mismatch`.

```bird
protocol ospf v2 branch {
  area 1 {
    stub;
    default cost 50;
    interface "eth3";
  };
}
```

## Virtual links

Every area must touch area 0. When one does not, a virtual link through another area mends it: on both ends write `virtual link ROUTER-ID;` in the transit area, naming the other end. Once the two ends reach each other inside the transit area, the link comes up as a backbone link (`vlink1` in `show ospf neighbors`) whose cost is their distance there, and the router on the far area becomes an ABR. A stub area or NSSA cannot be a transit area.

```bird
protocol ospf v2 core {
  area 1 {
    interface "eth3";
    virtual link 10.255.0.1;
  };
  area 2 {
    interface "eth4";
  };
}
```

## Equal-cost paths

When several paths to a destination cost the same, BIRD keeps them all (ECMP; `ecmp yes`, up to 16 next hops) and the kernel shares the traffic between them: `ip route` shows one route with a `nexthop` line per path, and `birdc show route` a `via` line per path. Each flow stays on one path, so ping and traceroute follow one of them; many flows spread over all of them in proportion to the interfaces' `ecmp weight`. When a next hop fails, its share moves to the others at once. `ecmp no` keeps a single path. Static routes take several `via`, and BGP routes become multipath in the kernel with `merge paths` in the kernel protocol.

```text
root@br1:~# ip route show 10.255.0.4/32
10.255.0.4/32 proto bird metric 32
	nexthop via 10.0.12.1 dev eth3 weight 1
	nexthop via 10.0.13.1 dev eth4 weight 1
```

## Authentication

`authentication simple` (a clear-text password, OSPFv2 only) or `authentication cryptographic` (a keyed digest) with `password "TEXT";` on an interface protects the adjacency. Both ends need the same type and password. Otherwise each end drops the other's packets: `show ospf neighbors` shows the neighbour in `Init`, no routes are exchanged, and BIRD logs `Authentication failed for nbr … - wrong password`.

```bird
protocol ospf v2 core {
  area 0 {
    interface "eth3" {
      authentication cryptographic;
      password "s3cret";
    };
  };
}
```

## Broadcast segments

Routers whose interfaces are cabled to the same switch share one segment. They elect a designated router (DR) and a backup (BDR): the highest `priority` wins (default 1; `priority 0` never becomes DR), then the highest router id. Every router becomes a `Full` neighbour of the DR and the BDR; two routers that are neither stay `2-Way`, which is normal. A cable between two routers needs no DR.

## Stub interfaces

A stub (passive) interface advertises its prefix but does not form neighbours. Loopbacks are always stubs. Also make interfaces towards other companies stubs, or leave them out of OSPF: you never want to form OSPF neighbours with a provider or a customer.

## OSPF versions

OSPFv2 carries IPv4 and OSPFv3 carries IPv6. A dual-stack network runs both. In BIRD they are two protocols: `protocol ospf v2` and `protocol ospf v3`. See [OSPF in BIRD](bird-protocols.md#ospf).

## Checking

`birdc show ospf neighbors` should show every neighbour in state `Full` (or `2-Way` between two routers on a switch that are neither DR nor BDR). `birdc show ospf interface` shows each interface's area, state and cost, and `birdc show route protocol NAME` lists the routes OSPF has computed. If a neighbour is missing, check that the link is up (`ip link`), that both sides have addresses in the same subnet, and that both sides run OSPF on the interface in the same area. A neighbour stuck in `Init` has a different authentication type or password; one that never appears may be in an area of another type.
