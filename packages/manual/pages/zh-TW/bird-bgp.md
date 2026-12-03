---
title: BIRD 中的 BGP
section: BIRD reference
order: 3
topics: bird-bgp
---
每個 BGP 鄰居就是一個協定區塊。BGP 的作用請參閱 [BGP](bgp.md)。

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

## 選項 {#options}

|選項|意義|
|---|---|
|`local [ADDRESS] as N;`|你的 AS 號碼，以及可選的會話來源位址。必填。|
|`neighbor ADDRESS as N;`|鄰居的位址和 AS。必填。|
|`neighbor ADDRESS internal;`|iBGP 鄰居：與你相同的 AS。|
|`source address ADDRESS;`|會話的本地位址。iBGP 請使用回環位址。|
|`multihop [N];`|鄰居不在直連網路上。|
|`direct;`|鄰居必須在直連網路上。|
|`rr client;`|這個 iBGP 鄰居是路由反射器的客戶端。請參閱 [iBGP](ibgp.md#route-reflectors)。|

除非另行指定，eBGP 會話是 direct，iBGP 會話是 multihop。所有 BGP 協定都必須使用相同的本地 AS。會話的位址族取決於鄰居位址：IPv6 鄰居承載 `ipv6` channel。

計時器與行為選項會被接受但忽略：`hold time`、`keepalive time`、`connect retry time`、`startup hold time`、`graceful restart`、`passive`、`ttl security`、`enable route refresh`、`interpret communities` 等。

## 匯入與匯出的預設值 {#import-and-export-defaults}

沒有 channel 區塊時，會話會依鄰居的位址族取得一個 channel。預設值遵循 RFC 8212，與 BIRD 2 相同：

|會話|匯入預設|匯出預設|
|---|---|---|
|eBGP（不同 AS）|none|none|
|iBGP（相同 AS）|all|none|

沒有過濾器的 eBGP 會話會建立起來，但不交換任何路由。兩個過濾器請一律寫上。

## next hop self {#next-hop-self}

```bird
protocol bgp br2 {
  local 185.232.112.1 as 207257;
  neighbor 185.232.112.2 as 207257;
  ipv4 { import all; export all; next hop self; };
  ipv6 { import all; export all; };
}
```

`next hop self` 是 channel 選項。它會把每條匯出路由的 next hop（下一跳）設為你自己的位址。在 iBGP 會話上，這通常就是你要的；請參閱 [iBGP](ibgp.md#next-hop-self)。寫在 channel 外面時，BIRD 2 會回報錯誤。不支援 `next hop self ebgp`、`next hop self ibgp`、`next hop address` 和 `next hop keep`。

## 範本 {#templates}

範本存放多個會話共用的設定。協定用 `from` 套用它們：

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

協定中的選項會加在範本的選項之上。範本本身也可以 `from` 另一個同類型的範本。

## 不支援 {#not-supported}

`password`、`bfd`、聯盟（confederation）、`neighbor range`（動態鄰居）、link-local 鄰居（`%eth1`）、`port`、`vrf`、`disabled`、各協定獨立的 `router id`、`default bgp_med` 與 `default bgp_local_pref`、路由數量上限、`add paths`、`gateway`、`igp table`，以及路由反射器的 cluster 選項。`neighbor … external`（任意遠端 AS）也不支援。
