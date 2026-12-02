---
title: 数据表：r-small 路由器
section: Datasheets
order: 1
topics: r-small
---
一款适用于小型接入点和边缘站点的紧凑型 1U 路由器。它运行 `linux-bird` 系统：Debian 风格的 Linux，搭配 systemd-networkd 和 BIRD 2。

## 规格 {#specifications}

|项目|数值|
|---|---|
|高度|1U|
|端口|8 × SFP+（10 Gbit/s），`eth1` 到 `eth8`|
|电源|2 个，支持热插拔，每路供电一个|
|典型功耗|180 W|
|系统|`linux-bird`|
|价格|$6,000|

## 说明 {#notes}

- 不含 optic（光模块）。每个要使用的端口订购一个 SFP+ optic：参见 [Optic](ds-optics.md)。
- 两个 PSU 都接上时，路由器从每路供电各取 90 W。一路故障时，另一路提供全部 180 W。
- 端口在前面板上从左到右编号。`lo` 是 loopback 接口。
- 配置：地址用 [networkd](networkd.md)，路由用 [BIRD](bird-overview.md)。
