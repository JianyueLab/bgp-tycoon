---
title: Datasheet - vx-edge router
section: Datasheets
order: 3
topics: vx-edge
---
A 1U edge and aggregation router with lots of 10G ports and six 100G uplinks. It runs the `vendor-x` personality: a Junos-style CLI with a candidate configuration, `commit` and `rollback`.

## Specifications

|Item|Value|
|---|---|
|Height|1U|
|Ports|48 × SFP+ (10 Gbit/s), `xe-0/0/0` to `xe-0/0/47`; 6 × QSFP28 (100 Gbit/s), `et-0/0/48` to `et-0/0/53`|
|Power supplies|2, hot-swappable, one per feed|
|Typical draw|420 W|
|Personality|`vendor-x`|
|Price|$28,000|

## Notes

- Optics are not included: see [optics](ds-optics.md). DCIM labels the ports by their last number, 0 to 53.
- With both PSUs connected, the router draws 210 W from each feed. If one feed fails, the other supplies the full 420 W.
- Log in with `ssh` like any router; the prompt is `noc@<name>>`. Configuration: [vendor-x CLI](vx-cli.md) and [hierarchy](vx-hierarchy.md).
- It interoperates with `linux-bird` routers in OSPF and BGP. See [vendor-x and linux-bird compared](vx-differences.md).
