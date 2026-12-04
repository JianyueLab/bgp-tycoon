---
title: 演练 - 收购
section: Business
order: 10
topics: tutorial-acquisition, migration, interconnect
---
第 7 章要收购一家公司：CEO 提出收购，你来核查（[尽职调查](due-diligence.md)），谈妥价格（[收购公司](acquisitions.md)），然后把它的网络迁入你的网络，而且不能让任何一家客户察觉。本演练一步步跟随迁移过程。示例使用收购目标 Kestrel Valley Internet（AS15623，`185.112.148.0/22` 和 `2a0b:7e40::/32`，路由器 `edge1.klm1` 和 `edge2.klm1`，环回地址 `185.112.148.1` 和 `185.112.148.2`）、你的路由器 `br1.ald1`（环回地址 `185.232.112.1`）和你的 AS207257；请使用你自己邮件中的名称和地址。

## 步骤的顺序 {#the-order-of-the-steps}

每一步都在网络上检查；迁移期间的每天早上，CTO 都会检查目标公司的每家客户是否仍能往返 Internet。某天早上断网的客户会拉低迁移的评级：

|断网的客户·早晨|评级|
|---|---|
|没有|A|
|最多 3 个|B|
|最多 10 个|C|
|更多|D|

下面的顺序能让每家客户保持在线：他们的路由器自始至终面对同一个邻居和同一个 AS，而在你的骨干网能接手之前，旧的 transit（上游互联网接入）继续承载他们。

## 1. 互联两个网络 {#1-interconnect-the-networks}

交割之后，运营商门户就能订购从本地和第二座城市到目标公司站点的电路了（[长途电路](carrier-portal.md)）。订购一条；把 LR 光模块（optic）和跳线运到两个站点。在目标公司站点，所有操作都是[远程协助](remote-hands.md)工单：把电路接到第一台路由器的一个空闲端口上，就在它的 transit 端口旁边。

两端各配一个 /31 和一个 /127 地址：

```networkd 70-eth8.network
[Match]
Name=eth8

[Network]
Address=10.0.30.0/31
Address=fd00:30::/127
```

然后在两个 ASN 之间运行 eBGP，每个地址族一个会话。你这一侧导入目标公司发来的路由，暂时什么都不导出：

```bird
protocol bgp acq_klm1 {
  local as 207257;
  neighbor 10.0.30.1 as 15623;
  ipv4 { import all; export none; };
}

protocol bgp acq_klm1_6 {
  local as 207257;
  neighbor fd00:30::1 as 15623;
  ipv6 { import all; export none; };
}
```

在目标公司的第一台路由器上，建一个面向你的组，只导出目标公司自己的前缀和它客户的前缀，并以自己为 next hop。这台路由器已经有自己的 AS、`all-customers` 前缀列表和 `from-transit` 策略；开头几行就是它们，仅供参考：

```vendorx
set routing-options autonomous-system 15623
set policy-options prefix-list all-customers 31.172.201.0/24
set policy-options policy-statement from-transit then accept
set interfaces xe-0/0/45 description "interconnect: ald1"
set interfaces xe-0/0/45 unit 0 family inet address 10.0.30.1/31
set interfaces xe-0/0/45 unit 0 family inet6 address fd00:30::1/127
set policy-options policy-statement to-player term own from route-filter 185.112.148.0/22 exact
set policy-options policy-statement to-player term own from route-filter 2a0b:7e40::/32 exact
set policy-options policy-statement to-player term own then next-hop self
set policy-options policy-statement to-player term own then accept
set policy-options policy-statement to-player term customers from prefix-list all-customers
set policy-options policy-statement to-player term customers then next-hop self
set policy-options policy-statement to-player term customers then accept
set policy-options policy-statement to-player then reject
set protocols bgp group player type external
set protocols bgp group player peer-as 207257
set protocols bgp group player import from-transit
set protocols bgp group player export to-player
set protocols bgp group player neighbor 10.0.30.0
set protocols bgp group player neighbor fd00:30::
```

运营商交付电路的当天，会话就会建立。

## 2. 为客户配置 local-as {#2-local-as-for-the-customers}

