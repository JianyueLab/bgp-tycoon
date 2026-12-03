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

只有 BGP channel 接受过滤器。在 `direct`、`static` 和 `ospf` channel 上只允许 `all` 和 `none`。`table master4;` 和 `table master6;` 会被接受；不支持其他路由表。

## device {#device}

```bird
protocol device {}
```

从内核读取接口列表。真实的 BIRD 需要它；游戏接受它及其任何选项（`scan time`、`interface`），但会忽略这些选项。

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
```

在真实的 BIRD 中，kernel 协议把路由复制到 Linux 路由表。在游戏中，路由器总是沿 BIRD 的最优路由转发，所以 `protocol kernel` 会被接受但没有效果。它的选项（`persist`、`scan time`、`learn`、`merge paths`、`metric`）会被忽略。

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
|`route P blackhole;`|静默丢弃流量|
|`route P unreachable;`|丢弃流量并发送 ICMP 不可达|
|`route P prohibit;`|按 `unreachable` 处理|

一个 static 协议只承载一个地址族。地址族由其 channel 决定，没有 channel 时由其路由决定。另一地址族的路由是错误，所以 IPv6 请使用第二个 static 协议。不支持：`via "eth1"`（接口路由）、多个 `via`（多路径）、`recursive`、`{ … }` 中的单条路由属性，以及 `igp table`。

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
  - `type`、`hello`、`dead`、`retransmit`、`wait`、`priority` 及其他计时器选项会被接受但忽略。
- 已被更早的模式或 area 匹配的接口保留其第一次匹配。
- import 过滤器只能是 `all`，export 过滤器只能是 `none`：不支持把其他路由重分发进 OSPF。用 OSPF 承载 loopback 和链路前缀，其余一切用 BGP。

OSPF 路由位于 BIRD 的路由表中，所以 BGP export 过滤器可以用 `source = RTS_OSPF` 选中它们。

不支持：认证、BFD、`neighbors` 列表、虚链路、stub 和 NSSA 区域、`stubnet`、`networks` 和 `external` 块。
