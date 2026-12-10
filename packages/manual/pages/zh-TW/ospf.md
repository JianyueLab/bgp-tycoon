---
title: OSPF
section: Concepts
order: 2
topics: ospf, igp
---
OSPF（Open Shortest Path First，開放式最短路徑優先）是一種內部閘道協定（IGP）：它在同一個網路的路由器之間運作，找出彼此之間的最短路徑。你用它讓各路由器的回環位址和內部鏈路能互相到達。客戶路由和網際網路路由不屬於 OSPF，它們放在 [BGP](bgp.md) 裡。

## 運作方式 {#how-it-works}

在同一條共用鏈路上的路由器會成為鄰居。每台路由器向其他所有路由器描述自己的鏈路及其成本，因此每台路由器都掌握整個區域的完整地圖。接著每台路由器自行計算到每個目的地的最短路徑。鏈路故障時，路由器會重新計算，流量轉往次佳路徑。

## 成本 {#costs}

每個介面都有一個成本；一條路徑的成本是它所經出口鏈路成本的總和，總和最低者勝出。成本相同代表偏好相同。較慢或較不想用的鏈路，請給較高的成本。BIRD 的預設成本是 10。

## 區域 {#areas}

大型網路會圍繞骨幹區域 area 0 把 OSPF 劃分成多個區域，每台路由器只知道自己所在區域的完整地圖。在 area 0 與另一個區域都有介面的路由器是區域邊界路由器（ABR）：它把每個區域的路由彙總到其他區域，而且一律經過 area 0。區域內的路由（`RTS_OSPF`，birdc 顯示為 ` I`）不論成本如何，一律勝過來自其他區域的路由（`RTS_OSPF_IA`，` IA`）。沒有通往 area 0 的 ABR 的區域收不到其他區域的路由。小型網路只使用 area 0。

## 廣播網段 {#broadcast-segments}

介面接在同一台交換器上的路由器共用一個網段。它們會選出指定路由器（DR）與備援（BDR）：`priority` 最高者勝出（預設 1；`priority 0` 永遠不會成為 DR），其次比較 router id，較高者勝出。每台路由器都與 DR 和 BDR 成為 `Full` 鄰居；兩者都不是的兩台路由器之間保持 `2-Way`，這是正常的。連接兩台路由器的線纜不需要 DR。

## Stub 介面 {#stub-interfaces}

stub（被動）介面會宣告自己的前綴，但不建立鄰居關係。回環介面一律是 stub。朝向其他公司的介面也要設為 stub，或乾脆不納入 OSPF：你絕不會想跟供應商或客戶建立 OSPF 鄰居。

## OSPF 版本 {#ospf-versions}

OSPFv2 承載 IPv4，OSPFv3 承載 IPv6。雙協定堆疊的網路兩者都要跑。在 BIRD 中它們是兩個協定：`protocol ospf v2` 與 `protocol ospf v3`。請參閱 [BIRD 中的 OSPF](bird-protocols.md#ospf)。

## 檢查 {#checking}

`birdc show ospf neighbors` 應顯示每個鄰居都處於 `Full` 狀態（交換器上既非 DR 也非 BDR 的兩台路由器之間為 `2-Way`）。`birdc show ospf interface` 顯示每個介面的區域、狀態與成本，`birdc show route protocol NAME` 列出 OSPF 計算出的路由。如果少了某個鄰居，請檢查鏈路是否 up（`ip link`）、兩端是否有同一子網路的位址，以及兩端是否在該介面上以同一區域執行 OSPF。
