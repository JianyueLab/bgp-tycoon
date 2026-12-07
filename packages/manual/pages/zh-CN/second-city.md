---
title: 演练 - 第二座城市
section: Business
order: 7
topics: tutorial-second-city, dual-homing, hot-potato, cold-potato
---
第 6 章开启第二座城市：一个数百公里外的[远程数据中心](remote-datacenter.md)、一条连过去的长途电路、当地的 transit（上游互联网接入）上游，以及一个希望在两座城市各接一条电路的客户。本章以一次光纤中断收尾。本演练按章节一步步走。示例使用第二座城市 Vossberg（站点 `vsb1`，路由器 `br1.vsb1`）、本地路由器 `br1.ald1` 和 `br2.ald1`，以及 AS207257；请换成你自己邮件中的名称和地址。

## 1. 第二座城市的路由器 {#1-a-router-in-the-second-city}

在[产品目录](app-catalogue.md)中选择远程数据中心作为目的地，订购一台 r-small、LR 光模块（optic）和跳线。到货需要 3 个工作日。那里没有你的员工，所以 [DCIM](app-dcim.md) 中对该站点的每个操作都会变成一张[远程协助](remote-hands.md)工单：先安装路由器，收到完工邮件后，再把两路电源接到 A、B 供电路。每十个工单就有一个出错；继续之前请在 DCIM 中逐一检查。

## 2. 长途电路 {#2-a-long-haul-circuit}

每家运营商都在自己的光纤上销售两个数据中心之间的同一条路由：参见[长途电路](carrier-portal.md)。直达路由贵，时延最短；绕远的路由便宜而慢。交付周期长达数周，所以要尽早下单。订单邮件和两份 LOA 写明了每一端的 cross-connect（交叉连接）和配线架端口。

一条电路就足以连通两座城市。再向另一家运营商订一条走不同路由的电路，光纤被挖断时骨干网仍然在线。这就是冗余：同一家运营商的两条电路往往共用一条管道，一台挖掘机就能把两条都挖断。

## 3. 跨城市的 OSPF 和 iBGP {#3-ospf-and-ibgp-across-the-cities}

现在就用与电路速率相同的 LR 光模块把两端接好，这样运营商交付电路当天链路就会起来。两端各配一个 /31 地址，并在新路由器上配置环回地址：

```networkd 30-eth3.network
[Match]
Name=eth3

[Network]
Address=10.0.13.1/31
Address=fd00:13::1/127
```

新路由器在电路上运行 OSPF，开销高于城内链路，并与每台本地路由器的环回地址建立 iBGP。在每台本地路由器上添加对应的 iBGP 会话，并把电路接口加入你已在运行的 OSPF 协议的 area 0：第二个 OSPF 协议会是一个独立的域，本地路由器之间无法通过它学到彼此的路由。

```bird
router id 185.232.112.4;
protocol device {}
protocol kernel { ipv4 { export all; }; }
protocol direct { ipv4; ipv6; interface "lo"; }
protocol static { ipv4; route 185.232.112.0/24 blackhole; }
filter announce { if source = RTS_STATIC then accept; reject; }

protocol ospf v2 core {
  area 0 {
    interface "eth3" { cost 100; };
    interface "lo" { stub; };
  };
}

protocol bgp ibgp_br1 {
  local as 207257;
  neighbor 185.232.112.1 as 207257;
  source address 185.232.112.4;
  ipv4 { import all; export all; next hop self; };
}

protocol bgp ibgp_br2 {
  local as 207257;
  neighbor 185.232.112.2 as 207257;
  source address 185.232.112.4;
  ipv4 { import all; export all; next hop self; };
}
```

电路起来后，`birdc show ospf neighbors` 会显示对端路由器为 Full，跨电路的 `ping` 会显示其路由的时延。

## 4. 第二座城市的上游 {#4-upstream-in-the-second-city}

第二座城市的上游把端口作为 cross-connect 交付到远程数据中心第一个配线架的端口 1。让远程协助把它接到路由器上，在该端口配置上游邮件中的地址，并像[第一个上游](first-upstream.md)那样为每个地址族建立一个会话。只导出你自己和你客户的路由：

```bird
filter announce { if source = RTS_STATIC then accept; reject; }

protocol bgp vlt {
  local as 207257;
  neighbor 91.207.55.10 as 41234;
  ipv4 { import all; export filter announce; };
}
```

## 5. 横跨两座城市的客户 {#5-a-customer-in-both-cities}

dual-homed（双归属）客户在每座城市各有一条电路，两条使用同一个 AS。签约后，邮件操作会发出两份 LOA，每个数据中心一份。把每个 cross-connect 送到各自数据中心的空闲配线架端口并接好：本地接到本地路由器，第二座城市接到那里的路由器。把客户的 AS 加入你的 as-set，把它的前缀加入每台路由器的 announce 过滤器，然后在每条线路上为每个地址族运行一个会话，使用常规的[导入过滤器](provisioning.md#5-configure-the-sessions)：

```bird
protocol bgp cust_c6_b {
  local as 207257;
  neighbor 10.255.6.3 as 202997;
  ipv4 { import where net ~ [ 31.172.6.0/24 ]; export all; };
}
```

两座城市各有一台路由器收到客户的前缀，客户就在两座城市都上线了。任何一座城市断了链路，另一座仍能承载该客户。

## 6. Hot potato 还是 cold potato {#6-hot-or-cold-potato}

路由器分布在两座城市后，由你决定流量从哪里离开网络：

|策略|效果|做法|
|---|---|---|
|Hot potato（热土豆）|每座城市尽快把流量交给本地上游。电路承载很少。|给第二座城市的上游设置与本地首选上游相同的 local-pref。|
|Cold potato（冷土豆）|所有流量从一座城市的上游离开；另一座城市的流量经骨干网拉过去。|把远端上游的 local-pref 设得更低，并在出口城市的线路上给 dual-homed 客户发送更低的 MED。|

local-pref 决定你的路由器从哪里出去（[最佳路径选择](bgp.md#best-path-selection)）。MED 是客户那一侧：两条线路来自同一个 AS，所以客户的路由器会比较它们的 MED，把流量送进 MED 更低的那条线路。在每台路由器上用 `birdc show route for <address> all` 检查结果。只有在每个上游都正常时，你的选择才算数：在某个上游的维护日或它出故障时，不管你怎么选，路由都会绕开它，所以要等它恢复后才判断。

```bird
filter med_near { bgp_med = 10; accept; }
filter med_far { bgp_med = 50; accept; }

protocol bgp cust_c6 {
  local as 207257;
  neighbor 10.255.6.1 as 202997;
  ipv4 { import where net ~ [ 31.172.6.0/24 ]; export filter med_near; };
}
```

另一座城市的线路用 `med_far` 导出。

## 7. 中断 {#7-the-cut}

挖掘机迟早会找到这根光纤。电路两端都失去光信号，OSPF 断开邻接，跨电路的 iBGP 会话中断。接下来会怎样，取决于你搭建了什么：

- 有第二条不同路由的电路时，OSPF 切到它上面，其他一切不变：流量留在你的骨干网上。
- 只有一条电路时，每座城市各自为政。dual-homed 客户仍然可达，因为每座城市的上游仍能从本城的线路收到它的前缀。只接在一座城市的客户，会失去另一座城市上游背后的互联网。

立刻向运营商提一张[供应商工单](app-tickets.md#supplier-tickets)：他们知道后会在 SLA 内熔接光纤，没人告诉他们就要晚得多。客户在整个中断期间都能从每个上游到达，本章就完成了。因自身维护或故障而中断的上游不计入。
