---
title: Optic 与光功率
section: Datacenter
order: 3
topics: optics, optic, sfp, dbm, los
---
optic（光模块，即收发器）插在端口中，把电信号转换成光信号。端口和 optic 有两种封装：

|封装|速率|端口|
|---|---|---|
|SFP+|10 Gbit/s|[r-small](ds-r-small.md) 上的 eth1 到 eth8；[r-medium](ds-r-medium.md) 上的 eth1 到 eth24；[vx-edge](ds-vx-edge.md) 上的 xe-0/0/0 到 xe-0/0/47|
|QSFP28|100 Gbit/s|r-medium 上的 eth25 到 eth28；vx-edge 上的 et-0/0/48 到 et-0/0/53|

SFP+ optic 只能插 SFP+ 端口，QSFP28 optic 只能插 QSFP28 端口。

## Optic 类型 {#optic-types}

|Optic|速率|光纤|传输距离|
|---|---|---|---|
|`SFP+-10G-SR`|10G|多模|300 m|
|`SFP+-10G-LR`|10G|单模|10 km|
|`QSFP28-100G-SR4`|100G|多模|100 m|
|`QSFP28-100G-LR4`|100G|单模|10 km|

SR 表示短距（short reach），LR 表示长距（long reach）。链路两端必须使用同一类型。SR optic 更便宜，在楼内足够用。LR optic 用于连接其他建筑，也是大多数服务商在 cross-connect 上要求的类型。完整参数见 [Optic 数据表](ds-optics.md)。

## 光功率 {#optical-power}

光功率以 dBm 计量：相对于 1 毫瓦的分贝值。0 dBm 是 1 mW，−3 dBm 约为其一半，−10 dBm 为其十分之一。每个 optic 以固定功率发射，另一端的接收器至少需要达到其灵敏度才能工作。

光在传输途中会损失功率：

- 多模光纤每公里损耗 3.5 dB，单模光纤每公里损耗 0.4 dB；
- 路径上每个配线架或 cross-connect 损耗 0.5 dB。

接收功率 = 发射功率 − 光纤损耗 − 每个配线架或 cross-connect 0.5 dB。

表中的传输距离是厂商的额定值。游戏不会单独检查它：只要接收功率不低于灵敏度，链路就保持 up；低于灵敏度时链路 down，原因为 `low light`。请保持在额定距离之内，并留出几 dB 的余量。

示例：两个 `SFP+-10G-LR` optic，经 10 m 单模光纤和一个配线架相连。发射 −1.0 dBm，光纤损耗 0.004 dB，配线架 0.5 dB：接收约 −1.5 dBm。灵敏度为 −14.4 dBm，所以余量约 13 dB。

## LOS {#los}

LOS（信号丢失）表示没有可用的光到达。监控中显示为 −40 dBm。以下情况都会出现 LOS：接收功率低于灵敏度；线缆路径终止于后面什么都没接的配线架端口；远端没有 optic 或类型不同；光纤类型错误；远端设备未通电；远端接口被关闭。功率接近灵敏度属于异常，会在链路中断之前触发告警。
