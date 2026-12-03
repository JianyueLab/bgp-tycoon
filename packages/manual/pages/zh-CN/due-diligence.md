---
title: 尽职调查与数据室
section: Business
order: 8
topics: due-diligence, data-room, acquisition
---
收购另一家网络之前，先查清楚你买的是什么。卖方会在浏览器里开放一个数据室，并给你一个登录其路由器的只读账号；你发现的每个问题，都应该压低你愿意支付的价格。示例中的收购目标叫 Kestrel Valley Internet（AS15623，`185.112.148.0/22` 和 `2a0b:7e40::/32`，路由器 `edge1.klm1` 和 `edge2.klm1`）；请使用你自己邮件里的名称。

## 数据室 {#the-data-room}

卖方的邮件里写着数据室地址 `dataroom.<对方域名>`，它也在浏览器的书签里。各个栏目：

|栏目|内容|
|---|---|
|概况|公司、它的 AS 和地址空间，上个月的收入、成本和利润|
|财务|十二个月的收入与成本（transit、托管与电力、人员、其他），最早的月份在前|
|客户|每个客户的 ASN、前缀、所在路由器和端口、合同号、端口、commit、单价、剩余月数和逾期未付金额|
|合同|上游 transit 合同：供应商、合同号、电路、commit、单价、期限和剩余月数|
|网络|网络拓扑图和路由器登录账号|
|号码资源|公司在 RIR 持有的 ROA 和 route object|

## 登录对方的路由器 {#logging-into-their-routers}

这些路由器运行 vendor-x。在终端里用尽职调查账号登录：

```text
$ ssh dd-audit@edge1.klm1
dd-audit@edge1> show bgp summary
```

这个账号的登录级别允许运行 show 命令、`ping` 和 `traceroute`。任何会修改路由器的操作都会被拒绝：

```text
dd-audit@edge1> configure
error: permission denied
```

## 要找什么 {#what-to-look-for}

|问题|在哪里看|
|---|---|
|客户会话没有导入过滤|`show configuration protocols bgp group customers`：每个 neighbor 都应该导入一条只接受该客户前缀的策略。导入一条以 `then accept` 结尾的策略的 neighbor，会接受客户发来的任何路由|
|过时的静态路由|`show configuration routing-options static`：指向已离开客户的路由，下一跳已不在任何接口上；对它们运行 `show route 176.124.190.0/24 exact` 什么也看不到|
|缺少 ROA|号码资源：公司的每个前缀都应该有一条对应其 AS 的 ROA。没有的话，丢弃 RPKI 未知路由的网络可能到不了它，而且任何人都能起源它|
|只有一家上游|拓扑图，以及两台路由器上的 `show bgp summary`：只有一个 transit 会话就是单点故障|
|即将到期的合同|合同：上游合同的剩余月数。快到期意味着要重新谈价格，或者没有 transit|
|没有前缀数量限制|`show configuration protocols bgp group customers`：没有 `prefix-limit` 的话，客户泄漏一张完整路由表就会塞满路由器|
|过时的 route object|号码资源：为公司已不再使用或宣告的前缀保留的 route object|
|逾期发票|客户：已经开票但没有收到钱的收入|

不是每个收购目标都有所有这些问题：逐项检查，不要想当然。记下你在哪里看到每个发现；尽职调查报告会问到。

## 成交之后 {#after-closing}

交易完成后，这个网络就归你了：

- 路由器成为你的设备。用你自己的账号登录（`ssh edge1.klm1`），拥有完整权限，`configure` 可以使用。
- 对方的站点作为远程数据中心出现在 [DCIM](app-dcim.md) 中：两台路由器在它们的机柜里，每个客户和上游都在一条 cross-connect 上。那里的工作要通过[远程协助](remote-hands.md)完成。
- 公司的地址空间、ROA 和 route object 转入你在 [RIR 门户](registry.md)的账户，它的 AS 出现在“自治系统号（ASN）”一栏里。

然后开始迁移：用 [local-as](vx-local-as.md) 把客户的会话迁到你的 AS 上，从你的 AS 宣告他们的前缀，修好 ROA 和 route object。

## 退还旧 AS {#returning-the-old-as}

RIR 门户的“号码资源”栏目列出你持有的 ASN；收购来的那个有一个“退还注册机构”按钮。只要这个 AS 还在使用，注册机构就会拒绝：

- 还有 route object 或 ROA 引用它：先删除它们；
- 某台以这个 AS 运行的路由器（它的 `routing-options autonomous-system`，或者大部分 protocol 用这个 AS 的 BIRD 路由器）还有 BGP 会话处于建立状态；
- 网络上还有路由器持有以它为起源的路由。

客户会话上以旧 AS 配置的 `local-as` 不算：退还之后，客户仍然可以继续与它建立会话。
