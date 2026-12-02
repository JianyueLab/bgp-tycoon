---
title: Datasheet - optics
section: Datasheets
order: 3
topics: SFP+-10G-SR, SFP+-10G-LR, QSFP28-100G-SR4, QSFP28-100G-LR4
---
Pluggable optical transceivers for the router ports. Both ends of a link must use the same model. See [Optics and optical power](dc-optics.md) for how to plan a link.

|Model|Form factor|Speed|Fibre|Reach|Transmit|Sensitivity|Price|
|---|---|---|---|---|---|---|---|
|`SFP+-10G-SR`|SFP+|10G|multi-mode|300 m|−2.5 dBm|−9.9 dBm|$30|
|`SFP+-10G-LR`|SFP+|10G|single-mode|10 km|−1.0 dBm|−14.4 dBm|$60|
|`QSFP28-100G-SR4`|QSFP28|100G|multi-mode|100 m|−1.0 dBm|−10.3 dBm|$120|
|`QSFP28-100G-LR4`|QSFP28|100G|single-mode|10 km|+1.0 dBm|−10.6 dBm|$350|

## Power budget

The power budget is transmit power minus sensitivity: the loss a link can take. `SFP+-10G-SR` has 7.4 dB, `SFP+-10G-LR` 13.4 dB, `QSFP28-100G-SR4` 9.3 dB and `QSFP28-100G-LR4` 11.6 dB.

Losses: multi-mode fibre 3.5 dB/km, single-mode fibre 0.4 dB/km, 0.5 dB per patch panel or cross-connect.

## Choosing

- Inside one datacenter: SR on multi-mode fibre.
- Cross-connects to providers: whatever the provider asks for, usually LR on single-mode fibre.
- 100G links: QSFP28 ports on an [r-medium](ds-r-medium.md) or a [vx-edge](ds-vx-edge.md).
