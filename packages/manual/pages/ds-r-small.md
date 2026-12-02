---
title: Datasheet - r-small router
section: Datasheets
order: 1
topics: r-small
---
A compact 1U router for small points of presence and edge sites. It runs the `linux-bird` personality: Debian-style Linux with systemd-networkd and BIRD 2.

## Specifications

|Item|Value|
|---|---|
|Height|1U|
|Ports|8 × SFP+ (10 Gbit/s), `eth1` to `eth8`|
|Power supplies|2, hot-swappable, one per feed|
|Typical draw|180 W|
|Personality|`linux-bird`|
|Price|$6,000|

## Notes

- Optics are not included. Order one SFP+ optic per port you use: see [optics](ds-optics.md).
- With both PSUs connected, the router draws 90 W from each feed. If one feed fails, the other supplies the full 180 W.
- Ports are numbered left to right on the front panel. `lo` is the loopback interface.
- Configuration: [networkd](networkd.md) for addresses, [BIRD](bird-overview.md) for routing.
