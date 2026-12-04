---
title: 演練 - 收購
section: Business
order: 10
topics: tutorial-acquisition, migration, interconnect
---
第 7 章要收購一家公司：CEO 提出收購，你來核查（[盡職調查](due-diligence.md)），談妥價格（[收購公司](acquisitions.md)），然後把它的網路遷入你的網路，而且不能讓任何一家客戶察覺。本演練一步步跟隨遷移過程。範例使用收購目標 Kestrel Valley Internet（AS15623，`185.112.148.0/22` 和 `2a0b:7e40::/32`，路由器 `edge1.klm1` 和 `edge2.klm1`，迴環位址 `185.112.148.1` 和 `185.112.148.2`）、你的路由器 `br1.ald1`（迴環位址 `185.232.112.1`）和你的 AS207257；請使用你自己郵件中的名稱和位址。

## 步驟的順序 {#the-order-of-the-steps}

每一步都在網路上檢查；遷移期間的每天早上，CTO 都會檢查目標公司的每家客戶是否仍能往返 Internet。某天早上斷線的客戶會拉低遷移的評級：

|斷線的客戶·早晨|評級|
|---|---|
|沒有|A|
|最多 3 個|B|
|最多 10 個|C|
|更多|D|

下面的順序能讓每家客戶保持連線：他們的路由器自始至終面對同一個鄰居和同一個 AS，而在你的骨幹網能接手之前，舊的 transit（上游網際網路接入）繼續承載他們。

## 1. 互聯兩個網路 {#1-interconnect-the-networks}

交割之後，電信業者入口網站就能訂購從本地和第二座城市到目標公司站點的電路了（[長途電路](carrier-portal.md)）。訂購一條；把 LR 光模組（optic）和跳線運到兩個站點。在目標公司站點，所有操作都是[遠端協助](remote-hands.md)工單：把電路接到第一台路由器的一個空閒連接埠上，就在它的 transit 連接埠旁邊。

兩端各配一個 /31 和一個 /127 位址：

```networkd 70-eth8.network
[Match]
Name=eth8

[Network]
Address=10.0.30.0/31
Address=fd00:30::/127
```

然後在兩個 ASN 之間執行 eBGP，每個位址族一個會話。你這一側匯入目標公司送來的路由，暫時什麼都不匯出：

```bird
protocol bgp acq_klm1 {
  local as 207257;
  neighbor 10.0.30.1 as 15623;
  ipv4 { import all; export none; };
}

protocol bgp acq_klm1_6 {
  local as 207257;
  neighbor fd00:30::1 as 15623;
  ipv6 { import all; export none; };
}
```

在目標公司的第一台路由器上，建一個面向你的群組，只匯出目標公司自己的前綴和它客戶的前綴，並以自己為 next hop。這台路由器已經有自己的 AS、`all-customers` 前綴清單和 `from-transit` 策略；開頭幾行就是它們，僅供參考：

```vendorx
set routing-options autonomous-system 15623
set policy-options prefix-list all-customers 31.172.201.0/24
set policy-options policy-statement from-transit then accept
set interfaces xe-0/0/45 description "interconnect: ald1"
set interfaces xe-0/0/45 unit 0 family inet address 10.0.30.1/31
set interfaces xe-0/0/45 unit 0 family inet6 address fd00:30::1/127
set policy-options policy-statement to-player term own from route-filter 185.112.148.0/22 exact
set policy-options policy-statement to-player term own from route-filter 2a0b:7e40::/32 exact
set policy-options policy-statement to-player term own then next-hop self
set policy-options policy-statement to-player term own then accept
set policy-options policy-statement to-player term customers from prefix-list all-customers
set policy-options policy-statement to-player term customers then next-hop self
set policy-options policy-statement to-player term customers then accept
set policy-options policy-statement to-player then reject
set protocols bgp group player type external
set protocols bgp group player peer-as 207257
set protocols bgp group player import from-transit
set protocols bgp group player export to-player
set protocols bgp group player neighbor 10.0.30.0
set protocols bgp group player neighbor fd00:30::
```

電信業者交付電路的當天，會話就會建立。

## 2. 為客戶設定 local-as {#2-local-as-for-the-customers}

