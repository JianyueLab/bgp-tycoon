---
title: 黑洞与 DDoS
section: Concepts
order: 9
topics: blackhole, blackholing, ddos, scrubbing, rfc7999
---
流量型 DDoS 攻击向一个地址发送的流量，超过沿途链路的承载能力。洪泛流量经由你的上游进入，所以在到达客户之前，就先塞满了你到上游的端口。在你自己的路由器上丢弃并没有用：那时链路已经满了，后面的其他客户也都受影响。

有两种办法可以在它到达你之前挡住：

- **黑洞（blackholing）**：请上游在它自己的网络里丢弃所有发往被攻击地址的流量。这个地址会断，其他一切恢复正常。
- **流量清洗（scrubbing）**：上游为某个前缀清洗流量，丢掉攻击，把其余流量送达。什么都不会断，但要花钱。

## BLACKHOLE community {#the-blackhole-community}

RFC 7999 为黑洞定义了一个公认的 BGP community（团体属性）：`65535:666`，名为 BLACKHOLE。你为被攻击的地址宣告一条更具体的路由，通常是主机路由（IPv4 中的 `/32`），并带上这个 community。支持黑洞的上游会：

- 接受这条更具体的路由（它的前缀过滤器平时会丢弃比你登记的前缀更长的路由），前提是它位于登记给你或你某个客户的前缀之内，
- 给它加上 `NO_EXPORT`（`65535:65281`），使其不再继续传播，
- 在它自己的网络里把发往它的所有流量送进丢弃路由。

不带这个 community，上游的过滤器会像丢弃其他更具体路由一样丢掉这条主机路由，什么都不会改变。

## 宣告黑洞路由 {#announcing-a-blackhole-route}

用一条静态丢弃路由把被攻击的地址放进路由表，并在发往上游时打上标记。本例中被攻击的主机是 `185.232.112.10`：

```bird
define OWN4 = [ 185.232.112.0/24 ];

protocol device {}

protocol static {
  ipv4;
  route 185.232.112.0/24 blackhole;
}

protocol static ddos {
  ipv4;
  route 185.232.112.10/32 blackhole;
}

filter to_upstream {
  if net = 185.232.112.10/32 then {
    bgp_community.add((65535, 666));
    accept;
  }
  if net ~ OWN4 then accept;
  reject;
}

protocol bgp bit {
  local as 207257;
  neighbor 212.103.28.48 as 25834;
  ipv4 { import all; export filter to_upstream; };
}
```

把它宣告给攻击流量进入的那个上游；保险起见，宣告给每个上游。被攻击的地址也可以是客户的：客户的前缀必须已登记（IRR 中有它的 route object，你的 as-set 中有它的 AS），而这本来就是上游接受客户前缀的前提。参见 [RIR 与 IRR](registry.md)。

检查：

- 在你的路由器上，`birdc show route for 185.232.112.10` 显示静态 `blackhole` 路由。
- `birdc show route all for 185.232.112.10/32 export bit` 显示经过 export 过滤器之后发出的路由，带有 `BGP.community: (65535,666)`。
- 在 Monitor 中，上游链路和客户链路重新空了下来。

攻击结束、客户想要回这个地址时，删除 `ddos` 协议并运行 `birdc configure`。

## 流量清洗 {#scrubbing}

你的 transit（上游互联网接入）供应商在各自门户中出售按需流量清洗，位于 [浏览器](app-browser.md#supplier-portals) 的 **DDoS 防护** 下。一笔订单保护你或在线客户地址空间内的一个 IPv4 前缀 7 天，下单时收费。它只清洗进入该供应商网络的攻击流量：请向攻击流量进入的那个上游订购。

## 用哪一种 {#which-one-to-use}

|黑洞|流量清洗|
|---|---|
|免费|每笔订单收费|
|攻击期间被攻击的地址无法访问|被攻击的地址照常工作|
|需要修改你路由器的配置|在门户里下一笔订单|
|对你宣告过的每个上游都有效|只对你下单的那个上游有效|
