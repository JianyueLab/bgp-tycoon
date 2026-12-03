---
title: vendor-x show 命令
section: vendor-x reference
order: 4
topics: show, show-route, show-bgp
---
操作模式下的 `show` 命令读取实时网络状态。在配置模式下用 `run` 执行，例如 `run show bgp summary`。每条 `show` 后面都可以接管道。

## show bgp summary {#show-bgp-summary}

```text
noc@cr1> show bgp summary
Groups: 2 Peers: 3 Down peers: 1
Table          Tot Paths  Act Paths Suppressed    History Damp State    Pending
inet.0
                       4          4          0          0          0          0
Peer                     AS      InPkt     OutPkt    OutQ   Flaps Last Up/Dwn State|#Active/Received/Accepted/Damped...
212.103.28.48         25834          7          4       0       0        0:00 Establ
  inet.0: 4/4/4/0
213.187.63.48         44527          0          0       0       0        0:00 Active
```

`Establ` 表示会话已建立；其下按路由表依次列出：正在使用的路由（active）、收到的、被导入策略接受的，以及被抑制的（damped，总为 0）。`Active`、`Connect` 和 `Idle` 表示会话 down：检查地址、`peer-as` 和链路。导入策略什么都不接受的会话，accepted 显示为 `0`。

## show route {#show-route}

```text
noc@cr1> show route 212.103.174.77

inet.0: 1 destinations, 1 routes (1 active, 0 holddown, 0 hidden)
+ = Active Route, - = Last Active, * = Both

212.103.174.0/24   *[BGP/170] 00:00:00, localpref 100
                      AS path: 25834 ?, validation-state: unverified
                    > to 212.103.28.48 via xe-0/0/0.0
```

`*` 标记正在使用的路由。括号中是协议及其优先级（越低越优先）：Direct 0、Static 5、OSPF 10、BGP 170。BGP 路由会显示 local-pref、设置了的 MED、iBGP 的邻居（`from`），以及以起源结尾的 AS path（`I` 为 IGP，`E` 为 EGP，`?` 为 incomplete）。

|形式|显示|
|---|---|
|`show route`|所有路由，先 IPv4（`inet.0`）后 IPv6（`inet6.0`）|
|`show route 212.103.174.77`|包含该地址的最长前缀|
|`show route 212.103.174.0/24`|该前缀及所有更具体的前缀|
|`show route 212.103.174.0/24 exact`|仅该前缀|
|`show route protocol bgp`|仅 BGP 路由（`static`、`direct`、`ospf` 同理）|
|`show route table inet6.0`|某一张路由表|

## show ospf neighbor {#show-ospf-neighbor}

```text
noc@cr1> show ospf neighbor
Address          Interface              State           ID               Pri  Dead
10.0.0.1         xe-0/0/1.0             Full            185.232.112.2    128    35
```

`Full` 表示邻接正常。一直停在 `ExStart` 说明两端 MTU 不一致。`show ospf3 neighbor` 显示 OSPFv3 邻居及其链路本地地址。

## show interfaces terse {#show-interfaces-terse}

```text
noc@cr1> show interfaces terse xe-0/0/0
Interface               Admin Link Proto    Local                 Remote
xe-0/0/0                up    up
xe-0/0/0.0              up    up   inet     212.103.28.49/31
                                   inet6    2a00:9e8:11c::31/127
```

Admin 是配置中的状态（`disable` 会让它变为 `down`）；Link 表示该端口与远端一个 up 的接口之间是否有正常的链路。一直 `down` 的链路属于 DCIM 的问题：光模块（optic）、布线、电源。参见[布线](dc-cabling.md)。

## show configuration 与 show system commit {#show-configuration-and-show-system-commit}

`show configuration` 输出已提交的配置，也可以只输出其中一部分（`show configuration protocols bgp`）；加上 `| display set` 可显示为 set 命令。`show system commit` 列出提交历史，以及待确认的 `commit confirmed` 及其截止时间。

## ping 与 traceroute {#ping-and-traceroute}

`ping 212.103.174.1` 发送五次 ping；`count N` 可以修改次数。`traceroute 212.103.174.1` 列出沿途的路由器。两者都从出接口的地址发出，除非你指定 `source`，例如用 `source 185.232.112.3` 指定 loopback：发往一个没人路由回来的链路地址的回复永远不会到达，trace 会以 `* * *` 结束。

## 管道 {#pipes}

在命令后加上管道符号和以下之一：

- `match TEXT`：只显示匹配 TEXT 的行（正则表达式，不区分大小写），例如 `show route | match BGP`。
- `except TEXT`：显示不匹配的行。
- `count`：行数。
- `last N`：最后 N 行。
- `display set`：以 set 命令形式显示配置。
- `compare`：在配置模式下用于 `show` 之后，比较候选配置与已提交配置。
- `no-more`：接受但忽略（没有分页）。
