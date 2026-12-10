---
title: 演練 - 第二座城市
section: Business
order: 7
topics: tutorial-second-city, dual-homing, hot-potato, cold-potato
---
第 6 章開啟第二座城市：一個數百公里外的[遠端資料中心](remote-datacenter.md)、一條連過去的長途電路、當地的 transit（上游網際網路接取）上游，以及一個希望在兩座城市各接一條電路的客戶。本章以一次光纖中斷收尾。本演練按章節一步步走。範例使用第二座城市 Vossberg（站點 `vsb1`，路由器 `br1.vsb1`）、本地路由器 `br1.ald1` 和 `br2.ald1`，以及 AS207257；請換成您自己郵件中的名稱和位址。

## 1. 第二座城市的路由器 {#1-a-router-in-the-second-city}

在[產品目錄](app-catalogue.md)中選擇遠端資料中心作為目的地，訂購一台 r-small、LR 光模組（optic）和跳線。到貨需要 3 個工作日。那裡沒有您的員工，所以 [DCIM](app-dcim.md) 中對該站點的每個操作都會變成一張[遠端協助](remote-hands.md)工單：先安裝路由器，收到完工郵件後，再把兩路電源接到 A、B 供電路。每十張工單就有一張出錯；繼續之前請在 DCIM 中逐一檢查。

## 2. 長途電路 {#2-a-long-haul-circuit}

每家電信業者都在自己的光纖上銷售兩個資料中心之間的同一條路由：參見[長途電路](carrier-portal.md)。直達路由貴，延遲最短；繞遠的路由便宜而慢。交付期長達數週，所以要儘早下單。訂單郵件和兩份 LOA 寫明了每一端的 cross-connect（交叉連接）和配線架埠。

一條電路就足以連通兩座城市。再向另一家電信業者訂一條走不同路由的電路，光纖被挖斷時骨幹網仍然在線。這就是備援：同一家電信業者的兩條電路往往共用一條管道，一台挖土機就能把兩條都挖斷。

## 3. 跨城市的 OSPF 和 iBGP {#3-ospf-and-ibgp-across-the-cities}

現在就用與電路速率相同的 LR 光模組把兩端接好，這樣電信業者交付電路當天鏈路就會起來。兩端各設一個 /31 位址，並在新路由器上設定迴環位址：

```networkd 30-eth3.network
[Match]
Name=eth3

[Network]
Address=10.0.13.1/31
Address=fd00:13::1/127
```

新路由器在電路上執行 OSPF，成本高於市內鏈路，並與每台本地路由器的迴環位址建立 iBGP。在每台本地路由器上加入對應的 iBGP 會話，並把電路介面加入您已在執行的 OSPF 協定的 area 0：第二個 OSPF 協定會是一個獨立的網域，本地路由器之間無法透過它學到彼此的路由。

```bird
router id 185.232.112.4;
protocol device {}
protocol kernel { ipv4 { export all; }; }
protocol direct { ipv4; ipv6; interface "lo"; }
protocol static { ipv4; route 185.232.112.0/24 blackhole; }
filter announce { if source = RTS_STATIC then accept; reject; }

protocol ospf v2 core {
  area 0 {
    interface "eth3" { cost 100; };
    interface "lo" { stub; };
  };
}

protocol bgp ibgp_br1 {
  local as 207257;
  neighbor 185.232.112.1 as 207257;
  source address 185.232.112.4;
  ipv4 { import all; export all; next hop self; };
}

protocol bgp ibgp_br2 {
  local as 207257;
  neighbor 185.232.112.2 as 207257;
  source address 185.232.112.4;
  ipv4 { import all; export all; next hop self; };
}
```

電路起來後，`birdc show ospf neighbors` 會顯示對端路由器為 Full，跨電路的 `ping` 會顯示其路由的延遲。

## 4. 第二座城市的上游 {#4-upstream-in-the-second-city}

