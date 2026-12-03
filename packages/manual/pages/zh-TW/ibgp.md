---
title: iBGP、路由反射器與 next hop self
section: Concepts
order: 3
topics: ibgp, route-reflector, next-hop-self
---
有不只一台邊界路由器時，每台路由器都必須知道其他路由器從外部學到的路由。你自己路由器之間的 iBGP（AS 內部的 BGP）會話就負責傳遞這些路由。

## 回環位址會話 {#loopback-sessions}

iBGP 要建立在回環（loopback）位址之間，而不是鏈路位址之間。OSPF（內部路由協定）會讓每個回環位址經由所有可用路徑都能到達，因此任何單一鏈路故障時會話都能存活。在 BIRD 中，把 `local`（或 `source address`）設為你的回環位址，`neighbor` 設為另一台路由器的回環位址。iBGP 會話預設就是 multihop。

## 全網狀規則 {#the-full-mesh-rule}

路由器不會把從 iBGP 學到的路由再轉給另一個 iBGP 鄰居。這能避免迴圈，因為 AS path 在同一個 AS 內不會改變。但這也表示每台邊界路由器都需要與其他每一台建立會話，形成全網狀（full mesh）。n 台路由器就需要 n×(n−1)/2 個會話。

## 路由反射器 {#route-reflectors}

路由反射器（route reflector）放寬了這條規則。它會把來自客戶端（client）的路由轉給所有 iBGP 鄰居，並把來自非客戶端的路由轉給客戶端。客戶端只需要與反射器建立會話。反射後的路由帶有 originator id 與 cluster list，防止路由繞回來形成迴圈。

在 BIRD 中，於反射器上用 `rr client;` 標記客戶端。客戶端不需要任何特殊設定。只有 iBGP 鄰居可以成為客戶端。

## Next hop self {#next-hop-self}

從上游學到的路由，其 next hop（下一跳）是上游的鏈路位址。br1 透過 iBGP 把這條路由轉給 br2 時，預設 next hop 不變，br2 必須能到達該位址才能使用這條路由。你的 OSPF 不會攜帶其他公司的鏈路網段，所以 br2 到不了，這條路由在 br2 上便無法使用。

在 iBGP 會話上設定 `next hop self`，br1 就會把 next hop 換成自己的位址。br2 透過 OSPF 到達 br1 的回環位址，流量便沿 br2 → br1 → 上游流動。在 BIRD 中，這是一個 channel 選項：

```bird
protocol bgp br2 {
  local 185.232.112.1 as 207257;
  neighbor 185.232.112.2 as 207257;
  ipv4 { import all; export all; next hop self; };
}
```

`birdc show route all` 會顯示每條路由的 `BGP.next_hop`。若某條路由在表中卻沒有標上 `*`，最常見的原因就是 next hop 無法到達。
