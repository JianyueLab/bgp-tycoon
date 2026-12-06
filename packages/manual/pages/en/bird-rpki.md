---
title: RPKI in BIRD
section: BIRD reference
order: 5
topics: bird-rpki, roa_check
---
BIRD checks routes against ROAs (see [RPKI](rpki.md)) that an RPKI cache, also called a validator, sends it over the RPKI-to-router protocol (RTR). Three parts work together: ROA tables hold the ROAs, a `protocol rpki` fills them from a cache, and `roa_check` in an import filter compares each route with them.

## Where the ROAs come from

Every upstream runs a public RPKI cache in its own network. It listens on port 3323 at address `.10` of the prefix its traceroute target is in: when the target is `212.103.174.1`, the cache is `212.103.174.10` (and `::10` of the target's IPv6 /48). The router reaches it over the routes it has, like any other host on the Internet, and the cache must be able to reach the router back.

The caches publish ROAs once a day, in the morning: the ROAs in the RIR portal as they were at the end of the previous day, yours and your customers' included, plus those other networks sign. A ROA you create today reaches the caches, and every router that validates against them, tomorrow. Much of the Internet has no ROA at all; such routes are unknown, not invalid.

## ROA tables

```bird
roa4 table r4;
roa6 table r6;
```

A ROA table must be declared before anything uses it. The first table of each type is the default for `roa4` and `roa6` channels without a `table`.

## protocol rpki

```bird
roa4 table r4;
roa6 table r6;

protocol rpki rpki1 {
  roa4 { table r4; };
  roa6 { table r6; };
  remote 212.103.174.10 port 3323;
  retry keep 90;
  refresh keep 900;
  expire keep 7200;
}
```

|Option|Meaning|
|---|---|
|`remote ADDRESS [port N];`|The cache. One per protocol; for two caches write two protocols filling the same tables. Give the address: host names are not supported.|
|`port N;`|TCP port, 323 if not given.|
|`local address ADDRESS;`|The source address of the connection; without it, the address of the interface the connection leaves by. The cache must route its answer back: a router without its own upstream gives its loopback, which is inside your announced block.|
|`roa4 { table T; };`, `roa6 { table T; };`|The tables this cache fills. At least one channel is needed.|
|`refresh [keep] N;`|Seconds between update checks, 1–86400 (default 3600).|
|`retry [keep] N;`|Seconds before a new attempt after a failure, 1–7200 (default 600).|
|`expire [keep] N;`|Seconds ROAs are kept when the cache is lost, 600–172800 (default 7200).|
|`transport tcp;`|The default and the only transport.|

The timers are checked and shown by `birdc show protocols all`. In the game a cache that answers is always in sync. When a cache is lost (no route, refused, no answer), its protocol goes to `start`, but its ROAs stay in the tables until `expire` seconds have passed since its last update; then BIRD drops them. A game day counts as 24 hours: the ROAs of a cache lost today stay until the next morning, and with `expire 172800` one day longer.

Common errors: `IP address or hostname of cache server must be set` (no `remote`), `Channel not specified` (no `roa4` or `roa6`), `Routing table not specified` (a channel without `table` and no table of that type declared), `Incompatible table type` (a `roa6` table in a `roa4` channel, or `master4`), `Only one cache server per protocol allowed`.

## roa_check

```bird
roa4 table r4;
roa6 table r6;

filter from_upstream4 {
  if roa_check(r4, net, bgp_path.last) = ROA_INVALID then reject;
  accept;
}

filter from_upstream6 {
  if roa_check(r6, net, bgp_path.last) = ROA_INVALID then reject;
  accept;
}
```

`roa_check(T, net, ASN)` checks the route's prefix with origin ASN against table T and returns `ROA_VALID`, `ROA_INVALID` or `ROA_UNKNOWN`. Compare the result with `=`, `!=`, or a set: `roa_check(r4, net, bgp_path.last) ~ [ROA_VALID, ROA_UNKNOWN]`.

- `bgp_path.last` is the origin AS of the route. For your own routes give your AS number, e.g. `roa_check(r4, net, 207257)` in an export filter to keep from announcing what your ROAs do not cover.
- `roa_check(r4)` is short for `roa_check(r4, net, bgp_path.last)` on BGP routes. On a route without an AS path (static, direct, OSPF) it is a filter runtime error and the route is rejected, so do not use it in export filters.
- A table of the other family answers `ROA_UNKNOWN`: use the `roa4` table in `ipv4` channels and the `roa6` table in `ipv6` channels.
- `roa_check(master4, …)` passes `birdc configure`, as in real BIRD, but fails each time the filter runs: the route is rejected and `/var/log/bird.log` gets `filters, line N: Table type must be either ROA4 or ROA6`.

Validation is usually one line per eBGP channel: `import where roa_check(r4, net, bgp_path.last) != ROA_INVALID;`, or a first `if` in the import filter you already have. When a table changes, BIRD checks the routes again (`rpki reload`, on by default).

## Seeing invalid routes

BIRD does not mark routes as invalid: a route the import filter rejects is simply not in `show route`. To see what validation does:

- `import keep filtered;` in the channel keeps rejected routes aside. `birdc show route filtered` lists them, and `birdc show protocols all NAME` counts them (`3 imported, 1 filtered, …`).
- `birdc 'show route where roa_check(r4, net, bgp_path.last) = ROA_INVALID'` lists the invalid routes still in the table, for example before you turn validation on. The quotes keep the shell from rejecting `(`.
- `birdc show route table r4` lists the ROAs; plain `birdc show route` lists the ROA tables after `master4` and `master6`. When two caches fill one table, each ROA is listed once per cache; the first cache's route is the primary one (`*`), and `show route protocol rpki2` lists one cache's.
- `birdc show protocols` shows each cache: `up` and `Established` when it works, `start` with `Connecting` (no answer) or `Transport-Error` (refused, or no route) when it does not. `show protocols all rpki1` adds the cache's serial number, timers and ROA counts.

```text
root@br1:~# birdc show protocols rpki1
BIRD 2.15 ready.
Name       Proto      Table      State  Since         Info
rpki1      RPKI       ---        up     00:00:00      Established
root@br1:~# birdc show route table r4
BIRD 2.15 ready.
Table r4:
185.232.112.0/22-24 AS207257  [rpki1 00:00:00] * (100)
212.103.174.0/24-24 AS25834  [rpki1 00:00:00] * (100)
root@br1:~# birdc show route filtered
BIRD 2.15 ready.
Table master4:
212.103.174.0/25     unicast [bit 00:00:00] (100) [AS64666i]
	via 212.103.28.48 on eth1
```