第二座城市的上游把埠作為 cross-connect 交付到遠端資料中心第一個配線架的埠 1。請遠端協助把它接到路由器上，在該埠設定上游郵件中的位址，並像[第一個上游](first-upstream.md)那樣為每個位址族建立一個會話。只匯出您自己和您客戶的路由：

```bird
filter announce { if source = RTS_STATIC then accept; reject; }

protocol bgp vlt {
  local as 207257;
  neighbor 91.207.55.10 as 41234;
  ipv4 { import all; export filter announce; };
}
```

## 5. 橫跨兩座城市的客戶 {#5-a-customer-in-both-cities}

dual-homed（雙歸屬）客戶在每座城市各有一條電路，兩條使用同一個 AS。簽約後，郵件動作會寄出兩份 LOA，每個資料中心一份。把每個 cross-connect 送到各自資料中心的空閒配線架埠並接好：本地接到本地路由器，第二座城市接到那裡的路由器。把客戶的 AS 加入您的 as-set，把它的前綴加入每台路由器的 announce 過濾器，然後在每條線路上為每個位址族執行一個會話，使用一般的[匯入過濾器](provisioning.md#5-configure-the-sessions)：

```bird
protocol bgp cust_c6_b {
  local as 207257;
  neighbor 10.255.6.3 as 202997;
  ipv4 { import where net ~ [ 31.172.6.0/24 ]; export all; };
}
```

兩座城市各有一台路由器收到客戶的前綴，客戶就在兩座城市都上線了。任何一座城市斷了鏈路，另一座仍能承載該客戶。

## 6. Hot potato 還是 cold potato {#6-hot-or-cold-potato}

路由器分布在兩座城市後，由您決定流量從哪裡離開網路：

|策略|效果|做法|
|---|---|---|
|Hot potato（熱馬鈴薯）|每座城市盡快把流量交給本地上游。電路承載很少。|給第二座城市的上游設定與本地首選上游相同的 local-pref。|
|Cold potato（冷馬鈴薯）|所有流量從一座城市的上游離開；另一座城市的流量經骨幹網拉過去。|把遠端上游的 local-pref 設得更低，並在出口城市的線路上給 dual-homed 客戶送出更低的 MED。|

local-pref 決定您的路由器從哪裡出去（[最佳路徑選擇](bgp.md#best-path-selection)）。MED 是客戶那一側：兩條線路來自同一個 AS，所以客戶的路由器會比較它們的 MED，把流量送進 MED 較低的那條線路。在每台路由器上用 `birdc show route for <address> all` 檢查結果。只有在每個上游都正常時，您的選擇才算數：在某個上游的維護日或它發生故障時，不管您怎麼選，路由都會繞開它，所以要等它恢復後才判斷。

```bird
filter med_near { bgp_med = 10; accept; }
filter med_far { bgp_med = 50; accept; }

protocol bgp cust_c6 {
  local as 207257;
  neighbor 10.255.6.1 as 202997;
  ipv4 { import where net ~ [ 31.172.6.0/24 ]; export filter med_near; };
}
```

另一座城市的線路用 `med_far` 匯出。

## 7. 中斷 {#7-the-cut}

挖土機遲早會找到這條光纖。電路兩端都失去光訊號，OSPF 斷開鄰接，跨電路的 iBGP 會話中斷。接下來會怎樣，取決於您搭建了什麼：

- 有第二條不同路由的電路時，OSPF 切到它上面，其他一切不變：流量留在您的骨幹網上。
- 只有一條電路時，每座城市各自為政。dual-homed 客戶仍然可達，因為每座城市的上游仍能從本城的線路收到它的前綴。只接在一座城市的客戶，會失去另一座城市上游背後的網際網路。

立刻向電信業者開一張[供應商工單](app-tickets.md#supplier-tickets)：他們知道後會在 SLA 內熔接光纖，沒人告訴他們就要晚得多。客戶在整個中斷期間都能從每個上游到達，本章就完成了。因自身維護或故障而中斷的上游不計入。
