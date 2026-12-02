---
title: 数据表：vx-edge 路由器
section: Datasheets
order: 3
topics: vx-edge
---
一款 1U 边缘与汇聚路由器，拥有大量 10G 端口和六个 100G 上联。它运行 `vendor-x` 系统：Junos 风格的 CLI，带候选配置、`commit` 和 `rollback`。

## 规格 {#specifications}

|项目|数值|
|---|---|
|高度|1U|
|端口|48 × SFP+（10 Gbit/s），`xe-0/0/0` 到 `xe-0/0/47`；6 × QSFP28（100 Gbit/s），`et-0/0/48` 到 `et-0/0/53`|
|电源|2 个，支持热插拔，每路供电一个|
|典型功耗|420 W|
|系统|`vendor-x`|
|价格|$28,000|

## 说明 {#notes}

- 不含 optic（光模块）：参见 [Optic](ds-optics.md)。DCIM 用端口编号的最后一位数字（0 到 53）标记端口。
- 两个 PSU 都接上时，路由器从每路供电各取 210 W。一路故障时，另一路提供全部 420 W。
- 和其他路由器一样用 `ssh` 登录；提示符为 `noc@<name>>`。配置：[vendor-x CLI](vx-cli.md) 和[配置层级](vx-hierarchy.md)。
- 它在 OSPF 和 BGP 上可与 `linux-bird` 路由器互通。参见 [vendor-x 与 linux-bird 对比](vx-differences.md)。
