---
title: vendor-x 配置层级
section: vendor-x reference
order: 2
topics: vx-config, set, interfaces, routing-options, protocols
---
vendor-x 配置是一棵语句树。`show` 用花括号输出它；`show | display set` 把同一棵树输出为每个叶子一条 `set` 命令。这些页面上的每个示例都是一组 `set` 命令，你可以在配置模式下逐条输入，然后 `commit`。

## 顶层 {#the-top-level}

|语句|用途|
|---|---|
|`system host-name NAME`|提示符以及 `show version` 中的主机名|
|`interfaces`|端口、单元和地址|
|`routing-options`|router id、AS 号、静态路由|
|`protocols`|`ospf`、`ospf3` 和 `bgp`|
|`policy-options`|前缀列表、community、AS path 和路由策略：参见 [vendor-x 路由策略](vx-policy.md)|

## 接口 {#interfaces}

物理端口按类型和位置命名：`xe-0/0/0` 到 `xe-0/0/47` 是 [vx-edge](ds-vx-edge.md) 的 SFP+ 端口，`et-0/0/48` 到 `et-0/0/53` 是其 QSFP28 端口。`lo0` 是 loopback。地址按地址族配置在逻辑单元 0 上：

```vendorx
set interfaces xe-0/0/0 description "Bastion IP Transit"
set interfaces xe-0/0/0 unit 0 family inet address 212.103.28.49/31
set interfaces xe-0/0/0 unit 0 family inet6 address 2a00:9e8:11c::31/127
set interfaces lo0 unit 0 family inet address 185.232.112.3/32
set interfaces lo0 unit 0 family inet6 address 2a0e:b7c0:100::3/128
```

|语句|含义|
|---|---|
|`interfaces IF unit 0 family inet address A/LEN`|IPv4 地址及其子网长度（主机位不为零）|
|`interfaces IF unit 0 family inet6 address A/LEN`|IPv6 地址|
|`interfaces IF mtu N`|介质 MTU，包含 14 字节以太网头：`mtu 9014` 得到 9000 的 IP MTU。不设置时 IP MTU 为 1500|
|`interfaces IF disable`|管理性关闭|
|`interfaces IF description TEXT`|备注；含空格时加引号|

游戏中只有单元 0。完全没有 `interfaces` 语句的端口是 down（参见[区别](vx-differences.md)）。

## 路由选项 {#routing-options}

```vendorx
set routing-options router-id 185.232.112.3
set routing-options autonomous-system 207257
set routing-options static route 185.232.112.0/24 discard
set routing-options static route 212.103.174.128/25 next-hop 212.103.28.48
set routing-options rib inet6.0 static route 2a0e:b7c0:100::/48 discard
```

|语句|含义|
|---|---|
|`router-id A.B.C.D`|在 OSPF 和 BGP 中的身份。不设置时取 `lo0` 的第一个 IPv4 地址，否则取已配置的最小 IPv4 地址|
|`autonomous-system N`|你的 AS 号；只要某个 BGP 组有 neighbor 就必须设置|
|`static route P next-hop A`|经直连子网上网关的 IPv4 静态路由|
|`static route P discard`|静默丢弃：起源聚合前缀的常用方式|
|`static route P reject`|丢弃并回复「不可达」|
|`rib inet6.0 static route P …`|IPv6 静态路由，选项相同|

`next-hop`、`discard` 和 `reject` 互相替换：设置其中一个会移除另一个。

## OSPF {#ospf}

`protocols ospf` 承载 IPv4，`protocols ospf3` 承载 IPv6。区域可以写成数字或点分形式（`0` 即 `0.0.0.0`）。接口名带单元号；`xe-0/0/2` 即 `xe-0/0/2.0`。

```vendorx
set interfaces xe-0/0/2 unit 0 family inet address 10.0.13.1/31
set interfaces xe-0/0/2 unit 0 family inet6 address fd00:13::1/127
set interfaces lo0 unit 0 family inet address 185.232.112.3/32
set protocols ospf area 0 interface xe-0/0/2
set protocols ospf area 0 interface lo0 passive
set protocols ospf3 area 0 interface xe-0/0/2 metric 10
```

