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

## 外部路由 {#external-routes}

路由器可以把 OSPF 以外的路由帶進 OSPF：它的 OSPF channel 的匯出過濾器挑選 static 路由與 `protocol direct` 的前綴，它們就成為外部路由，這台路由器也就成了 AS 邊界路由器（ASBR）。BIRD 給它們類型 2、度量 10000；birdc 顯示為 ` E2 (150/M1/10000)`，其中 M1 是到 ASBR 的距離，過濾器看到的是 `source = RTS_OSPF_EXT2`。區域內的路由與來自其他區域的路由都優先於外部路由。

```bird
protocol ospf v2 core {
  ipv4 { import all; export where source = RTS_STATIC; };
  area 0 {
    interface "eth3";
  };
}
```

## stub 區域與 NSSA {#stub-and-nssa-areas}

stub 區域不接收外部路由：它的 ABR 改為送出一條預設路由（`0.0.0.0/0`，成本為 `default cost`，未設定時為 1000）。沒有 `summary yes` 時 ABR 不送其他任何東西，所以區域內的路由器只看得到本區域與預設路由。NSSA（not-so-stubby area）同樣會收到預設路由，還可以有自己的 ASBR：它的外部路由在 NSSA 內以類型 7 傳遞，由一台 ABR（轉譯者）把它們變成給網路其餘部分的一般外部路由。有多台 ABR 時，由寫了 `translator yes` 的那台轉譯，否則由路由器 ID 最高的那台轉譯。

區域 0 不能是 stub 或 NSSA。一個區域的所有路由器必須在區域類型上一致，否則會丟棄彼此的 hello：不會出現鄰居，BIRD 會記錄 `area type mismatch`。

```bird
protocol ospf v2 branch {
  area 1 {
    stub;
    default cost 50;
    interface "eth3";
  };
}
```

## 虛擬鏈路 {#virtual-links}

每個區域都必須與區域 0 相接。不相接的區域可以用穿過另一個區域的虛擬鏈路接上：在兩端的轉送區域裡各寫一條指向對方的 `virtual link ROUTER-ID;`。兩端在轉送區域內能互相到達後，這條鏈路會以骨幹鏈路建立起來（在 `show ospf neighbors` 中為 `vlink1`），成本是兩者在那裡的距離，遠端區域的那台路由器會成為 ABR。stub 區域與 NSSA 不能當轉送區域。

```bird
protocol ospf v2 core {
  area 1 {
    interface "eth3";
    virtual link 10.255.0.1;
  };
  area 2 {
    interface "eth4";
  };
}
```

## 等價路徑 {#equal-cost-paths}

當到某個目的地的多條路徑成本相同時，BIRD 會全部保留（ECMP；`ecmp yes`，最多 16 個 next hop），由核心在它們之間分攤流量：`ip route` 顯示一條路由，每條路徑一行 `nexthop`；`birdc show route` 每條路徑一行 `via`。每條流只走一條路徑，所以 ping 與 traceroute 只沿著其中一條；大量的流會依各介面的 `ecmp weight` 比例分散到所有路徑上。某個 next hop 失效時，它的份額會立刻移到其他路徑。`ecmp no` 只保留一條路徑。static 路由可以寫多個 `via`，而 BGP 路由在核心協定中設定 `merge paths` 後會成為核心中的多路徑路由。

```text
root@br1:~# ip route show 10.255.0.4/32
10.255.0.4/32 proto bird metric 32
	nexthop via 10.0.12.1 dev eth3 weight 1
	nexthop via 10.0.13.1 dev eth4 weight 1
```

## 驗證 {#authentication}

在介面上設定 `authentication simple`（明文密碼，僅 OSPFv2）或 `authentication cryptographic`（帶金鑰的摘要）以及 `password "TEXT";`，可以保護鄰接關係。兩端的類型與密碼必須相同，否則會丟棄彼此的封包：`show ospf neighbors` 中鄰居處於 `Init`，不交換路由，BIRD 會記錄 `Authentication failed for nbr … - wrong password`。

```bird
protocol ospf v2 core {
  area 0 {
    interface "eth3" {
      authentication cryptographic;
      password "s3cret";
    };
  };
}
```

## 廣播網段 {#broadcast-segments}

介面接在同一台交換器上的路由器共用一個網段。它們會選出指定路由器（DR）與備援（BDR）：`priority` 最高者勝出（預設 1；`priority 0` 永遠不會成為 DR），其次比較 router id，較高者勝出。每台路由器都與 DR 和 BDR 成為 `Full` 鄰居；兩者都不是的兩台路由器之間保持 `2-Way`，這是正常的。連接兩台路由器的線纜不需要 DR。

## Stub 介面 {#stub-interfaces}

stub（被動）介面會宣告自己的前綴，但不建立鄰居關係。回環介面一律是 stub。朝向其他公司的介面也要設為 stub，或乾脆不納入 OSPF：你絕不會想跟供應商或客戶建立 OSPF 鄰居。

## OSPF 版本 {#ospf-versions}

OSPFv2 承載 IPv4，OSPFv3 承載 IPv6。雙協定堆疊的網路兩者都要跑。在 BIRD 中它們是兩個協定：`protocol ospf v2` 與 `protocol ospf v3`。請參閱 [BIRD 中的 OSPF](bird-protocols.md#ospf)。

## 檢查 {#checking}

`birdc show ospf neighbors` 應顯示每個鄰居都處於 `Full` 狀態（交換器上既非 DR 也非 BDR 的兩台路由器之間為 `2-Way`）。`birdc show ospf interface` 顯示每個介面的區域、狀態與成本，`birdc show route protocol NAME` 列出 OSPF 計算出的路由。如果少了某個鄰居，請檢查鏈路是否 up（`ip link`）、兩端是否有同一子網路的位址，以及兩端是否在該介面上以同一區域執行 OSPF。停在 `Init` 的鄰居是驗證類型或密碼不同；始終不出現的鄰居可能位於類型不同的區域。
