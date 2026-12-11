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

## 外部路由 {#external-routes}

路由器可以把 OSPF 之外的路由引入 OSPF：它的 OSPF channel 的 export 过滤器挑选 static 路由和 `protocol direct` 的前缀，它们就成为外部路由，这台路由器也就成了 AS 边界路由器（ASBR）。BIRD 给它们类型 2、度量 10000；birdc 显示为 ` E2 (150/M1/10000)`，其中 M1 是到 ASBR 的距离，过滤器看到的是 `source = RTS_OSPF_EXT2`。区域内的路由和来自其他区域的路由都优先于外部路由。

```bird
protocol ospf v2 core {
  ipv4 { import all; export where source = RTS_STATIC; };
  area 0 {
    interface "eth3";
  };
}
```

## stub 区域与 NSSA {#stub-and-nssa-areas}

stub 区域不接收外部路由：它的 ABR 改为发送一条默认路由（`0.0.0.0/0`，开销为 `default cost`，未设置时为 1000）。没有 `summary yes` 时 ABR 不发送其他任何东西，所以区域内的路由器只看到本区域和默认路由。NSSA（not-so-stubby area）同样收到默认路由，还可以有自己的 ASBR：它的外部路由在 NSSA 内以类型 7 传播，由一台 ABR（转换者）把它们变成面向网络其余部分的普通外部路由。有多台 ABR 时，由写了 `translator yes` 的那台转换，否则由路由器 ID 最高的那台转换。

区域 0 不能是 stub 或 NSSA。一个区域的所有路由器必须在区域类型上一致，否则会丢弃彼此的 hello：不会出现邻居，BIRD 记录 `area type mismatch`。

```bird
protocol ospf v2 branch {
  area 1 {
    stub;
    default cost 50;
    interface "eth3";
  };
}
```

## 虚链路 {#virtual-links}

每个区域都必须与区域 0 相连。不相连的区域可以通过穿过另一区域的虚链路接上：在两端的中转区域里各写一条指向对方的 `virtual link ROUTER-ID;`。两端在中转区域内能互相到达后，这条链路作为骨干链路建立起来（在 `show ospf neighbors` 中为 `vlink1`），开销是两者在那里的距离，远端区域的那台路由器成为 ABR。stub 区域和 NSSA 不能作为中转区域。

```bird
protocol ospf v2 core {
  area 1 {
    interface "eth3";
    virtual link 10.255.0.1;
  };
  area 2 {
    interface "eth4";
  };
}
```

## 等价路径 {#equal-cost-paths}

当到达某目的地的多条路径开销相同时，BIRD 会全部保留（ECMP；`ecmp yes`，最多 16 个 next hop），由内核在它们之间分担流量：`ip route` 显示一条路由，每条路径一行 `nexthop`；`birdc show route` 每条路径一行 `via`。每条流只走一条路径，所以 ping 和 traceroute 只沿其中一条；大量的流按各接口的 `ecmp weight` 比例分布到所有路径上。某个 next hop 失效时，它的份额立即转到其他路径。`ecmp no` 只保留一条路径。static 路由可以写多个 `via`，而 BGP 路由在内核协议中配置 `merge paths` 后会成为内核中的多路径路由。

```text
root@br1:~# ip route show 10.255.0.4/32
10.255.0.4/32 proto bird metric 32
	nexthop via 10.0.12.1 dev eth3 weight 1
	nexthop via 10.0.13.1 dev eth4 weight 1
```

## 认证 {#authentication}

在接口上配置 `authentication simple`（明文密码，仅 OSPFv2）或 `authentication cryptographic`（带密钥的摘要）以及 `password "TEXT";`，可以保护邻接关系。两端的类型和密码必须相同，否则彼此丢弃对方的报文：`show ospf neighbors` 中邻居处于 `Init`，不交换路由，BIRD 记录 `Authentication failed for nbr … - wrong password`。

```bird
protocol ospf v2 core {
  area 0 {
    interface "eth3" {
      authentication cryptographic;
      password "s3cret";
    };
  };
}
```

## 广播网段 {#broadcast-segments}

接口接在同一台交换机上的路由器共享一个网段。它们选出指定路由器（DR）和备份（BDR）：`priority` 最高者胜出（默认 1；`priority 0` 永远不会成为 DR），其次比较 router id，较高者胜出。每台路由器都与 DR 和 BDR 成为 `Full` 邻居；两者都不是的两台路由器之间保持 `2-Way`，这是正常的。连接两台路由器的线缆不需要 DR。

## Stub 接口 {#stub-interfaces}

stub（被动）接口会宣告其前缀，但不建立邻居。loopback 总是 stub。朝向其他公司的接口也应设为 stub，或者干脆不加入 OSPF：你绝不希望与服务商或客户建立 OSPF 邻居。

## OSPF 版本 {#ospf-versions}

OSPFv2 承载 IPv4，OSPFv3 承载 IPv6。双栈网络两者都要运行。在 BIRD 中它们是两个协议：`protocol ospf v2` 和 `protocol ospf v3`。参见 [BIRD 中的 OSPF](bird-protocols.md#ospf)。

## 检查 {#checking}

`birdc show ospf neighbors` 应显示每个邻居都处于 `Full` 状态（交换机上既非 DR 也非 BDR 的两台路由器之间为 `2-Way`）。`birdc show ospf interface` 显示每个接口的区域、状态和开销，`birdc show route protocol NAME` 列出 OSPF 计算出的路由。如果缺少某个邻居，请检查链路是否 up（`ip link`）、两端是否有同一子网的地址，以及两端是否在该接口上以同一区域运行 OSPF。停在 `Init` 的邻居是认证类型或密码不同；始终不出现的邻居可能位于类型不同的区域。
