---
title: vendor-x 路由验证（RPKI）
section: vendor-x reference
order: 6
topics: vx-rpki, route-validation
---
vendor-x 会把 BGP 路由与它从 RPKI 缓存服务器收到的 ROA（路由来源授权，参见 [RPKI](rpki.md)）比对。缓存服务器在哪里、新的 ROA 何时到达它们，见 [BIRD 中的 RPKI](bird-rpki.md#where-the-roas-come-from)：每个上游都在端口 3323 上运行一台，你今天创建的 ROA 明天才会到达。

## 配置 {#configuration}

```vendorx
set routing-options autonomous-system 207257
set routing-options validation group rpki session 212.103.174.10 port 3323
set policy-options policy-statement rov term invalid from validation-state invalid
set policy-options policy-statement rov term invalid then reject
set policy-options policy-statement from-upstream then accept
set protocols bgp group bit type external
set protocols bgp group bit peer-as 25834
set protocols bgp group bit import [ rov from-upstream ]
set protocols bgp group bit neighbor 212.103.28.48
```

`routing-options validation group NAME session ADDRESS` 向一台缓存服务器建立会话。所有 group 中的会话都填充同一个验证数据库，所以第二台缓存服务器只是再加一个 `session`。session 下可以写：

|语句|含义|
|---|---|
|`port N`|TCP 端口；默认的 2222 不是上游缓存服务器使用的端口，所以请设置 `port 3323`。|
|`refresh-time N`|两次序列号查询之间的秒数，1–1800（默认 300）。|
|`hold-time N`|没有数据时会话保持 up 的秒数，10–3600（默认 600）。|
|`record-lifetime N`|会话断开后记录保留的秒数，60–604800（默认 3600）。|

`refresh-time` 和 `hold-time` 会被接受，但没有效果：能应答的缓存服务器总是同步的。`record-lifetime` 是生效的：会话断开时，它的记录会留在数据库中，直到距上次更新过去这么多秒。游戏中的一天按 24 小时计，所以使用默认值时，这些记录到第二天早上就没了。不支持 `local-address`、`preference`、`max-sessions`、静态记录和命名数据库。

## validation-state {#validation-state}

配置了 `routing-options validation` 之后，通过 BGP 收到的每条路由在导入时都会被验证：`valid`、`invalid` 或 `unknown`（没有 ROA 覆盖它）。导入策略中一个 `from validation-state invalid` 加 `then reject` 的 term 会丢弃无效路由；把它放在链的最前面，放在接受一切的策略之前。`valid` 和 `unknown` 用法相同，例如用来降低 unknown 路由的 local-pref。

`from validation-state` 只匹配 BGP 路由。没有 `routing-options validation` 时，每条路由都是 `unverified`，`from validation-state` 什么也匹配不到。AS path 为空的路由（通过 iBGP 学到的自己的路由）按 RFC 6811，以自己的 AS 作为起源 AS 来验证。

## show 命令 {#show-commands}

```text
noc@cr1> show validation session
Session                                  State   Flaps     Uptime #IPv4/IPv6 records
212.103.174.10                           Up          0   00:00:00 24/18
```

`Up` 表示数据库由这台缓存服务器填充；`Connect` 表示它无应答、拒绝连接或无法到达，路由器会继续尝试。记录数也包括断开的会话在 `record-lifetime` 内保留的记录。`show validation database` 列出记录：前缀和最大长度、起源 AS，以及记录来自哪个会话；每个提供该记录的会话各占一行，断开会话保留的记录也会列出。

`show route` 在每条 BGP 路由的 AS path 行末尾写出它的状态，并把导入策略拒绝的路由计为 hidden（隐藏）；`show route hidden` 列出它们：

```text
noc@cr1> show route hidden

inet.0: 9 destinations, 10 routes (8 active, 0 holddown, 1 hidden)
+ = Active Route, - = Last Active, * = Both

212.103.174.0/25    [BGP ] 00:00:00, localpref 100
                      AS path: 25834 64666 I, validation-state: invalid
                      to 212.103.28.48 via xe-0/0/0.0
```

## 与 Junos 的区别 {#differences-from-junos}

在 Junos 上，由导入策略自己设置状态（`from validation-database invalid` 加 `then validation-state invalid`），其他路由保持 `unverified`。vendor-x 只要存在 `routing-options validation` 就验证每条 BGP 路由，所以策略只需要 `from validation-state`；不支持 `from validation-database` 和 `then validation-state`。
