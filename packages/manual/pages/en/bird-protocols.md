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

Only BGP and kernel channels take filters. On `direct`, `static` and `ospf` channels only `all` and `none` are allowed. `table master4;` and `table master6;` are accepted; other tables are not supported.

## device

```bird
protocol device {}
```

Reads the interface list from the kernel. Without it BIRD knows no interfaces: BGP sessions stay `Idle` with `Neighbor address … not reachable`, OSPF runs on no interface, static routes `via` a gateway are not installed, and `birdc show interfaces` is empty. Its options (`scan time`, `interface`) are accepted and ignored.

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

protocol kernel {
  ipv6 { export where source != RTS_DEVICE; };
}
```

The kernel protocol copies BIRD's best routes into the Linux routing table, the table the router forwards with. Only the routes its `export` filter accepts get there; `ip route` shows them as `proto bird metric 32`. Without a kernel protocol BIRD still learns and announces routes, but the router does not forward along them.

- A kernel protocol has exactly one channel: write one for IPv4 and one for IPv6.
- `export` defaults to `none` and takes any filter. `import` is accepted and ignored: the game's BIRD does not learn the kernel's own routes.
- A configuration with BGP or OSPF and no kernel protocol logs a warning; see [No kernel protocol](bird-overview.md#no-kernel-protocol).
- `merge paths yes [limit N];` (in the protocol or its channel) sends a BGP best route to the kernel together with the next hops of the BGP routes equal to it (same local preference, AS path length, origin, MED and session type): one multipath route in `ip route`. See [OSPF](ospf.md#equal-cost-paths).
- Its other options (`persist`, `scan time`, `learn`, `metric`) are ignored.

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
|`route P via A via B weight 2;`|Equal-cost multipath: the traffic is shared between the next hops by weight (default 1). BIRD 1's `multipath via A via B` works too|
|`route P blackhole;`|Drop the traffic silently|
|`route P unreachable;`|Drop the traffic and send ICMP unreachable|
|`route P prohibit;`|Treated as `unreachable`|

A static protocol carries one address family. The family is set by its channel, or by its routes when there is no channel. A route of the other family is an error, so use a second static protocol for IPv6. Not supported: `via "eth1"` (interface routes), `recursive`, per-route attributes in `{ … }`, and `igp table`.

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
  - `priority N;` the router's priority in the DR election on a switch, default 1; `priority 0` never becomes DR. See [OSPF](ospf.md#broadcast-segments).
  - `type`, `hello`, `dead`, `retransmit`, `wait` and other timer options are accepted and ignored.
  - `ecmp weight N;` the weight of this interface's next hops in equal-cost routes, 1 to 256, default 1.
  - `authentication none|simple|cryptographic;` and `password "TEXT";` authenticate OSPF packets. Both ends need the same type and password, or the neighbour stays `Init`. OSPFv3 has no `simple`. See [OSPF](ospf.md#authentication).
- Several `area` blocks make the router an area border router when one of them is area 0: it summarises routes between its areas. See [OSPF](ospf.md#areas).
- An interface matched by an earlier pattern or area keeps its first match.
- `ecmp yes|no [limit N];` equal-cost multipath, on by default with up to 16 next hops. See [OSPF](ospf.md#equal-cost-paths).
- Area options: `stub;`, `nssa;`, `summary yes;`, `default cost N;`, `translator yes;`, and `virtual link ROUTER-ID;` in an area other than 0. See [OSPF](ospf.md#stub-and-nssa-areas).
- The import filter can only be `all`. The export filter redistributes routes into OSPF: the static routes and `protocol direct` prefixes it accepts become external routes (type 2, metric 10000). See [OSPF](ospf.md#external-routes).

OSPF routes are in BIRD's table, so a BGP export filter can select them with `source = RTS_OSPF` (inside the area) and `source = RTS_OSPF_IA` (from another area). External routes are `source = RTS_OSPF_EXT2`.

Not supported: BFD, `neighbors` lists, `stubnet`, `networks` and `external` blocks, `default nssa`, `default cost2`, and setting `ospf_metric1` or `ospf_metric2` in a filter.
