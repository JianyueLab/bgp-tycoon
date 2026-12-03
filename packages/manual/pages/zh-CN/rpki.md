---
title: RPKI
section: Concepts
order: 4
topics: rpki, roa
---
BGP 别人说什么就信什么。任何网络都可以宣告任何前缀，无论出于失误还是故意，从而把本该发给别人的流量吸引过来。这称为劫持。

RPKI（资源公钥基础设施）让地址块的持有者发布经过签名的声明，称为 ROA（路由来源授权）。一个 ROA 表示：该前缀在不超过该 max length（最大长度）的范围内，可以由该 AS 起源。

验证路由的网络会把每条宣告与已发布的 ROA 进行比对：

|状态|含义|
|---|---|
|valid（有效）|有 ROA 覆盖该前缀，长度在最大长度之内，且起源 AS 匹配|
|invalid（无效）|有 ROA 覆盖该前缀，但起源 AS 或长度不匹配|
|not found（未找到）|没有 ROA 覆盖该前缀|

许多网络会丢弃无效路由。由此有两点结论：

- 为你宣告的每个前缀创建 ROA，这样别人才能丢弃对你地址空间的劫持。
- 如果你宣告的前缀比 ROA 最大长度允许的更具体，进行验证的网络会丢弃它。宣告之前先更新 ROA。

## 在游戏中 {#in-the-game}

ROA 在[浏览器](app-browser.md)里的 RIR 门户中创建。你的上游和 IX route server 会把你发送的路由与它们的 RPKI 缓存服务器当天早上发布的 ROA 比对并丢弃无效路由，因此错误的 ROA 会在第二天让你的前缀从互联网上消失。

你自己的路由器也可以验证收到的路由。每个上游都运行一台公共 RPKI 缓存服务器，每天早上发布一次 ROA，所以今天创建的 ROA 明天才会到达做验证的路由器。`linux-bird` 路由器参见 [BIRD 中的 RPKI](bird-rpki.md)，`vendor-x` 路由器参见 [vendor-x 路由验证](vx-rpki.md)，另见 [RIR 与 IRR](registry.md)。
