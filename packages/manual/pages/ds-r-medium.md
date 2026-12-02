---
title: Datasheet - r-medium router
section: Datasheets
order: 2
topics: r-medium
---
A 1U aggregation and border router with 100G uplinks. It runs the `linux-bird` personality: Debian-style Linux with systemd-networkd and BIRD 2.

## Specifications

|Item|Value|
|---|---|
|Height|1U|
|Ports|24 × SFP+ (10 Gbit/s), `eth1` to `eth24`; 4 × QSFP28 (100 Gbit/s), `eth25` to `eth28`|
|Power supplies|2, hot-swappable, one per feed|
|Typical draw|350 W|
|Personality|`linux-bird`|
|Price|$22,000|

## Notes

- Optics are not included. SFP+ ports take SFP+ optics and QSFP28 ports take QSFP28 optics: see [optics](ds-optics.md).
- With both PSUs connected, the router draws 175 W from each feed. If one feed fails, the other supplies the full 350 W.
- Use the QSFP28 ports for links between routers and to providers that need more than 10 Gbit/s.
- Configuration: [networkd](networkd.md) for addresses, [BIRD](bird-overview.md) for routing.