现在让目标公司的路由器运行你的 AS。他们客户的路由器仍与 AS15623 对等，而且不能察觉：给客户组配置 [local-as](vx-local-as.md) 15623。`private` 让客户发给你的路由不带 AS15623；`no-prepend-global-as` 让你发给他们的路由不带你的 AS，这样他们看到的和以前完全一样。transit 暂时保持在 AS15623 上，面向你的组变成 iBGP。在第一台路由器上，`cluster` 让它为你充当路由反射器，第二台路由器的客户经由它到达你：

```vendorx
set routing-options autonomous-system 207257
set protocols bgp group customers type external
set protocols bgp group customers local-as 15623 private no-prepend-global-as
set protocols bgp group transit type external
set protocols bgp group transit peer-as 43219
set protocols bgp group transit local-as 15623
set protocols bgp group player type internal
set protocols bgp group player cluster 185.112.148.1
```

两台路由器要一次改完：只要一台运行 AS207257 而另一台运行 AS15623，它们之间的 iBGP 会话就会断开，第二台路由器会失去 transit。`delete protocols bgp group player peer-as` 删除面向你的组里旧的对端 AS。在你这一侧，同样的会话变成 iBGP，并导出你的路由：

```bird
protocol bgp acq_klm1 {
  local as 207257;
  neighbor 10.0.30.1 as 207257;
  ipv4 { import all; export all; next hop self; };
}
```

在任一台路由器上，`show bgp neighbor` 会显示每个客户会话的 `Local AS: 15623 Local System AS: 207257`。

## 3. 骨干网 {#3-the-backbone}

在互联链路上运行 OSPF，开销设为 100，与你的长途链路相同，放在你已经在运行的 area 0 中，使环回地址互相可达。然后在环回地址之间建立 iBGP：目标公司的每台路由器都与你的路由器建立，next hop self。

```bird
protocol ospf v2 core {
  area 0 {
    interface "eth3" { cost 10; };
    interface "eth8" { cost 100; };
    interface "lo" { stub; };
  };
}

protocol bgp ibgp_edge1 {
  local as 207257;
  neighbor 185.112.148.1 as 207257;
  source address 185.232.112.1;
  ipv4 { import all; export all; next hop self; };
}
```

在目标公司的路由器上（OSPF 那一行只在第一台上配置）：

```vendorx
set routing-options autonomous-system 207257
set protocols ospf area 0.0.0.0 interface xe-0/0/45.0 metric 100
set protocols bgp group core type internal
set protocols bgp group core neighbor 185.232.112.1 local-address 185.112.148.1
```

第一台路由器上的 `show ospf neighbor` 显示你的路由器为 Full；每台上的 `show bgp summary` 显示与你的环回地址的会话为 Established。

## 4. 从我们的 AS 发出前缀 {#4-prefixes-from-our-as}

目标公司的前缀现在从 AS207257 发出，它客户的前缀经由你发出：

1. 在 [RIR 门户](registry.md)为两个前缀添加 origin 为 AS207257 的 ROA 和 route object，并把客户的 ASN 加入你的 as-set。客户自己的 route object 随收购一起转了过来。
2. 把这些前缀加入有互联链路的那台路由器的 announce 过滤器。
3. 第二天早上，新 ROA 到达 [RPKI](rpki.md) 缓存后，删除所有指向 AS15623 的 ROA 和 route object，并断开目标公司的 transit：不能再有任何路由经由 AS15623 到达上游。

```bird
filter announce {
  if source = RTS_STATIC then accept;
  if net ~ [ 185.112.148.0/22 ] then accept;
  if net ~ [ 2a0b:7e40::/32 ] then accept;
  if net ~ [ 31.172.201.0/24 ] then accept;
  reject;
}
```

```text
noc@edge1> configure
noc@edge1# delete protocols bgp group transit
noc@edge1# commit
commit complete
```

如果顺序反过来，在缓存跟上之前上游会丢弃这些前缀：目标公司自己的地址空间会断网一天。

## 5. 退役旧 AS {#5-retire-the-old-as}

在 RIR 门户的“资源”中归还 AS15623；只要还有东西在用它，注册机构就会拒绝（[归还旧 AS](due-diligence.md#returning-the-old-as)）。客户的 local-as 不算在内。然后在[财务](app-finance.md)的“合同”中对目标公司的上游合同发出解约通知：它不再续约，到期次日上游会拆除 cross-connect。

本章到此结束。CTO 会给迁移评级，[董事会](board.md)会在五个工作日后进行最终审议。
