---
title: OSPF
section: Concepts
order: 2
topics: ospf, igp
---
OSPF（开放最短路径优先）是一种内部网关协议（IGP）：它在同一网络的路由器之间运行，找出它们之间的最短路径。你用它让各路由器的 loopback 和内部链路彼此可达。客户路由和互联网路由不属于 OSPF，它们应放进 [BGP](bgp.md)。

## 工作原理 {#how-it-works}

共享同一条链路的路由器会成为邻居。每台路由器把自己的链路及其开销告诉其他所有路由器，因此每台路由器都掌握整个区域的完整拓扑。然后每台路由器各自计算到每个目的地的最短路径。某条链路故障时，路由器会重新计算，流量转移到次优路径。

## 开销 {#costs}

每个接口都有一个开销（cost）；一条路径的开销是其经过的各出接口开销之和，总和最低者胜出。开销相等意味着优先级相同。给较慢或不太想用的链路设置更高的开销。BIRD 中默认开销为 10。

## 区域 {#areas}

大型网络围绕骨干区域 area 0 把 OSPF 划分成多个区域，每台路由器只知道自己所在区域的完整地图。在 area 0 和另一个区域都有接口的路由器是区域边界路由器（ABR）：它把每个区域的路由汇总到其他区域，并且总是经过 area 0。区域内的路由（`RTS_OSPF`，birdc 显示为 ` I`）无论开销如何，总是胜过来自其他区域的路由（`RTS_OSPF_IA`，` IA`）。没有通往 area 0 的 ABR 的区域收不到其他区域的路由。小型网络只使用 area 0。

## 广播网段 {#broadcast-segments}

接口接在同一台交换机上的路由器共享一个网段。它们选出指定路由器（DR）和备份（BDR）：`priority` 最高者胜出（默认 1；`priority 0` 永远不会成为 DR），其次比较 router id，较高者胜出。每台路由器都与 DR 和 BDR 成为 `Full` 邻居；两者都不是的两台路由器之间保持 `2-Way`，这是正常的。连接两台路由器的线缆不需要 DR。

## Stub 接口 {#stub-interfaces}

stub（被动）接口会宣告其前缀，但不建立邻居。loopback 总是 stub。朝向其他公司的接口也应设为 stub，或者干脆不加入 OSPF：你绝不希望与服务商或客户建立 OSPF 邻居。

## OSPF 版本 {#ospf-versions}

OSPFv2 承载 IPv4，OSPFv3 承载 IPv6。双栈网络两者都要运行。在 BIRD 中它们是两个协议：`protocol ospf v2` 和 `protocol ospf v3`。参见 [BIRD 中的 OSPF](bird-protocols.md#ospf)。

## 检查 {#checking}

`birdc show ospf neighbors` 应显示每个邻居都处于 `Full` 状态（交换机上既非 DR 也非 BDR 的两台路由器之间为 `2-Way`）。`birdc show ospf interface` 显示每个接口的区域、状态和开销，`birdc show route protocol NAME` 列出 OSPF 计算出的路由。如果缺少某个邻居，请检查链路是否 up（`ip link`）、两端是否有同一子网的地址，以及两端是否在该接口上以同一区域运行 OSPF。
