---
title: 数据表：r-medium 路由器
section: Datasheets
order: 2
topics: r-medium
---
一款带 100G 上联的 1U 汇聚与边界路由器。它运行 `linux-bird` 系统：Debian 风格的 Linux，搭配 systemd-networkd 和 BIRD 2。

## 规格 {#specifications}

|项目|数值|
|---|---|
|高度|1U|
|端口|24 × SFP+（10 Gbit/s），`eth1` 到 `eth24`；4 × QSFP28（100 Gbit/s），`eth25` 到 `eth28`|
|电源|2 个，支持热插拔，每路供电一个|
|典型功耗|350 W|
|系统|`linux-bird`|
|价格|$22,000|

## 说明 {#notes}

- 不含 optic（光模块）。SFP+ 端口使用 SFP+ optic，QSFP28 端口使用 QSFP28 optic：参见 [Optic](ds-optics.md)。
- 两个 PSU 都接上时，路由器从每路供电各取 175 W。一路故障时，另一路提供全部 350 W。
- 路由器之间的链路，以及需要超过 10 Gbit/s 的服务商链路，请使用 QSFP28 端口。
- 配置：地址用 [networkd](networkd.md)，路由用 [BIRD](bird-overview.md)。
