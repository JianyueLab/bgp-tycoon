---
title: BIRD 中的 BGP
section: BIRD reference
order: 3
topics: bird-bgp
---
每个 BGP 邻居对应一个 protocol 块。BGP 的作用参见 [BGP](bgp.md)。

```bird
protocol bgp bit {
  local as 207257;
  neighbor 212.103.28.48 as 25834;
  ipv4 {
    import all;
    export where source = RTS_STATIC;
  };
}
```

## 选项 {#options}

|选项|含义|
|---|---|
|`local [ADDRESS] as N;`|你的 AS 号，以及可选的会话源地址。必填。|
|`neighbor ADDRESS as N;`|邻居的地址和 AS。必填。|
|`neighbor ADDRESS internal;`|iBGP 邻居：与你同一个 AS。|
|`source address ADDRESS;`|会话的本地地址。iBGP 请使用 loopback 地址。|
|`multihop [N];`|邻居不在直连网络上。|
|`direct;`|邻居必须在直连网络上。|
|`rr client;`|该 iBGP 邻居是路由反射器客户端。参见 [iBGP](ibgp.md#route-reflectors)。|

除非另行指定，eBGP 会话为 direct，iBGP 会话为 multihop。所有 BGP protocol 必须使用同一个本地 AS。会话的地址族取决于邻居地址：IPv6 邻居承载 `ipv6` channel。

计时器和行为类选项会被接受但忽略：`hold time`、`keepalive time`、`connect retry time`、`startup hold time`、`graceful restart`、`passive`、`ttl security`、`enable route refresh`、`interpret communities` 等。

## 导入与导出的默认值 {#import-and-export-defaults}

没有 channel 块时，会话会获得一个与邻居地址族对应的 channel。默认值遵循 RFC 8212，与 BIRD 2 相同：

|会话|导入默认|导出默认|
|---|---|---|
|eBGP（不同 AS）|none|none|
|iBGP（相同 AS）|all|none|

没有过滤器的 eBGP 会话可以建立，但不会交换任何路由。务必写好两个过滤器。

## next hop self {#next-hop-self}

```bird
protocol bgp br2 {
  local 185.232.112.1 as 207257;
  neighbor 185.232.112.2 as 207257;
  ipv4 { import all; export all; next hop self; };
  ipv6 { import all; export all; };
}
```

`next hop self` 是 channel 选项，它把每条导出路由的 next hop 设为你自己的地址。在 iBGP 会话上这通常正是你想要的；参见 [iBGP](ibgp.md#next-hop-self)。写在 channel 之外时，BIRD 2 会报错。不支持 `next hop self ebgp`、`next hop self ibgp`、`next hop address` 和 `next hop keep`。

## 模板 {#templates}

模板保存多个会话共用的设置。protocol 用 `from` 引用它：

```bird
template bgp ibgp {
  local 185.232.112.1 as 207257;
  ipv4 { import all; export all; next hop self; };
}

protocol bgp br2 from ibgp {
  neighbor 185.232.112.2 internal;
}

protocol bgp cr1 from ibgp {
  neighbor 185.232.112.3 internal;
  rr client;
}
```

protocol 中的选项会叠加到模板的选项上。模板本身也可以 `from` 另一个同类型的模板。

## 不支持 {#not-supported}

`password`、`bfd`、联盟（confederation）、`neighbor range`（动态邻居）、链路本地邻居（`%eth1`）、`port`、`vrf`、`disabled`、每个 protocol 单独的 `router id`、`default bgp_med` 和 `default bgp_local_pref`、路由数量限制、`add paths`、`gateway`、`igp table`，以及路由反射器的 cluster 选项。`neighbor … external`（任意远端 AS）也不支持。
