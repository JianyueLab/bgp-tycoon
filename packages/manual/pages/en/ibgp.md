---
title: iBGP, route reflectors and next hop self
section: Concepts
order: 3
topics: ibgp, route-reflector, next-hop-self
---
With more than one border router, every router must know the routes the others learned from outside. iBGP sessions between your own routers carry those routes.

## Loopback sessions

Run iBGP between loopback addresses, not link addresses. OSPF makes each loopback reachable over every available path, so the session survives the failure of any single link. In BIRD, set `local` (or `source address`) to your loopback and `neighbor` to the other router's loopback. iBGP sessions are multihop by default.

## The full mesh rule

A router does not pass a route learned over iBGP to another iBGP neighbour. This prevents loops, because the AS path does not change inside one AS. It also means every border router needs a session with every other one: a full mesh. With n routers that is n×(n−1)/2 sessions.

## Route reflectors

A route reflector relaxes the rule. It passes routes from its clients to all its iBGP neighbours, and routes from non-clients to its clients. Clients only need a session to the reflector. Reflected routes carry an originator id and a cluster list, which stop them from looping back.

In BIRD, mark a client on the reflector with `rr client;`. Clients need no special configuration. Only iBGP neighbours can be clients.

## Next hop self

A route learned from an upstream has the upstream's link address as its next hop. When br1 passes that route to br2 over iBGP, the next hop stays the same by default, and br2 can only use the route if it can reach that address. Your OSPF does not carry other companies' link networks, so br2 cannot reach it. The route is then unusable on br2.

`next hop self` on the iBGP session makes br1 replace the next hop with its own address. br2 reaches br1's loopback through OSPF, and traffic flows br2 → br1 → upstream. In BIRD it is a channel option:

```bird
protocol bgp br2 {
  local 185.232.112.1 as 207257;
  neighbor 185.232.112.2 as 207257;
  ipv4 { import all; export all; next hop self; };
}
```

`birdc show route all` shows `BGP.next_hop` for each route. If a route is in the table but not marked `*`, an unreachable next hop is the usual cause.
