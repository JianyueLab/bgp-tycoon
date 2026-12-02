---
title: Datasheet - patch cables
section: Datasheets
order: 4
topics: cables, fibre
---
Duplex fibre patch cables with LC connectors at both ends.

|Fibre|Lengths|Price|For optics|
|---|---|---|---|
|Multi-mode (MMF, OM4, aqua jacket)|1 m, 3 m, 10 m|$15, $20, $30|`SFP+-10G-SR`, `QSFP28-100G-SR4`|
|Single-mode (SMF, OS2, yellow jacket)|1 m, 3 m, 10 m|$15, $20, $30|`SFP+-10G-LR`, `QSFP28-100G-LR4`|

## Notes

- A cable of the wrong fibre type gives LOS even when everything else is right. See [Cabling](dc-cabling.md#link-state).
- Pick a length that reaches: 1 m within a rack, 3 m to a neighbouring rack or the rack's patch panel, 10 m across a row.
- Fibre loss over these lengths is tiny (10 m of multi-mode loses 0.035 dB); patch panels and cross-connects cost more (0.5 dB each).
