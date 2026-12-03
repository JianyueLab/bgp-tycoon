---
title: 数据表：跳线
section: Datasheets
order: 4
topics: cables, fibre
---
两端均为 LC 接头的双工光纤跳线。

|光纤|长度|价格|适用光模块（optic）|
|---|---|---|---|
|多模（MMF，OM4，浅绿色护套）|1 m、3 m、10 m|$15、$20、$30|`SFP+-10G-SR`、`QSFP28-100G-SR4`|
|单模（SMF，OS2，黄色护套）|1 m、3 m、10 m|$15、$20、$30|`SFP+-10G-LR`、`QSFP28-100G-LR4`|

## 说明 {#notes}

- 光纤类型不对的线缆即使其他一切都正确也会导致 LOS。参见[布线](dc-cabling.md#link-state)。
- 选择够长的长度：机柜内用 1 m，到相邻机柜或本机柜配线架用 3 m，跨一整排用 10 m。
- 这些长度上的光纤损耗微乎其微（10 m 多模损耗 0.035 dB）；配线架和 cross-connect 的损耗更大（各 0.5 dB）。
