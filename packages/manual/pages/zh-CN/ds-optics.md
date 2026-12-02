---
title: 数据表：Optic
section: Datasheets
order: 3
topics: SFP+-10G-SR, SFP+-10G-LR, QSFP28-100G-SR4, QSFP28-100G-LR4
---
用于路由器端口的可插拔光收发器（optic，光模块）。链路两端必须使用同一型号。如何规划链路，参见 [Optic 与光功率](dc-optics.md)。

|型号|封装|速率|光纤|传输距离|发射功率|灵敏度|价格|
|---|---|---|---|---|---|---|---|
|`SFP+-10G-SR`|SFP+|10G|多模|300 m|−2.5 dBm|−9.9 dBm|$30|
|`SFP+-10G-LR`|SFP+|10G|单模|10 km|−1.0 dBm|−14.4 dBm|$60|
|`QSFP28-100G-SR4`|QSFP28|100G|多模|100 m|−1.0 dBm|−10.3 dBm|$120|
|`QSFP28-100G-LR4`|QSFP28|100G|单模|10 km|+1.0 dBm|−10.6 dBm|$350|

## 功率预算 {#power-budget}

功率预算等于发射功率减去灵敏度，即链路能承受的损耗。`SFP+-10G-SR` 为 7.4 dB，`SFP+-10G-LR` 为 13.4 dB，`QSFP28-100G-SR4` 为 9.3 dB，`QSFP28-100G-LR4` 为 11.6 dB。

损耗：多模光纤 3.5 dB/km，单模光纤 0.4 dB/km，每个配线架或 cross-connect 0.5 dB。

## 如何选择 {#choosing}

- 同一数据中心内：SR 搭配多模光纤。
- 到服务商的 cross-connect：按服务商要求，通常是 LR 搭配单模光纤。
- 100G 链路：使用 [r-medium](ds-r-medium.md) 或 [vx-edge](ds-vx-edge.md) 上的 QSFP28 端口。
