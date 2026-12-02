---
title: 布线、配线架与 cross-connect
section: Datacenter
order: 2
topics: cabling, cable, patch-panel, cross-connect
---
只有当两个端口之间存在一条完整的物理路径，且沿途一切都匹配时，它们之间的链路才会 up。

## 线缆 {#cables}

跳线是两端带 LC 接头的光纤，分两种：

|光纤|搭配|
|---|---|
|多模（MMF）|SR 和 SR4 optic（光模块），短距离|
|单模（SMF）|LR 和 LR4 optic，长距离|

长度有 1 m、3 m 和 10 m 三种。参见[跳线](ds-cables.md)。

## 配线架 {#patch-panels}

机柜之间通过配线架相连。配线架端口是两面贯通的直通口，最多接两根线缆：从一根线缆进入的路径从另一根出去。要连接不同机柜中的两台路由器，先把第一台路由器的端口接到本机柜配线架的某个端口，再把这个配线架端口接到另一机柜配线架的某个端口，最后把那个端口接到第二台路由器。路径上每经过一个配线架端口，增加 0.5 dB 光损耗。

## Cross-connect {#cross-connects}

cross-connect（交叉连接）是数据中心从你的配线架拉到同楼另一家公司的线缆：上游、IX 或客户。你下单，支付一次性安装费和月费，由数据中心安装。它交付到你配线架的某个端口上，占用该端口的另一面，因此该端口还能再接一根线缆：来自你路由器的那根。cross-connect 和配线架一样增加 0.5 dB 损耗。cross-connect 的变更一律由数据中心以[远程协助](remote-hands.md)工单完成，即使在你自己的数据中心也是如此。

## 链路状态 {#link-state}

对每条链路，游戏从一个设备端口出发，沿着线缆经过配线架和 cross-connect 追踪到远端。满足以下条件时链路 up：

1. 路径两端都终止于设备端口（或终止于一条接到已就绪服务商的 cross-connect）；
2. 两个端口都插有 optic；
3. 两个 optic 类型和速率相同；
4. 线缆的光纤类型与 optic 匹配；
5. 两台设备都已通电；
6. 两个接口的管理状态都是 up；
7. 接收光功率不低于 optic 的灵敏度。

链路 down 时，DCIM 显示第一个适用的原因：

|原因|处理方法|
|---|---|
|`no cable`|路径不完整：某个端口或配线架端口没有接线|
|`no optic`|在缺少 optic 的端口插入 optic|
|`optic mismatch`|两端使用同一种 optic|
|`wrong fibre`|换成 optic 所需光纤类型的线缆|
|`unpowered`|某一端的设备没有通电的 PSU|
|`admin down`|某个接口在配置中被关闭（`ActivationPolicy=down`）|
|`low light`|接收功率低于 optic 灵敏度：光纤太长或经过的配线架太多。参见 [Optic](dc-optics.md#optical-power)。|

在路由器 shell 中，物理问题在 `ip link` 中显示为 `NO-CARRIER`，在 `networkctl` 中显示为 `no-carrier`。

## 查找接错的线缆 {#finding-a-wrong-cable}

当一条本应 up 的链路是 down，或者会话与意料之外的邻居建立时：

1. 在 DCIM 的连接表中搜索该端口，确认远端是你预期的设备和端口。
2. 与远端设备的端口对照：插错一个端口是常见错误。
3. 在监控中查看接收功率。接了线缆的端口显示 `LOS` 说明没有光到达：路径错误、类型不匹配，或远端没有发光。
4. 在你自己的数据中心可以亲自修复，否则下一个[远程协助](remote-hands.md)任务来移动线缆。
