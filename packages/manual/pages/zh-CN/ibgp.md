---
title: iBGP、路由反射器与 next hop self
section: Concepts
order: 3
topics: ibgp, route-reflector, next-hop-self
---
有多台边界路由器时，每台路由器都必须知道其他路由器从外部学到的路由。你自己路由器之间的 iBGP 会话负责传递这些路由。

## Loopback 会话 {#loopback-sessions}

在 loopback 地址之间而不是链路地址之间运行 iBGP。OSPF 让每个 loopback 都能经由所有可用路径到达，因此任意单条链路故障时会话都能保持。在 BIRD 中，把 `local`（或 `source address`）设为你的 loopback，把 `neighbor` 设为另一台路由器的 loopback。iBGP 会话默认为 multihop。

## 全互联规则 {#the-full-mesh-rule}

路由器不会把通过 iBGP 学到的路由传给另一个 iBGP 邻居。这是为了防止环路，因为在同一个 AS 内部 AS path 不会改变。这也意味着每台边界路由器都需要与其他每台建立会话：即全互联（full mesh）。n 台路由器需要 n×(n−1)/2 个会话。

## 路由反射器 {#route-reflectors}

路由反射器放宽了这条规则。它把来自客户端的路由传给所有 iBGP 邻居，把来自非客户端的路由传给它的客户端。客户端只需与反射器建立会话。被反射的路由带有 originator id 和 cluster list，防止它们绕回来形成环路。

在 BIRD 中，在反射器上用 `rr client;` 标记客户端。客户端不需要特殊配置。只有 iBGP 邻居可以作为客户端。

## Next hop self {#next-hop-self}

从上游学到的路由，其 next hop 是上游的链路地址。r1 通过 iBGP 把这条路由传给 r2 时，next hop 默认保持不变，而 r2 只有能到达该地址时才能使用这条路由。你的 OSPF 并不承载其他公司的链路网段，所以 r2 到达不了它，这条路由在 r2 上就无法使用。

在 iBGP 会话上配置 `next hop self`，会让 r1 把 next hop 替换为自己的地址。r2 通过 OSPF 到达 r1 的 loopback，流量就按 r2 → r1 → 上游的路径转发。在 BIRD 中它是一个 channel 选项：

```bird
protocol bgp r2 {
  local 10.255.0.1 as 64512;
  neighbor 10.255.0.2 as 64512;
  ipv4 { import all; export all; next hop self; };
}
```

`birdc show route all` 显示每条路由的 `BGP.next_hop`。如果某条路由在表中但没有标记 `*`，通常是因为 next hop 不可达。
