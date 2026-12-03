---
title: 規格表 - 光模組
section: Datasheets
order: 3
topics: SFP+-10G-SR, SFP+-10G-LR, QSFP28-100G-SR4, QSFP28-100G-LR4
---
供路由器埠使用的可插拔光收發器，即光模組（optic）。鏈路兩端必須使用相同型號。如何規劃鏈路請參閱 [光模組與光功率](dc-optics.md)。

|型號|外型規格|速度|光纖|傳輸距離|發射功率|靈敏度|價格|
|---|---|---|---|---|---|---|---|
|`SFP+-10G-SR`|SFP+|10G|多模|300 m|−2.5 dBm|−9.9 dBm|$30|
|`SFP+-10G-LR`|SFP+|10G|單模|10 km|−1.0 dBm|−14.4 dBm|$60|
|`QSFP28-100G-SR4`|QSFP28|100G|多模|100 m|−1.0 dBm|−10.3 dBm|$120|
|`QSFP28-100G-LR4`|QSFP28|100G|單模|10 km|+1.0 dBm|−10.6 dBm|$350|

## 功率預算 {#power-budget}

功率預算是發射功率減去靈敏度：一條鏈路能承受的損耗。`SFP+-10G-SR` 為 7.4 dB，`SFP+-10G-LR` 為 13.4 dB，`QSFP28-100G-SR4` 為 9.3 dB，`QSFP28-100G-LR4` 為 11.6 dB。

損耗：多模光纖 3.5 dB/km，單模光纖 0.4 dB/km，每個配線架或 cross-connect（交叉連接）0.5 dB。

## 如何選擇 {#choosing}

- 同一資料中心內：多模光纖搭配 SR。
- 連到供應商的 cross-connect：依供應商要求，通常是單模光纖搭配 LR。
- 100G 鏈路：使用 [r-medium](ds-r-medium.md) 或 [vx-edge](ds-vx-edge.md) 的 QSFP28 埠。
