---
title: 黑洞與 DDoS
section: Concepts
order: 9
topics: blackhole, blackholing, ddos, scrubbing, rfc7999
---
流量型 DDoS 攻擊向一個位址送出的流量，超過沿途鏈路的承載能力。洪泛流量經由你的上游進入，所以在到達客戶之前，就先塞滿了你到上游的埠。在你自己的路由器上丟棄並沒有用：那時鏈路已經滿了，後面的其他客戶也都受影響。

有兩種辦法可以在它到達你之前擋住：

- **黑洞（blackholing）**：請上游在它自己的網路裡丟棄所有送往被攻擊位址的流量。這個位址會斷，其他一切恢復正常。
- **流量清洗（scrubbing）**：上游為某個前綴清洗流量，丟掉攻擊，把其餘流量送達。什麼都不會斷，但要花錢。

## BLACKHOLE community {#the-blackhole-community}

RFC 7999 為黑洞定義了一個公認的 BGP community（團體屬性）：`65535:666`，名為 BLACKHOLE。你為被攻擊的位址宣告一條更具體的路由，通常是主機路由（IPv4 中的 `/32`），並帶上這個 community。支援黑洞的上游會：

- 接受這條更具體的路由（它的前綴過濾器平時會丟棄比你登記的前綴更長的路由），前提是它位於登記給你或你某個客戶的前綴之內，
- 為它加上 `NO_EXPORT`（`65535:65281`），使其不再繼續傳播，
- 在它自己的網路裡把送往它的所有流量送進丟棄路由。

不帶這個 community，上游的過濾器會像丟棄其他更具體路由一樣丟掉這條主機路由，什麼都不會改變。

## 宣告黑洞路由 {#announcing-a-blackhole-route}

用一條靜態丟棄路由把被攻擊的位址放進路由表，並在送往上游時打上標記。本例中被攻擊的主機是 `185.232.112.10`：

```bird
define OWN4 = [ 185.232.112.0/24 ];

protocol device {}

protocol static {
  ipv4;
  route 185.232.112.0/24 blackhole;
}

protocol static ddos {
  ipv4;
  route 185.232.112.10/32 blackhole;
}

filter to_upstream {
  if net = 185.232.112.10/32 then {
    bgp_community.add((65535, 666));
    accept;
  }
  if net ~ OWN4 then accept;
  reject;
}

protocol bgp bit {
  local as 207257;
  neighbor 212.103.28.48 as 25834;
  ipv4 { import all; export filter to_upstream; };
}
```

把它宣告給攻擊流量進入的那個上游；保險起見，宣告給每個上游。被攻擊的位址也可以是客戶的：客戶的前綴必須已登記（IRR 中有它的 route object，你的 as-set 中有它的 AS），而這本來就是上游接受客戶前綴的前提。參見 [RIR 與 IRR](registry.md)。

檢查：

- 在你的路由器上，`birdc show route for 185.232.112.10` 顯示靜態 `blackhole` 路由。
- `birdc show route all for 185.232.112.10/32 export bit` 顯示經過 export 過濾器之後送出的路由，帶有 `BGP.community: (65535,666)`。
- 在 Monitor 中，上游鏈路和客戶鏈路重新空了下來。

攻擊結束、客戶想要回這個位址時，刪除 `ddos` 協定並執行 `birdc configure`。

## 流量清洗 {#scrubbing}

你的 transit（上游網際網路接取）供應商在各自的入口網站中出售隨選流量清洗，位於 [瀏覽器](app-browser.md#supplier-portals) 的 **DDoS 防護** 下。一筆訂單保護你或線上客戶位址空間內的一個 IPv4 前綴 7 天，下單時收費。它只清洗進入該供應商網路的攻擊流量：請向攻擊流量進入的那個上游訂購。

## 用哪一種 {#which-one-to-use}

|黑洞|流量清洗|
|---|---|
|免費|每筆訂單收費|
|攻擊期間被攻擊的位址無法連線|被攻擊的位址照常運作|
|需要修改你路由器的設定|在入口網站下一筆訂單|
|對你宣告過的每個上游都有效|只對你下單的那個上游有效|
