---
title: Optics and optical power
section: Datacenter
order: 3
topics: optics, optic, sfp, dbm, los
---
An optic (transceiver) goes into a port and turns electrical signals into light. Ports and optics come in two form factors:

|Form factor|Speed|Ports|
|---|---|---|
|SFP+|10 Gbit/s|eth1 to eth8 on [r-small](ds-r-small.md); eth1 to eth24 on [r-medium](ds-r-medium.md); xe-0/0/0 to xe-0/0/47 on [vx-edge](ds-vx-edge.md)|
|QSFP28|100 Gbit/s|eth25 to eth28 on r-medium; et-0/0/48 to et-0/0/53 on vx-edge|

An SFP+ optic only fits an SFP+ port, and a QSFP28 optic only fits a QSFP28 port.

## Optic types

|Optic|Speed|Fibre|Reach|
|---|---|---|---|
|`SFP+-10G-SR`|10G|multi-mode|300 m|
|`SFP+-10G-LR`|10G|single-mode|10 km|
|`QSFP28-100G-SR4`|100G|multi-mode|100 m|
|`QSFP28-100G-LR4`|100G|single-mode|10 km|

SR means short reach and LR long reach. Both ends of a link must use the same type. SR optics are cheaper and fine inside a building. LR optics are used for links to other buildings and are what most providers ask for on cross-connects. Full figures are in the [optics datasheet](ds-optics.md).

## Optical power

Optical power is measured in dBm: decibels relative to one milliwatt. 0 dBm is 1 mW, −3 dBm is about half that, −10 dBm a tenth. Each optic transmits at a fixed power, and the receiver at the other end needs at least its sensitivity to work.

The light loses power on the way:

- multi-mode fibre loses 3.5 dB per km and single-mode fibre 0.4 dB per km,
- each patch panel or cross-connect on the path loses 0.5 dB.

Received power = transmit power − fibre loss − 0.5 dB per panel or cross-connect.

The reach in the table is the vendor's rating. The game does not check it separately: a link stays up as long as the received power is at or above the sensitivity. Below it the link is down with the reason `low light`. Stay within the rated reach and keep a few dB of margin.

Example: two `SFP+-10G-LR` optics over 10 m of single-mode fibre through one patch panel. Transmit −1.0 dBm, fibre loss 0.004 dB, panel 0.5 dB: received about −1.5 dBm. The sensitivity is −14.4 dBm, so there is a margin of about 13 dB.

## LOS

LOS (loss of signal) means no usable light arrives. Monitor shows it as −40 dBm. You see LOS when the received power is below the sensitivity, when the cable path ends at a panel port with nothing behind it, when the far end has no optic or a different type, when the fibre is wrong, when the far device is unpowered, or when the far interface is down. Power close to the sensitivity is abnormal and raises an alert before the link fails.
