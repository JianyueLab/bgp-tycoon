---
title: BIRD 配置
section: BIRD reference
order: 1
topics: bird, bird.conf
---
`linux-bird` 路由器运行 BIRD 2，配置文件是 `/etc/bird/bird.conf`。游戏只理解 BIRD 2 的一个子集：这些页面上的所有内容都与真实的 BIRD 行为一致，而真实 BIRD 具备、游戏却没有建模的功能会被拒绝，错误信息以 `not supported by the game` 结尾。参见[不支持的 BIRD 功能](bird-unsupported.md)。

## 应用配置 {#applying-a-configuration}

编辑文件，然后运行 `birdc configure`。BIRD 会读取整个文件。如果有错误，它会输出一条带行号和列号的信息，写入 `/var/log/bird.log`，并继续运行之前的配置：

```text
root@r1:~# birdc configure
BIRD 2.15 ready.
Reading configuration from /etc/bird/bird.conf
/etc/bird/bird.conf:12:3 syntax error, unexpected '}'
```

`birdc configure check` 只检查文件。`systemctl reload bird` 与 `birdc configure` 效果相同。参见 [birdc](cmd-birdc.md)。

## 结构 {#structure}

配置由一系列语句组成，每条语句以 `;` 或一个 `{ … }` 块结束：

|语句|用途|页面|
|---|---|---|
|`router id A.B.C.D;`|路由器在 OSPF 和 BGP 中的身份|下文|
|`define NAME = value;`|具名常量|[过滤器](bird-filters.md#constants)|
|`filter NAME { … }`|import 或 export 过滤器|[过滤器](bird-filters.md)|
|`function NAME() { … }`|可复用的过滤器片段|[过滤器](bird-filters.md#functions)|
|`protocol TYPE [NAME] { … }`|一个路由协议实例|[协议](bird-protocols.md)、[BGP](bird-bgp.md)|
|`template TYPE NAME { … }`|共用的协议设置|[BGP](bird-bgp.md#templates)|

符号（常量、过滤器、函数、模板、协议）共用一个命名空间，必须先定义后使用。`log`、`debug`、`timeformat` 和 `watchdog` 语句会被接受但忽略。

注释以 `#` 开头直到行尾，或用 `/* … */` 括起来。

## Router id {#router-id}

```bird
router id 10.255.0.1;
```

router id 是一个用来命名路由器的 IPv4 地址。没有 `router id` 时，BIRD 使用所有接口上最小的 IPv4 地址（忽略 `127.0.0.0/8`）。如果一个都没有，配置会以 `Cannot determine router ID, please configure it manually` 失败。请显式设为 loopback 地址，这样接口变化时它也不会变。

## 本手册中的示例地址 {#example-addresses-in-this-manual}

本手册的配置示例假定路由器具有以下地址，每个示例都针对这些地址做过检查：

|接口|地址|
|---|---|
|`lo`|`10.255.0.1/32`、`2001:db8:100::1/128`|
|`eth1`|`198.51.100.1/31`、`2001:db8:ffff::1/127`（upstream A）|
|`eth2`|`198.51.100.3/31`、`2001:db8:ffff::3/127`（upstream B）|
|`eth3`|`10.0.12.0/31`、`fd00:12::/127`（到 r2 的链路）|

## 完整示例 {#a-complete-example}

```bird
router id 10.255.0.1;

define OWN4 = [ 203.0.113.0/24 ];

protocol device {}
protocol direct { ipv4; ipv6; interface "lo"; }
protocol kernel { ipv4 { export all; }; }

protocol static {
  ipv4;
  route 203.0.113.0/24 blackhole;
}

filter to_upstream {
  if net ~ OWN4 then accept;
  reject;
}

protocol bgp upstream_a {
  local as 64512;
  neighbor 198.51.100.0 as 64600;
  ipv4 { import all; export filter to_upstream; };
}
```
