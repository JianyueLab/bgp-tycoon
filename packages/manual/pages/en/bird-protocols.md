---
title: BIRD protocols - device, direct, kernel, static, OSPF
section: BIRD reference
order: 2
topics: bird-protocols, bird-static, bird-direct, bird-kernel, bird-ospf
---
A protocol block starts a routing protocol instance:

```text
protocol TYPE [NAME] [from TEMPLATE] { options }
```

Without a name BIRD names the instance after its type and a number: `device1`, `static1`, `static2`, and so on. `birdc show protocols` lists the names. Every protocol accepts `description "…";` and `debug …;`, which are ignored. BGP has its own page: [BGP in BIRD](bird-bgp.md).

## Channels

Protocols that carry routes have a channel per address family: `ipv4` and `ipv6`. A channel can be written alone (`ipv4;`) or with options:

```text
ipv4 {
  import all | none | filter NAME | filter { … } | where CONDITION;
  export all | none | filter NAME | filter { … } | where CONDITION;
};
```

Only BGP channels take filters. On `direct`, `static` and `ospf` channels only `all` and `none` are allowed. `table master4;` and `table master6;` are accepted; other tables are not supported.

## device

```bird
protocol device {}
```

Reads the interface list from the kernel. Real BIRD needs it; the game accepts it with any options (`scan time`, `interface`) and ignores them.

## direct

Puts the prefixes of interface addresses in the routing table, so they can be exported with `source = RTS_DEVICE`.

```bird
protocol direct {
  ipv4;
  ipv6;
  interface "lo", "eth*";
}
```

- Without `interface`, every interface is used. Patterns are quoted strings, `*` matches any characters and `?` one character.
- Each channel listed is used; `ipv4 { import none; };` turns that family off.
- Negative patterns (`-"eth1"`) and patterns by prefix are not supported.

## kernel

```bird
protocol kernel {
  ipv4 { export all; };
}
```

In real BIRD the kernel protocol copies routes to the Linux routing table. In the game the router always forwards along BIRD's best routes, so `protocol kernel` is accepted but has no effect. Its options (`persist`, `scan time`, `learn`, `merge paths`, `metric`) are ignored.

## static

```bird
protocol static {
  ipv4;
  route 185.232.112.0/24 blackhole;
  route 212.103.174.0/24 via 212.103.28.48;
  route 198.18.99.0/24 unreachable;
}
```

|Route type|Meaning|
|---|---|
|`route P via ADDRESS;`|Forward to a next hop, which must be on a connected network|
|`route P blackhole;`|Drop the traffic silently|
|`route P unreachable;`|Drop the traffic and send ICMP unreachable|
|`route P prohibit;`|Treated as `unreachable`|

A static protocol carries one address family. The family is set by its channel, or by its routes when there is no channel. A route of the other family is an error, so use a second static protocol for IPv6. Not supported: `via "eth1"` (interface routes), several `via` (multipath), `recursive`, per-route attributes in `{ … }`, and `igp table`.

## ospf

```bird
protocol ospf v2 core {
  ipv4 { import all; export none; };
  area 0 {
    interface "eth3" { cost 10; };
    interface "lo" { stub; };
  };
}

protocol ospf v3 core6 {
  ipv6;
  area 0 {
    interface "eth3";
    interface "lo";
  };
}
```

- `ospf v2` (the default) carries IPv4, `ospf v3` carries IPv6. A channel of the other family is not supported.
- `area` takes a number (`0`) or a dotted id (`0.0.0.0`).
- `interface` takes one or more patterns, optionally with a block:
  - `cost N;` the cost of the link, default 10. OSPF prefers the path with the lowest total cost.
  - `stub;` or `stub yes;` advertises the interface's prefixes but forms no neighbours on it. `lo` is a stub unless you say `stub no;`.
  - `type`, `hello`, `dead`, `retransmit`, `wait`, `priority` and other timer options are accepted and ignored.
- An interface matched by an earlier pattern or area keeps its first match.
- The import filter can only be `all`. The export filter can only be `none`: redistributing other routes into OSPF is not supported. Carry loopbacks and link prefixes in OSPF, and everything else in BGP.

OSPF routes are in BIRD's table, so a BGP export filter can select them with `source = RTS_OSPF`.

Not supported: authentication, BFD, `neighbors` lists, virtual links, stub and NSSA areas, `stubnet`, `networks` and `external` blocks.
