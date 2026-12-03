---
title: vendor-x local-as
section: vendor-x reference
order: 7
topics: local-as, vx-local-as
---
`local-as` 讓一個 BGP group 或 neighbor 以不同於 `routing-options autonomous-system` 的 AS 執行。收購另一家網路之後，它的客戶仍然與原來的 AS 建立會話。有了 `local-as`，你的路由器在這些會話上繼續以舊 AS 回應，而在其他地方已經執行你自己的 AS：對端誰都不用改設定。範例中你的 AS 是 AS207257，被收購網路原來的 AS 是 AS15623，客戶在 AS198765，上游在 AS25834。

## 語法 {#syntax}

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

`local-as` 寫在 group 上或單一 neighbor 上；neighbor 上的會取代所屬 group 的。它顯示為一行：

```text
local-as 15623 private no-prepend-global-as;
```

|選項|作用|
|---|---|
|`local-as N`|會話以 AS N 執行：路由器在 OPEN 訊息裡送出 N，所以對端保留它的 `peer-as N` 即可。使用下面任何一個選項都必須先寫它|
|`private`|從這個會話學到的路由不加上 N：其他對等方看不到舊 AS|
|`no-prepend-global-as`|送給這個 neighbor 的更新只帶 N，不再加上你自己的 AS|
|`alias`|N 與你的 AS 可以互換：對端期望哪個，會話就用哪個建立，並且只附加那一個。它取代 `private`（兩者互斥）|

## 對端看到什麼 {#what-the-neighbor-sees}

一條來自上游的路由（送給客戶）和客戶自己的路由（送給上游）的 AS path：

|設定|客戶看到|上游看到|
|---|---|---|
|`local-as 15623`|`15623 207257 25834`|`207257 15623 198765`|
|`local-as 15623 private`|`15623 207257 25834`|`207257 198765`|
|`local-as 15623 no-prepend-global-as`|`15623 25834`|`207257 15623 198765`|
|`local-as 15623 private no-prepend-global-as`|`15623 25834`|`207257 198765`|
|`local-as 15623 alias`（以 15623 建立）|`15623 25834`|`207257 198765`|

遷移時通常用 `private no-prepend-global-as`：客戶看到的路徑與收購前完全一樣，網際網路的其他部分也永遠看不到舊 AS。路由器自己起源的路由（static 和直連）送出時只帶 local AS。

迴圈偵測會檢查你的 AS 以及路由器上設定的每一個 `local-as`：路徑中含有其中任何一個的路由都會被丟棄。

## 檢查 {#checking-it}

`show bgp neighbor` 在 `Local:` 一行顯示會話所用的 AS，在 `Local AS:` 一行同時顯示兩個號碼：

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

`show bgp summary` 仍然列出對端的 AS。如果沒有 `local-as`，期望舊 AS 的客戶會拒絕你的 AS：會話停在 `Active`，`show bgp neighbor` 顯示 `Last Error: Open Message Error`。

## 在 BIRD 中 {#the-same-in-bird}

BIRD 沒有全域的 AS：每個 protocol 都有自己的 `local as`。如果某個 protocol 的 `local as` 與其他 protocol 用的不同，它就只以那個 AS 發言，相當於 `local-as … private no-prepend-global-as`：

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

`birdc show protocols all ashby` 顯示 `Local AS: 15623`。BIRD 只用每個 protocol 自己的 AS 做迴圈偵測。

## 與 Junos 的差異 {#differences-from-junos}

- 不支援 `local-as loops N`：路徑中出現一次該 AS 的路由就會被丟棄。
- 使用 `alias` 時，遊戲直接用對端期望的 AS 建立會話；Junos 會先嘗試 local AS，再交替嘗試。
- 不支援直接寫在 `protocols bgp` 下（對所有 group 生效）的 `local-as`；請寫在各個 group 上。
