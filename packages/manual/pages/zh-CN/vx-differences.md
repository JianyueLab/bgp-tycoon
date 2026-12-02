---
title: vendor-x 与 linux-bird 对比
section: vendor-x reference
order: 5
topics: vx-differences
---
两种系统都会编译成同一个网络模型，因此 vx-edge 和 linux-bird 路由器能像真实路由器一样在 OSPF 和 BGP 上互通。不同之处在于配置方式和一些默认值。

## 并排对比 {#side-by-side}

| |linux-bird|vendor-x|
|---|---|---|
|登录|类似 bash 的 shell，`root@r1:~#`|CLI，`noc@r3>`|
|地址|`/etc/systemd/network/*.network`，`networkctl reload`|`set interfaces … family inet address`|
|路由|`/etc/bird/bird.conf`，`birdc configure`|`set routing-options …`、`set protocols …`、`commit`|
|应用|每个文件单独应用；有问题的文件会被拒绝|一次 `commit` 应用全部；有问题的候选配置会被拒绝|
|撤销|把文件改回去|`rollback N`、`commit confirmed`|
|Loopback|`lo`|`lo0`（OSPF 中为 `lo0.0`）|
|端口|`eth1` …|`xe-0/0/0` …、`et-0/0/48` …|
|没有策略的 eBGP|不收不发（RFC 8212）|不收不发|
|没有策略的 iBGP|BIRD 要求每个 channel 写明 `import`/`export`|全部接收，发送 BGP 路由|
|Next hop self|channel 中的 `next hop self`|导出策略中的 `then next-hop self`|
|OSPF 默认开销|10|1|
|查看|`birdc show protocols`、`birdc show route`|`show bgp summary`、`show route`|

## 对照转换 {#translating}

一个 BIRD 会话及其 vendor-x 等价写法：

```text
protocol bgp upstream_a {
  local as 64512;
  neighbor 198.51.100.0 as 64600;
  ipv4 { import all; export filter announce; };
}
```

```vendorx
set routing-options autonomous-system 64512
set routing-options static route 203.0.113.0/24 discard
set policy-options policy-statement accept-all then accept
set policy-options policy-statement announce term own from protocol static
set policy-options policy-statement announce term own then accept
set policy-options policy-statement announce then reject
set protocols bgp group upstream-a type external
set protocols bgp group upstream-a peer-as 64600
set protocols bgp group upstream-a import accept-all
set protocols bgp group upstream-a export announce
set protocols bgp group upstream-a neighbor 198.51.100.0
```

## 游戏与真实 vendor-x 的不同之处 {#where-the-game-differs-from-real-vendor-x}

- `commit confirmed N` 按游戏时间的工作日计算，而不是分钟。请在最后一天结束前用 `commit` 确认；否则第二天早上会被回滚。
- 在第一次 `commit confirmed` 被确认之前再执行一次 `commit confirmed`，会设置新的截止时间，而届时的回滚只会退回一次提交：退回到第一次（仍未确认的）`commit confirmed` 的配置，而不是它之前的配置。开始另一项需确认的改动之前，先运行 `commit` 确认。
- 没有任何 `interfaces` 语句的端口是 down。在真实硬件上，未配置的端口管理状态是 up。
- 只存在逻辑单元 0；不支持 VLAN、聚合接口和其他单元。
- 每个 neighbor 只承载其自身地址所属的地址族：IPv4 neighbor 承载 IPv4 路由，IPv6 neighbor 承载 IPv6 路由。如果组的 `family` 语句漏掉了某个 neighbor 的地址族，该 neighbor 就得不到任何路由。
- 内部组导出链中任意 term 里的 `then next-hop self`，都会作用于该组导出的每条路由。
- 不支持 `next policy`、`community set`、route-filter 列表、聚合路由和生成路由、OSPF 导出以及 IS-IS、MPLS、防火墙过滤器和其余系统配置。尝试使用时 CLI 会给出提示。
- AS path 正则表达式只认识 AS 号、`.` 和 `.*`，并与整条路径进行匹配。
- 没有 `start shell`：改用 `file edit` 在游戏的编辑器中打开文件。`save` 写出的是 `set` 命令而非花括号格式，`load` 只读取 set 格式的文件（`load set FILE`）；不支持 `load merge`、`load override` 和 `load set terminal`。
- 没有 `insert`、`rename`、`annotate`、`deactivate`，也没有共享/私有配置数据库：所有人编辑同一份候选配置。
- 不模拟报文计数器、计时器和 `Last Up/Dwn`。
