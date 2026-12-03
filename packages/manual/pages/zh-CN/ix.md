---
title: 互联网交换中心与 peering
section: Concepts
order: 5
topics: ix, peering
---
transit（上游互联网接入）每兆比特都要花钱。peering（对等互联）更便宜：两个网络互相为对方自己的客户交换流量，通常是免费的。

## Peering {#peering}

在 peering 会话中，双方都只导出自己的路由和客户的路由，绝不导出来自服务商或其他 peer 的路由。每一方收到的只是互联网的一小部分：对方自己的网络。其余一切仍然走 transit。给 peer 路由设置比 transit 路由更高的 local-pref，让发往该 peer 的流量走便宜的路径。

## 互联网交换中心 {#internet-exchanges}

互联网交换中心（IX）是数据中心里的一台共享交换机。每个成员用一个端口接入，并在交换中心的 peering 网络中获得一个地址。通过这一个端口，成员可以与任何其他成员 peering，不需要新增线缆。你需要为端口付费。

大多数 IX 都运行 route server（路由服务器）。route server 收集每个成员的路由并转发出去，因此一个 BGP 会话（或者为冗余起见两个）就能让你获得所有使用它的成员的路由。route server 不会把自己的 AS 插入路径。

对在 IX 收到的路由要仔细过滤：只接受某个成员有权宣告的前缀，绝不接受 default route（默认路由）或你自己的前缀。

## 在游戏中 {#in-the-game}

AMIX 成员门户（[浏览器](app-browser.md)中的 `my.amix.net`）列出各成员及其 peering 策略、route server 和端口价格。它的 route server 和上游一样根据 IRR 数据生成过滤器；参见 [RIR 与 IRR](registry.md#irr-objects)。

从申请端口到让 peering 胜过 transit，加入交换中心的完整步骤见 [演练 - 加入 IX](join-ix.md)。
