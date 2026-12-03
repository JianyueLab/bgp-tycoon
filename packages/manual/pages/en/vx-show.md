---
title: vendor-x show commands
section: vendor-x reference
order: 4
topics: show, show-route, show-bgp
---
Operational `show` commands read the live network. In configuration mode run them with `run`, for example `run show bgp summary`. Every `show` can be followed by pipes.

## show bgp summary

```text
noc@cr1> show bgp summary
Groups: 2 Peers: 3 Down peers: 1
Table          Tot Paths  Act Paths Suppressed    History Damp State    Pending
inet.0
                       4          4          0          0          0          0
Peer                     AS      InPkt     OutPkt    OutQ   Flaps Last Up/Dwn State|#Active/Received/Accepted/Damped...
212.103.28.48         25834          7          4       0       0        0:00 Establ
  inet.0: 4/4/4/0
213.187.63.48         44527          0          0       0       0        0:00 Active
```

`Establ` is an established session; under it, per table: routes in use (active), received, accepted by the import policy, and damped (always 0). `Active`, `Connect` and `Idle` mean the session is down: check the address, `peer-as` and the link. A session whose import policy accepts nothing shows `0` accepted.

## show route

```text
noc@cr1> show route 212.103.174.77

inet.0: 1 destinations, 1 routes (1 active, 0 holddown, 0 hidden)
+ = Active Route, - = Last Active, * = Both

212.103.174.0/24   *[BGP/170] 00:00:00, localpref 100
                      AS path: 25834 ?, validation-state: unverified
                    > to 212.103.28.48 via xe-0/0/0.0
```

`*` marks the route in use. In brackets: the protocol and its preference (lower wins): Direct 0, Static 5, OSPF 10, BGP 170. BGP routes show local preference, MED when set, the neighbor for iBGP (`from`), and the AS path ending in the origin (`I` IGP, `E` EGP, `?` incomplete).

|Form|Shows|
|---|---|
|`show route`|Every route, IPv4 (`inet.0`) then IPv6 (`inet6.0`)|
|`show route 212.103.174.77`|The longest prefix containing the address|
|`show route 212.103.174.0/24`|The prefix and everything more specific|
|`show route 212.103.174.0/24 exact`|Only that prefix|
|`show route protocol bgp`|Only BGP routes (`static`, `direct`, `ospf` likewise)|
|`show route table inet6.0`|One table|

## show ospf neighbor

```text
noc@cr1> show ospf neighbor
Address          Interface              State           ID               Pri  Dead
10.0.0.1         xe-0/0/1.0             Full            185.232.112.2    128    35
```

`Full` is a working adjacency. `ExStart` that never moves on means the two ends disagree on the MTU. `show ospf3 neighbor` shows OSPFv3 neighbors with their link-local addresses.

## show interfaces terse

```text
noc@cr1> show interfaces terse xe-0/0/0
Interface               Admin Link Proto    Local                 Remote
xe-0/0/0                up    up
xe-0/0/0.0              up    up   inet     212.103.28.49/31
                                   inet6    2a00:9e8:11c::31/127
```

Admin is what the configuration says (`disable` makes it `down`); Link is whether the port has a working link to an interface that is up at the far end. A link that stays `down` is a DCIM matter: optics, cabling, power. See [cabling](dc-cabling.md).

## show configuration and show system commit

`show configuration` prints the committed configuration, optionally only a part of it (`show configuration protocols bgp`); add `| display set` for set commands. `show system commit` lists the commit history and a pending `commit confirmed` with its deadline.

## ping and traceroute

`ping 212.103.174.1` sends five pings; `count N` changes that. `traceroute 212.103.174.1` lists the routers on the way. Both send from the outgoing interface's address unless you give `source`, for example `source 185.232.112.3` for your loopback: replies to a link address that nobody routes back never arrive, and the trace ends in `* * *`.

## Pipes

Add a pipe symbol and one of these after a command:

- `match TEXT`: only lines matching TEXT (a regular expression, case-insensitive), e.g. `show route | match BGP`.
- `except TEXT`: lines not matching.
- `count`: the number of lines.
- `last N`: the last N lines.
- `display set`: configuration as set commands.
- `compare`: in configuration mode, after `show`, the candidate against the committed configuration.
- `no-more`: accepted and ignored (there is no paging).