|语句|含义|
|---|---|
|`area ID interface IF`|在该区域的此接口上运行 OSPF|
|`… metric N`|接口开销。默认 1（`lo0` 上为 0）|
|`… passive`|宣告接口子网但不建立邻接|

BIRD 的默认开销是 10。vx-edge 与 linux-bird 路由器共处一个网络时，在 vx-edge 上设置 `metric 10`（或在 BIRD 中设置 `cost`），让两边对路径的判断一致。参见 [OSPF](ospf.md)。

## BGP {#bgp}

会话按组划分。组有一个类型，其设置适用于组内每个 neighbor；neighbor 可以覆盖 `peer-as`、`local-address`、`import` 和 `export`。

```vendorx
set interfaces xe-0/0/0 unit 0 family inet address 212.103.28.49/31
set interfaces lo0 unit 0 family inet address 185.232.112.3/32
set routing-options autonomous-system 207257
set routing-options static route 185.232.112.0/24 discard
set policy-options policy-statement from-upstream then accept
set policy-options policy-statement to-upstream term own from protocol static
set policy-options policy-statement to-upstream term own then accept
set policy-options policy-statement to-upstream then reject
set policy-options policy-statement next-hop-self then next-hop self
set protocols bgp group bit type external
set protocols bgp group bit peer-as 25834
set protocols bgp group bit import from-upstream
set protocols bgp group bit export to-upstream
set protocols bgp group bit neighbor 212.103.28.48
set protocols bgp group core type internal
set protocols bgp group core local-address 185.232.112.3
set protocols bgp group core export next-hop-self
set protocols bgp group core neighbor 185.232.112.1
set protocols bgp group core neighbor 185.232.112.2
```

|语句|含义|
|---|---|
|`group G type T`|`external`（eBGP）或 `internal`（iBGP）；必填|
|`peer-as N`|neighbor 的 AS；外部组必填。内部组使用你自己的 AS|
|`neighbor A`|每个 neighbor 地址一个会话；承载其地址所属的地址族（IPv4 或 IPv6）|
|`local-address A`|会话源地址：loopback 之间的 iBGP 用你的 loopback|
|`import P` / `import [ P1 P2 ]`|导入策略链|
|`export P` / `export [ P1 P2 ]`|导出策略链|
|`multihop`|eBGP neighbor 不是直连的|
|`cluster A.B.C.D`|仅限内部组：本路由器向组内 neighbor 反射路由（路由反射器）|
|`family inet unicast`、`family inet6 unicast`|把组限制在这些地址族|
|`family inet unicast prefix-limit maximum N`|统计每个邻居在该地址族中发来的前缀数，隐藏路由也计入。超过 N 本身不会改变什么|
|`family inet unicast prefix-limit teardown`|超过 N 时关闭该会话：`show bgp summary` 中显示 `Idle`，并计一次 flap（振荡）。不久后会话会重新建立；在游戏中就是第二天早上，如果邻居发来的前缀仍然过多，它会再次关闭并多计一次 flap。改动了该会话配置的提交会让它立即恢复|
|`family inet unicast prefix-limit teardown idle-timeout M`|同上，但会话在 M 分钟后（1–2400）恢复。游戏中的一天按 1440 分钟计|
|`family inet unicast prefix-limit teardown idle-timeout forever`|会话保持关闭，提交也不会让它恢复，直到执行 `clear bgp neighbor ADDRESS`|
|`family inet unicast prefix-limit teardown P`|P（1–100）是 Junos 开始记录警告时相对 N 的百分比；与其余部分显示在同一行，例如 `teardown 80 idle-timeout 30;`。它不改变其他任何东西|
|`description TEXT`|备注|

`set … import P` 把 P 追加到链的末尾，而不是替换已有的内容。用 `delete … import OLD` 从链中移除某个策略，并用 `show` 检查。

没有任何策略时，**external** 组什么都不接受、什么都不宣告；**internal** 组接受一切，并宣告它所使用的 BGP 路由。策略链如何求值，见[路由策略](vx-policy.md)页面。
