---
title: BGP
section: Concepts
order: 1
topics: bgp
---
互联网由数以万计的网络组成，每个网络由一个组织运营，并以自治系统号（ASN）标识。BGP（边界网关协议）就是这些网络相互告知自己能到达哪些地址的方式。

## 会话 {#sessions}

两台交换 BGP 路由的路由器之间有一个会话。双方各自配置对方的地址和 AS 号。两个 AS 号不同时，是外部会话（eBGP），通常在不同公司之间；相同时，是同一网络内路由器之间的内部会话（iBGP）。参见 [iBGP](ibgp.md)。

## 会话状态 {#session-states}

|状态|含义|
|---|---|
|`Established`|会话已建立，正在交换路由。|
|`Idle`|BGP 没有在尝试连接，通常是因为没有到邻居的路由（`Socket: No route to host`），或源地址不在本路由器上（`Socket: Cannot assign requested address`）。|
|`Connect`|报文发出去了但没有回应（`Socket: Connection timed out`）。检查路径以及对端回到你这边的路由。|
|`Active`|邻居有回应但拒绝了，因为它没有为你的地址配置会话（`Socket: Connection refused`），或 AS 号不匹配（`Error: Bad peer AS`）。|

`birdc show protocols` 显示状态和原因。参见 [birdc](cmd-birdc.md#show-protocols)。

## 路由与属性 {#routes-and-attributes}

一条 BGP 路由就是一个前缀加上若干属性：

- **AS path：**该宣告经过的 AS，最近的在前。最后一个 AS 是起源（origin）AS。路由器会丢弃路径中已包含自身 AS 的路由，以防止环路。
- **next hop（下一跳）：**流量要转发到的地址。
- **local-pref（本地优先级）：**你在导入时设定的数字，只在你的 AS 内部有效。默认 100。
- **MED**（多出口鉴别器）：邻居给出的提示，告诉你应使用多条链路中的哪一条进入它的网络。越低越好。
- **community（团体属性）：**例如 `(64600, 100)` 这样的标签，网络之间用它传递信息：路由是在哪里学到的，或者应该如何处理它。
- **Origin：**路由是如何进入 BGP 的：IGP、EGP 或 incomplete。

## 最优路径选择 {#best-path-selection}

当同一前缀有多条路由到达时，路由器按以下顺序比较并选出一条：

1. local-pref 最高；
2. AS path 最短；
3. origin 最低（IGP 优于 EGP 优于 incomplete）；
4. MED 最低，仅在来自同一邻居 AS 的路由之间比较；
5. eBGP 优于 iBGP；
6. 到 next hop 的 IGP 开销最低（热土豆路由：在最近的出口把流量交出去）；
7. 邻居的 router id 最低（对于反射路由则比较 originator）；
8. cluster list 最短，然后是邻居地址最低。

next hop 不可达的路由根本不会被使用。

local-pref 是你控制出向流量最有力的工具。对于入向流量，你只能影响别人，例如通过前置（prepend）自己的 AS 让路径看起来更长，或者使用服务商文档中说明的 community。

## 跨协议的路由选择 {#route-selection-across-protocols}

BIRD 可能从多个协议得到同一前缀的路由，优先级（preference）最高的会被使用：直连接口 240、静态 200、OSPF 150、BGP 100。

## 过滤器 {#filters}

每个会话都有一个 import 过滤器和一个 export 过滤器。import 过滤器保护你免受错误路由的影响；export 过滤器决定你向外界宣告什么。一个把从某个服务商学到的所有路由都导出给另一个服务商的网络，就成了它们之间的免费 transit，这称为路由泄露。向服务商和 peer 只导出你自己的前缀和客户的前缀。参见[过滤器](bird-filters.md)。
