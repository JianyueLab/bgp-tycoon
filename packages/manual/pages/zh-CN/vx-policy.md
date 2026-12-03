---
title: vendor-x 路由策略
section: vendor-x reference
order: 3
topics: policy-statement, prefix-list, route-filter, vx-policy
---
路由策略决定 BGP 会话接收（`import`）和发送（`export`）哪些路由，并在途中修改其属性。它由 `policy-options` 下的具名列表，以及由 term 组成的策略语句构成。

## 列表 {#lists}

```vendorx
set policy-options prefix-list ours 185.232.112.0/24
set policy-options prefix-list ours 2a0e:b7c0:100::/48
set policy-options community from-customers members large:207257:0:100
set policy-options community no-export-a members [ large:207257:0:666 25834:0 ]
set policy-options as-path via-a "25834 .*"
```

|语句|含义|
|---|---|
|`prefix-list NAME PREFIX`|每条 `set` 添加一个前缀|
|`community NAME members C`|一个 `ASN:value` 形式的 community，或 `large:ASN:data1:data2` 形式的 large community（RFC 8092，用于 32 位 ASN；`*` 匹配任意数字，仅限 `from`）；有多个成员时，路由必须**全部**带有|
|`as-path NAME "REGEX"`|针对整条路径的 AS path 模式：AS 号、表示任意一个 AS 的 `.`、表示任意多个 AS（可以为零个）的 `.*`。`"25834 .*"` 表示「从 AS25834 学到」|

## 策略语句 {#policy-statements}

一个策略是按顺序尝试的一组 term。当某个 term 的所有 `from` 条件都成立时它就匹配（没有 `from` 的 term 匹配所有路由）。其 `then` 动作修改路由，`accept` 或 `reject` 结束求值。匹配了但没有 `accept` 或 `reject`（或带有 `next term`）的 term 会继续进入下一个 term。

```vendorx
set routing-options autonomous-system 207257
set interfaces xe-0/0/0 unit 0 family inet address 212.103.28.49/31
set policy-options prefix-list bogons 10.0.0.0/8
set policy-options prefix-list bogons 192.168.0.0/16
set policy-options as-path via-a "25834 .*"
set policy-options policy-statement from-a term bogons from prefix-list-filter bogons orlonger
set policy-options policy-statement from-a term bogons then reject
set policy-options policy-statement from-a term too-specific from route-filter 0.0.0.0/0 prefix-length-range /25-/32
set policy-options policy-statement from-a term too-specific then reject
set policy-options policy-statement from-a term prefer from as-path via-a
set policy-options policy-statement from-a term prefer then local-preference 150
set policy-options policy-statement from-a term prefer then accept
set policy-options policy-statement from-a then reject
set protocols bgp group a type external
set protocols bgp group a peer-as 25834
set protocols bgp group a import from-a
set protocols bgp group a neighbor 212.103.28.48
```

直接写在策略下的 `from` 和 `then`（如上面的 `policy-statement from-a then reject`）构成最后一个未命名的 term。

## 条件 {#conditions}

|`from …`|匹配|
|---|---|
|`protocol P`|路由的来源：`bgp`、`static`、`direct`、`ospf` 或 `ospf3`；多个协议之间为「或」|
|`prefix-list NAME`|恰好是列表中的前缀|
|`prefix-list-filter NAME TYPE`|列表中的前缀，匹配类型为 `exact`、`orlonger` 或 `longer`|
|`route-filter PREFIX exact`|恰好是该前缀|
|`route-filter PREFIX orlonger`|该前缀或任何更具体的前缀|
|`route-filter PREFIX longer`|仅更具体的前缀|
|`route-filter PREFIX upto /N`|该前缀及长度不超过 N 的更具体前缀|
|`route-filter PREFIX prefix-length-range /A-/B`|长度为 A 到 B 的更具体前缀|
|`community NAME`|带有该 community（多个名称之间为「或」）|
|`as-path NAME`|AS path 匹配该模式（多个名称之间为「或」）|

同一 term 中的前缀列表和 route filter 共同构成一个前缀集合：路由在其中任意一个里即匹配。

## 动作 {#actions}

|`then …`|效果|
|---|---|
|`accept`、`reject`|结束求值（两者互相替换）|
|`next term`|继续下一个 term|
|`local-preference N`|设置 LOCAL_PREF（越高越优先）|
|`metric N`|设置 MED|
|`community add NAME`、`community delete NAME`|添加或删除该 community 的每个成员|
|`as-path-prepend "N N"`|前置 AS 号，最左边的在最前|
|`next-hop self`|用于内部组的导出：把 next hop 改写为本路由器|

## 策略链与默认策略 {#chains-and-defaults}

会话的 `import`（或 `export`）可以列出多个策略：`import [ mark take ]`。它们会被当作一个按顺序排列的长 term 列表来尝试。如果没有任何 term 接受或拒绝某条路由，就由**默认策略**决定：导入时接受所有路由；导出时只宣告 BGP 路由。

这个默认策略在向上游导出时非常关键。下面的策略宣告你的静态路由，但由于它从不拒绝其他任何路由，你学到的每条 BGP 路由都会落到默认策略并同样被宣告出去，形成路由泄露：

```vendorx
set routing-options autonomous-system 207257
set routing-options static route 185.232.112.0/24 discard
set policy-options policy-statement leaky term own from protocol static
set policy-options policy-statement leaky term own then accept
set protocols bgp group upstream type external
set protocols bgp group upstream peer-as 25834
set protocols bgp group upstream export leaky
set protocols bgp group upstream neighbor 212.103.28.48
```

每个面向上游和 peer 的导出策略都要以 `then reject` 结尾，如 [BGP 示例](vx-hierarchy.md#bgp)所示。另见[路由泄露](leaks.md)。
