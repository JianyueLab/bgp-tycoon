---
title: vendor-x and linux-bird compared
section: vendor-x reference
order: 5
topics: vx-differences
---
Both personalities compile to the same network model, so a vx-edge and a linux-bird router interoperate in OSPF and BGP like real routers do. What differs is how you configure them and some defaults.

## Side by side

| |linux-bird|vendor-x|
|---|---|---|
|Login|bash-like shell, `root@r1:~#`|CLI, `noc@r3>`|
|Addresses|`/etc/systemd/network/*.network`, `networkctl reload`|`set interfaces … family inet address`|
|Routing|`/etc/bird/bird.conf`, `birdc configure`|`set routing-options …`, `set protocols …`, `commit`|
|Applying|each file on its own; a broken file is refused|one `commit` for everything; a broken candidate is refused|
|Undo|edit the file back|`rollback N`, `commit confirmed`|
|Loopback|`lo`|`lo0` (`lo0.0` in OSPF)|
|Ports|`eth1` …|`xe-0/0/0` …, `et-0/0/48` …|
|eBGP without policy|nothing in or out (RFC 8212)|nothing in or out|
|iBGP without policy|BIRD needs `import`/`export` in each channel|everything in, BGP routes out|
|Next hop self|`next hop self` in the channel|`then next-hop self` in an export policy|
|OSPF default cost|10|1|
|Show|`birdc show protocols`, `birdc show route`|`show bgp summary`, `show route`|

## Translating

A BIRD session and its vendor-x equivalent:

```text
protocol bgp upstream_a {
  local as 64512;
  neighbor 198.51.100.0 as 64600;
  ipv4 { import all; export filter announce; };
}
```

```vendorx
set routing-options autonomous-system 64512
set routing-options static route 203.0.113.0/24 discard
set policy-options policy-statement accept-all then accept
set policy-options policy-statement announce term own from protocol static
set policy-options policy-statement announce term own then accept
set policy-options policy-statement announce then reject
set protocols bgp group upstream-a type external
set protocols bgp group upstream-a peer-as 64600
set protocols bgp group upstream-a import accept-all
set protocols bgp group upstream-a export announce
set protocols bgp group upstream-a neighbor 198.51.100.0
```

## Where the game differs from real vendor-x

- `commit confirmed N` counts working days of game time, not minutes. Confirm with `commit` by the end of the last day; otherwise it is rolled back the next morning.
- A second `commit confirmed` before the first is confirmed sets a new deadline, and a rollback then goes back one commit only: to the configuration of the first, still unconfirmed, `commit confirmed`, not to the one before it. Run `commit` to confirm before you start another confirmed change.
- A port without any `interfaces` statement is down. On real hardware an unconfigured port is administratively up.
- Only logical unit 0 exists; VLANs, aggregated interfaces and other units are not supported.
- Each neighbor carries only the family of its own address: an IPv4 neighbor carries IPv4 routes, an IPv6 neighbor IPv6. A group with `family` statements that leave out a neighbor's family gives that neighbor no routes.
- `then next-hop self` in any term of an internal group's export chain applies to every route that group exports.
- `next policy`, `community set`, route-filter lists, aggregate and generated routes, OSPF export and IS-IS, MPLS, firewall filters and the rest of the system configuration are not supported. The CLI says so when you try them.
- AS path regular expressions know AS numbers, `.` and `.*` only, matched against the whole path.
- There is no `start shell`: `file edit` opens a file in the game's Editor instead. `save` writes `set` commands rather than the brace format, and `load` only reads set-format files (`load set FILE`); `load merge`, `load override` and `load set terminal` are not supported.
- There is no `insert`, `rename`, `annotate`, `deactivate` or shared/private configuration database: everyone edits one candidate.
- Packet counters, timers and `Last Up/Dwn` are not modelled.
