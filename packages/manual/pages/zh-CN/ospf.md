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

大型网络会把 OSPF 划分为围绕骨干区域 area 0 的多个区域。小型网络只用 area 0。

## Stub 接口 {#stub-interfaces}

stub（被动）接口会通告其前缀，但不建立邻居。loopback 总是 stub。朝向其他公司的接口也应设为 stub，或者干脆不加入 OSPF：你绝不希望与服务商或客户建立 OSPF 邻居。

## OSPF 版本 {#ospf-versions}

OSPFv2 承载 IPv4，OSPFv3 承载 IPv6。双栈网络两者都要运行。在 BIRD 中它们是两个协议：`protocol ospf v2` 和 `protocol ospf v3`。参见 [BIRD 中的 OSPF](bird-protocols.md#ospf)。

## 检查 {#checking}

`birdc show ospf neighbors` 应显示每个邻居都处于 `Full` 状态。`birdc show route protocol NAME` 列出 OSPF 计算出的路由。如果缺少某个邻居，检查链路是否 up（`ip link`）、两端地址是否在同一子网，以及两端是否在同一区域的该接口上运行 OSPF。