現在讓目標公司的路由器執行你的 AS。他們客戶的路由器仍與 AS15623 對等，而且不能察覺：給客戶群組設定 [local-as](vx-local-as.md) 15623。`private` 讓客戶送給你的路由不帶 AS15623；`no-prepend-global-as` 讓你送給他們的路由不帶你的 AS，這樣他們看到的和以前完全一樣。transit 暫時保持在 AS15623 上，面向你的群組變成 iBGP。在第一台路由器上，`cluster` 讓它為你充當路由反射器，第二台路由器的客戶經由它到達你：

```vendorx
set routing-options autonomous-system 207257
set protocols bgp group customers type external
set protocols bgp group customers local-as 15623 private no-prepend-global-as
set protocols bgp group transit type external
set protocols bgp group transit peer-as 43219
set protocols bgp group transit local-as 15623
set protocols bgp group player type internal
set protocols bgp group player cluster 185.112.148.1
```

兩台路由器要一次改完：只要一台執行 AS207257 而另一台執行 AS15623，它們之間的 iBGP 會話就會中斷，第二台路由器會失去 transit。`delete protocols bgp group player peer-as` 刪除面向你的群組裡舊的對端 AS。在你這一側，同樣的會話變成 iBGP，並匯出你的路由：

```bird
protocol bgp acq_klm1 {
  local as 207257;
  neighbor 10.0.30.1 as 207257;
  ipv4 { import all; export all; next hop self; };
}
```

在任一台路由器上，`show bgp neighbor` 會顯示每個客戶會話的 `Local AS: 15623 Local System AS: 207257`。

## 3. 骨幹網 {#3-the-backbone}

在互聯鏈路上執行 OSPF，成本設為 100，與你的長途鏈路相同，放在你已經在執行的 area 0 中，使迴環位址互相可達。然後在迴環位址之間建立 iBGP：目標公司的每台路由器都與你的路由器建立，next hop self。

```bird
protocol ospf v2 core {
  area 0 {
    interface "eth3" { cost 10; };
    interface "eth8" { cost 100; };
    interface "lo" { stub; };
  };
}

protocol bgp ibgp_edge1 {
  local as 207257;
  neighbor 185.112.148.1 as 207257;
  source address 185.232.112.1;
  ipv4 { import all; export all; next hop self; };
}
```

在目標公司的路由器上（OSPF 那一行只在第一台上設定）：

```vendorx
set routing-options autonomous-system 207257
set protocols ospf area 0.0.0.0 interface xe-0/0/45.0 metric 100
set protocols bgp group core type internal
set protocols bgp group core neighbor 185.232.112.1 local-address 185.112.148.1
```

第一台路由器上的 `show ospf neighbor` 顯示你的路由器為 Full；每台上的 `show bgp summary` 顯示與你的迴環位址的會話為 Established。

## 4. 從我們的 AS 發出前綴 {#4-prefixes-from-our-as}

目標公司的前綴現在從 AS207257 發出，它客戶的前綴經由你發出：

1. 在 [RIR 入口網站](registry.md)為兩個前綴新增 origin 為 AS207257 的 ROA 和 route object，並把客戶的 ASN 加入你的 as-set。客戶自己的 route object 隨收購一起轉了過來。
2. 把這些前綴加入有互聯鏈路的那台路由器的 announce 過濾器。
3. 隔天早上，新 ROA 到達 [RPKI](rpki.md) 快取後，刪除所有指向 AS15623 的 ROA 和 route object，並斷開目標公司的 transit：不能再有任何路由經由 AS15623 到達上游。

```bird
filter announce {
  if source = RTS_STATIC then accept;
  if net ~ [ 185.112.148.0/22 ] then accept;
  if net ~ [ 2a0b:7e40::/32 ] then accept;
  if net ~ [ 31.172.201.0/24 ] then accept;
  reject;
}
```

```text
noc@edge1> configure
noc@edge1# delete protocols bgp group transit
noc@edge1# commit
commit complete
```

如果順序反過來，在快取跟上之前上游會丟棄這些前綴：目標公司自己的位址空間會斷線一天。

## 5. 退役舊 AS {#5-retire-the-old-as}

在 RIR 入口網站的「資源」中歸還 AS15623；只要還有東西在用它，註冊機構就會拒絕（[歸還舊 AS](due-diligence.md#returning-the-old-as)）。客戶的 local-as 不算在內。然後在[財務](app-finance.md)的「合約」中對目標公司的上游合約發出解約通知：它不再續約，到期隔天上游會拆除 cross-connect。

本章到此結束。CTO 會給遷移評級，[董事會](board.md)會在五個工作天後進行最終審議。
