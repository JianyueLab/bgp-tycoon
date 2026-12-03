---
title: vendor-x local-as
section: vendor-x reference
order: 7
topics: local-as, vx-local-as
---
`local-as` 让一个 BGP group 或 neighbor 以不同于 `routing-options autonomous-system` 的 AS 运行。收购另一家网络之后，它的客户仍然与原来的 AS 建立会话。有了 `local-as`，你的路由器在这些会话上继续以旧 AS 应答，而在其他地方已经运行你自己的 AS：对端谁都不用改配置。示例中你的 AS 是 AS207257，被收购网络原来的 AS 是 AS15623，客户在 AS198765，上游在 AS25834。

## 语法 {#syntax}

```vendorx
set routing-options autonomous-system 207257
set interfaces xe-0/0/3 unit 0 family inet address 185.112.151.6/31
set policy-options prefix-list ashby 176.124.201.0/24
set policy-options policy-statement from-ashby term own from prefix-list ashby
set policy-options policy-statement from-ashby term own then accept
set policy-options policy-statement from-ashby then reject
set policy-options policy-statement to-customers term bgp from protocol bgp
set policy-options policy-statement to-customers term bgp then accept
set policy-options policy-statement to-customers then reject
set protocols bgp group customers type external
set protocols bgp group customers local-as 15623 private no-prepend-global-as
set protocols bgp group customers export to-customers
set protocols bgp group customers neighbor 185.112.151.7 peer-as 198765
set protocols bgp group customers neighbor 185.112.151.7 import from-ashby
```

`local-as` 写在 group 上或单个 neighbor 上；neighbor 上的会取代所在 group 的。它显示为一行：

```text
local-as 15623 private no-prepend-global-as;
```

|选项|作用|
|---|---|
|`local-as N`|会话以 AS N 运行：路由器在 OPEN 消息里发送 N，所以对端保留它的 `peer-as N` 即可。使用下面任何一个选项都必须先写它|
|`private`|从这个会话学到的路由不加上 N：其他对等方看不到旧 AS|
|`no-prepend-global-as`|发给这个 neighbor 的更新只带 N，不再加上你自己的 AS|
|`alias`|N 与你的 AS 可以互换：对端期望哪个，会话就用哪个建立，并且只附加那一个。它取代 `private`（两者互斥）|

## 对端看到什么 {#what-the-neighbor-sees}

一条来自上游的路由（发给客户）和客户自己的路由（发给上游）的 AS path：

|配置|客户看到|上游看到|
|---|---|---|
|`local-as 15623`|`15623 207257 25834`|`207257 15623 198765`|
|`local-as 15623 private`|`15623 207257 25834`|`207257 198765`|
|`local-as 15623 no-prepend-global-as`|`15623 25834`|`207257 15623 198765`|
|`local-as 15623 private no-prepend-global-as`|`15623 25834`|`207257 198765`|
|`local-as 15623 alias`（以 15623 建立）|`15623 25834`|`207257 198765`|

迁移时通常用 `private no-prepend-global-as`：客户看到的路径与收购前完全一样，互联网的其他部分也永远看不到旧 AS。路由器自己起源的路由（static 和直连）发出时只带 local AS。

环路检测会检查你的 AS 以及路由器上配置的每一个 `local-as`：路径中含有其中任何一个的路由都会被丢弃。

## 检查 {#checking-it}

`show bgp neighbor` 在 `Local:` 一行显示会话所用的 AS，在 `Local AS:` 一行同时显示两个号码：

```text
noc@br1> show bgp neighbor 185.112.151.7
Peer: 185.112.151.7+179 AS 198765 Local: 185.112.151.6+62343 AS 15623
  Group: customers             Routing-Instance: master
  Forwarding routing-instance: master
  Type: External    State: Established    Flags: <Sync>
  Last State: OpenConfirm   Last Event: RecvKeepAlive
  Last Error: None
  Export: [ to-customers ] Import: [ from-ashby ]
  Options: <Preference PeerAS LocalAS Refresh>
  Holdtime: 90 Preference: 170 Local AS: 15623 Local System AS: 207257
  Number of flaps: 0
```

`show bgp summary` 仍然列出对端的 AS。如果没有 `local-as`，期望旧 AS 的客户会拒绝你的 AS：会话停在 `Active`，`show bgp neighbor` 显示 `Last Error: Open Message Error`。

## 在 BIRD 中 {#the-same-in-bird}

BIRD 没有全局的 AS：每个 protocol 都有自己的 `local as`。如果某个 protocol 的 `local as` 与其他 protocol 用的不同，它就只以那个 AS 发言，相当于 `local-as … private no-prepend-global-as`：

```bird
protocol bgp ashby {
  local as 15623;
  neighbor 212.103.28.48 as 198765;
  ipv4 {
    import where net ~ [ 176.124.201.0/24 ];
    export where source = RTS_BGP;
  };
}

protocol bgp bit {
  local as 207257;
  neighbor 213.187.63.48 as 25834;
  ipv4 {
    import all;
    export where source = RTS_STATIC;
  };
}
```

`birdc show protocols all ashby` 显示 `Local AS: 15623`。BIRD 只用每个 protocol 自己的 AS 做环路检测。

## 与 Junos 的区别 {#differences-from-junos}

- 不支持 `local-as loops N`：路径中出现一次该 AS 的路由就会被丢弃。
- 使用 `alias` 时，游戏直接用对端期望的 AS 建立会话；Junos 会先尝试 local AS，再交替尝试。
- 不支持直接写在 `protocols bgp` 下（对所有 group 生效）的 `local-as`；请写在各个 group 上。
