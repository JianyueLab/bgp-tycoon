---
title: BIRD 协议：device、direct、kernel、static、OSPF
section: BIRD reference
order: 2
topics: bird-protocols, bird-static, bird-direct, bird-kernel, bird-ospf
---
protocol 块用来启动一个路由协议实例：

```text
protocol TYPE [NAME] [from TEMPLATE] { options }
```

没有名称时，BIRD 以类型加编号命名实例：`device1`、`static1`、`static2` 等。`birdc show protocols` 会列出这些名称。所有协议都接受 `description "…";` 和 `debug …;`，但会忽略它们。BGP 有单独的页面：[BIRD 中的 BGP](bird-bgp.md)。

## Channel {#channels}

承载路由的协议每个地址族各有一个 channel：`ipv4` 和 `ipv6`。channel 可以单独写（`ipv4;`），也可以带选项：

```text
ipv4 {
  import all | none | filter NAME | filter { … } | where CONDITION;
  export all | none | filter NAME | filter { … } | where CONDITION;
};
```

只有 BGP 和 kernel channel 接受过滤器。在 `direct`、`static` 和 `ospf` channel 上只允许 `all` 和 `none`。`table master4;` 和 `table master6;` 会被接受；不支持其他路由表。

## device {#device}

```bird
protocol device {}
```

从内核读取接口列表。没有它，BIRD 不知道任何接口：BGP 会话停在 `Idle`，信息为 `Neighbor address … not reachable`；OSPF 不在任何接口上运行；经网关 `via` 的静态路由不会安装；`birdc show interfaces` 为空。它的选项（`scan time`、`interface`）会被接受但忽略。

## direct {#direct}

把接口地址的前缀放入路由表，这样就可以用 `source = RTS_DEVICE` 导出它们。

```bird
protocol direct {
  ipv4;
  ipv6;
  interface "lo", "eth*";
}
```

- 没有 `interface` 时使用所有接口。模式是带引号的字符串，`*` 匹配任意字符，`?` 匹配一个字符。
- 列出的每个 channel 都会生效；`ipv4 { import none; };` 会关闭该地址族。
- 不支持否定模式（`-"eth1"`）和按前缀的模式。

## kernel {#kernel}

```bird
protocol kernel {
  ipv4 { export all; };
}

protocol kernel {
  ipv6 { export where source != RTS_DEVICE; };
}
```

kernel 协议把 BIRD 的最优路由复制到 Linux 路由表，也就是路由器转发所用的表。只有它的 `export` 过滤器接受的路由才会进去，在 `ip route` 中显示为 `proto bird metric 32`。没有 kernel 协议时，BIRD 仍然学习和宣告路由，但路由器不会沿这些路由转发。

- 每个 kernel 协议恰好有一个 channel：IPv4 和 IPv6 各写一个。
- `export` 默认为 `none`，可以使用任何过滤器。`import` 会被接受但忽略：游戏中的 BIRD 不学习内核自己的路由。
- 有 BGP 或 OSPF 却没有 kernel 协议的配置会记录一条警告，参见 [没有 kernel 协议](bird-overview.md#no-kernel-protocol)。
- `merge paths yes [limit N];`（写在协议或其 channel 中）把 BGP 最优路由连同与之相当的 BGP 路由（本地优先级、AS 路径长度、origin、MED 和会话类型都相同）的 next hop 一起送进内核：在 `ip route` 中是一条多路径路由。参见 [OSPF](ospf.md#equal-cost-paths)。
- 其他选项（`persist`、`scan time`、`learn`、`metric`）会被忽略。

## static {#static}

```bird
protocol static {
  ipv4;
  route 185.232.112.0/24 blackhole;
  route 212.103.174.0/24 via 212.103.28.48;
  route 198.18.99.0/24 unreachable;
}
```

|路由类型|含义|
|---|---|
|`route P via ADDRESS;`|转发到 next hop，该地址必须在直连网络上|
|`route P via A via B weight 2;`|等价多路径：流量按权重（默认 1）在各 next hop 之间分担。BIRD 1 的 `multipath via A via B` 也可用|
|`route P blackhole;`|静默丢弃流量|
|`route P unreachable;`|丢弃流量并发送 ICMP 不可达|
|`route P prohibit;`|按 `unreachable` 处理|

一个 static 协议只承载一个地址族。地址族由其 channel 决定，没有 channel 时由其路由决定。另一地址族的路由是错误，所以 IPv6 请使用第二个 static 协议。不支持：`via "eth1"`（接口路由）、`recursive`、`{ … }` 中的单条路由属性，以及 `igp table`。

## ospf {#ospf}

```bird
protocol ospf v2 core {
  ipv4 { import all; export none; };
  area 0 {
    interface "eth3" { cost 10; };
    interface "lo" { stub; };
  };
}

protocol ospf v3 core6 {
  ipv6;
  area 0 {
    interface "eth3";
    interface "lo";
  };
}
```

- `ospf v2`（默认）承载 IPv4，`ospf v3` 承载 IPv6。不支持另一地址族的 channel。
- `area` 接受数字（`0`）或点分形式的 id（`0.0.0.0`）。
- `interface` 接受一个或多个模式，可选地附带一个块：
  - `cost N;` 链路开销，默认 10。OSPF 优先选择总开销最低的路径。
  - `stub;` 或 `stub yes;` 宣告该接口的前缀，但不在其上建立邻居。除非写明 `stub no;`，`lo` 默认是 stub。
  - `priority N;` 路由器在交换机上 DR 选举中的优先级，默认 1；`priority 0` 永远不会成为 DR。参见 [OSPF](ospf.md#broadcast-segments)。
  - `type`、`hello`、`dead`、`retransmit`、`wait` 及其他计时器选项会被接受但忽略。
  - `ecmp weight N;` 此接口的 next hop 在等价路由中的权重，1 到 256，默认 1。
  - `authentication none|simple|cryptographic;` 与 `password "TEXT";` 对 OSPF 报文做认证。两端的类型和密码必须相同，否则邻居停在 `Init`。OSPFv3 没有 `simple`。参见 [OSPF](ospf.md#authentication)。
- 有多个 `area` 块且其中一个是 area 0 时，路由器成为区域边界路由器：它在各区域之间汇总路由。参见 [OSPF](ospf.md#areas)。
- 已被更早的模式或 area 匹配的接口保留其第一次匹配。
- `ecmp yes|no [limit N];` 等价多路径，默认开启，最多 16 个 next hop。参见 [OSPF](ospf.md#equal-cost-paths)。
- 区域选项：`stub;`、`nssa;`、`summary yes;`、`default cost N;`、`translator yes;`，以及在区域 0 之外的 `virtual link ROUTER-ID;`。参见 [OSPF](ospf.md#stub-and-nssa-areas)。
- import 过滤器只能是 `all`。export 过滤器把路由重分发进 OSPF：它接受的 static 路由和 `protocol direct` 的前缀成为外部路由（类型 2，度量 10000）。参见 [OSPF](ospf.md#external-routes)。

OSPF 路由位于 BIRD 的路由表中，所以 BGP export 过滤器可以用 `source = RTS_OSPF`（区域内）和 `source = RTS_OSPF_IA`（来自其他区域）选中它们。外部路由是 `source = RTS_OSPF_EXT2`。

不支持：BFD、`neighbors` 列表、`stubnet`、`networks` 和 `external` 块、`default nssa`、`default cost2`，以及在过滤器中设置 `ospf_metric1` 或 `ospf_metric2`。
