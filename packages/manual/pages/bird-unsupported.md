---
title: Unsupported BIRD features
section: BIRD reference
order: 5
topics: bird-unsupported
---
Real BIRD 2 can do much more than the game models. When the game meets one of these features it refuses the whole configuration with a message ending in `not supported by the game`, and the previous configuration keeps running. This is never a syntax error in your file; it is a limit of the game.

```bird unsupported
protocol rpki {
  roa4 { table r4; };
}
```

## Top level

ROA tables (`roa4`, `roa6`), other routing tables (`ipv4 table`, `ipv6 table`), `attribute`, `eval`, `hostname`, `mrtdump`, `graceful restart`, `cli`, `threads`, MPLS, VPN and flowspec tables, `router id from`, and `[ ]` character classes in `include` patterns.

## Protocols

`rpki`, `rip`, `babel`, `bfd`, `pipe`, `radv`, `mrt`, `perf`, `aggregator`, `l3vpn` and `bmp` protocols. VPN, flowspec, MPLS and other non-unicast channels. `vrf` and `disabled` in any protocol.

For the options each supported protocol refuses, see [protocols](bird-protocols.md) and [BGP](bird-bgp.md#not-supported).

## Filters

- Attributes: `bgp_large_community`, `bgp_ext_community`, `bgp_next_hop`, `bgp_origin`, `bgp_atomic_aggr`, `bgp_aggregator`, `bgp_originator_id`, `bgp_cluster_list`, `bgp_otc`, `preference`, `gw`, `dest`, `ifname`, `ifindex`, `from`, `scope`, `weight`, `igp_metric`, `ospf_metric1`, `ospf_metric2`, `ospf_tag`, `ospf_router_id`, `krt_prefsrc`, `krt_metric`, `krt_realm`, `mpls_label`.
- Operations: `roa_check`, `aspa_check`, `defined`, `unset`, `net.len` and other `net.` accessors, `bgp_path.len` and other path methods except `prepend`, `-empty-`, community wildcards and ranges, large communities, AS path sets and ranges, BIRD 1 path masks (`/ … /`).
- Language: local variables, function arguments, `case`, `for`, recursion, constant expressions and string constants.

## RPKI

The game does not run an RPKI validator in BIRD, so `roa_check` and `protocol rpki` are refused. See [RPKI](rpki.md) for what RPKI is.
