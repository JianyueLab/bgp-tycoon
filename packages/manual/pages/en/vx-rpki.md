---
title: vendor-x route validation (RPKI)
section: vendor-x reference
order: 6
topics: vx-rpki, route-validation
---
vendor-x validates BGP routes against ROAs (see [RPKI](rpki.md)) it receives from RPKI caches. Where the caches are and when new ROAs reach them is explained in [RPKI in BIRD](bird-rpki.md#where-the-roas-come-from): every upstream runs one on port 3323, and ROAs you create today arrive tomorrow.

## Configuration

```vendorx
set routing-options autonomous-system 207257
set routing-options validation group rpki session 212.103.174.10 port 3323
set policy-options policy-statement rov term invalid from validation-state invalid
set policy-options policy-statement rov term invalid then reject
set policy-options policy-statement from-upstream then accept
set protocols bgp group bit type external
set protocols bgp group bit peer-as 25834
set protocols bgp group bit import [ rov from-upstream ]
set protocols bgp group bit neighbor 212.103.28.48
```

`routing-options validation group NAME session ADDRESS` opens a session to a cache. Sessions in any group fill one validation database, so a second cache is just another `session`. Under a session:

|Statement|Meaning|
|---|---|
|`port N`|TCP port; the default 2222 is not what the upstreams' caches use, so set `port 3323`.|
|`refresh-time N`|Seconds between serial queries, 1–1800 (default 300).|
|`hold-time N`|Seconds the session stays up without data, 10–3600 (default 600).|
|`record-lifetime N`|Seconds records are kept when the session goes down, 60–604800 (default 3600).|

`refresh-time` and `hold-time` are accepted and have no effect: a cache that answers is always in sync. `record-lifetime` counts: when a session goes down, its records stay in the database until that many seconds have passed since its last update. A game day counts as 24 hours, so with the default they are gone the next morning. `local-address`, `preference`, `max-sessions`, static records and named databases are not supported.

## validation-state

Once `routing-options validation` is configured, every route received over BGP is validated on import: `valid`, `invalid` or `unknown` (no ROA covers it). An import policy term `from validation-state invalid` with `then reject` drops invalid routes; put it first in the chain, before a policy that accepts everything. `valid` and `unknown` work the same way, e.g. to lower the local preference of unknown routes.

`from validation-state` matches only BGP routes. Without `routing-options validation` every route is `unverified` and `from validation-state` matches nothing. A route with an empty AS path (your own, learned over iBGP) is validated with your own AS as its origin, as RFC 6811 says.

## Show commands

```text
noc@cr1> show validation session
Session                                  State   Flaps     Uptime #IPv4/IPv6 records
212.103.174.10                           Up          0   00:00:00 24/18
```

`Up` means the database is filled from this cache; `Connect` means it does not answer, refuses, or cannot be reached, and the router keeps trying. The record counts include what a lost session supplied while its `record-lifetime` lasts. `show validation database` lists the records: prefix and maximum length, origin AS and the session they came from, one line for each session that supplied the record, a lost session's kept records included.

`show route` ends the AS path line of each BGP route with its state, and counts routes the import policy rejected as hidden; `show route hidden` lists them:

```text
noc@cr1> show route hidden

inet.0: 9 destinations, 10 routes (8 active, 0 holddown, 1 hidden)
+ = Active Route, - = Last Active, * = Both

212.103.174.0/25    [BGP ] 00:00:00, localpref 100
                      AS path: 25834 64666 I, validation-state: invalid
                      to 212.103.28.48 via xe-0/0/0.0
```

## Differences from Junos

On Junos an import policy sets the state itself (`from validation-database invalid` with `then validation-state invalid`) and other routes stay `unverified`. vendor-x validates every BGP route as soon as `routing-options validation` exists, so `from validation-state` is all a policy needs; `from validation-database` and `then validation-state` are not supported.
