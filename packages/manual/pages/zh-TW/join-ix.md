---
title: 演練 - 加入 IX
section: Business
order: 4
topics: tutorial-ix, route-servers
---
我們的網路與本地網際網路交換中心（IX）上各網路之間的流量都走 transit（上游網際網路接入）鏈路，每一百萬位元都要付錢。本演練加入交換中心，經由 route server（路由伺服器）和雙邊會話做 peering（對等互連），並確保流量走 IX。範例使用 Aldermere Internet Exchange（AMIX）與 AS207257；請使用你自己郵件中的名稱與位址。概念見 [網際網路交換中心與 peering](ix.md)。

## 1. 申請埠 {#1-apply-for-a-port}

在 [瀏覽器](app-browser.md) 開啟會員入口網站（`my.amix.net`），進入 **Ports**。選擇路由器、一個沒插光模組也沒接線的空埠，以及速率：10G 埠使用 SFP+ LR 光模組（optic）。安裝費當場支付，月費從埠開通當天起算。

交換中心會寄來你在 peering LAN 上的位址、route server 的位址，以及為你的資料中心訂購的 cross-connect（交叉連接）。

## 2. 跳接 cross-connect {#2-patch-the-cross-connect}

cross-connect 會像客戶線路一樣送到 meet-me room（業者互連機房）。在 [DCIM](app-dcim.md) 中點選路由器所在機櫃配線架的一個空埠，把 cross-connect 送到那裡（[遠端協助](remote-hands.md) 工單）。在申請時選的路由器埠插入 LR 光模組，並跳接到 cross-connect 實際落地的配線架埠。埠隔天早上開通，交換中心會寄信通知。

## 3. route server 會話 {#3-route-server-sessions}

把 LAN 位址設在埠上：

```networkd 50-eth8.network
[Match]
Name=eth8

[Network]
Address=185.1.53.147/24
Address=2001:7f8:d8::93:1/64
```

在交換中心收到的一切都需要過濾。絕不要從對端接受預設路由、我們自己的前綴，或長於 /24（IPv4）、/48（IPv6）的前綴：一條錯誤的宣告就會把我們自己的流量拉走。接著與每台 route server 依位址族各建一個會話，用這些過濾器匯入，只匯出我們自己和客戶的路由，也就是上游會話已在使用的 announce 過濾器：

```bird
# already in bird.conf: the announce filter of your upstream sessions
filter announce { if source = RTS_STATIC then accept; reject; }

filter ix_in4 {
  if net = 0.0.0.0/0 then reject;
  if net ~ [ 185.232.112.0/24+ ] then reject;
  if net ~ [ 0.0.0.0/0{25,32} ] then reject;
  accept;
}

filter ix_in6 {
  if net = ::/0 then reject;
  if net ~ [ 2a0e:b7c0:100::/48+ ] then reject;
  if net ~ [ ::/0{49,128} ] then reject;
  accept;
}

protocol bgp amix_rs1 {
  local as 207257;
  neighbor 185.1.53.1 as 53236;
  ipv4 { import filter ix_in4; export filter announce; };
}

protocol bgp amix_rs1_v6 {
  local as 207257;
  neighbor 2001:7f8:d8::fffc:1 as 53236;
  ipv6 { import filter ix_in6; export filter announce; };
}

protocol bgp amix_rs2 {
  local as 207257;
  neighbor 185.1.53.2 as 53236;
  ipv4 { import filter ix_in4; export filter announce; };
}

protocol bgp amix_rs2_v6 {
  local as 207257;
  neighbor 2001:7f8:d8::fffc:2 as 53236;
  ipv6 { import filter ix_in6; export filter announce; };
}
```

和上游一樣，route server 只接受 IRR（路由登錄資料庫）資料涵蓋的內容：你的 route object 與 as-set（見 [RIR 與 IRR](registry.md#irr-objects)）。`birdc show protocols` 應顯示四個會話都是 Established，`birdc show route protocol amix_rs1` 應列出會員的前綴，每條的路徑只有會員自己的 AS。

遊戲會向你的匯入策略提供一條預設路由和你自己的前綴來檢查過濾器：接受其中任一條的會話不算數。

## 4. 雙邊 peering {#4-bilateral-peering}

有些會員不用 route server，也有會員偏好直接建會話。在入口網站的 **Members** 頁面，點選會員旁的 **申請 peering**。會員會在兩個工作日內由其 peering 協調人寄信回覆：

- **開放型** 會員接受；
- **選擇型** 會員接受流量超過門檻的網路，婉拒較小的網路並在回信中寫明門檻；規模變大後再申請；
- **限制型** 會員不與新網路做 peering。

接受的會員會設定好他們那一側並寄來位址。向其 LAN 位址依位址族各加一個會話，使用同樣的過濾器：

```bird
# already in bird.conf from step 3: the announce and IX filters
filter announce { if source = RTS_STATIC then accept; reject; }
filter ix_in4 { if net = 0.0.0.0/0 then reject; if net ~ [ 185.232.112.0/24+ ] then reject; if net ~ [ 0.0.0.0/0{25,32} ] then reject; accept; }
filter ix_in6 { if net = ::/0 then reject; if net ~ [ 2a0e:b7c0:100::/48+ ] then reject; if net ~ [ ::/0{49,128} ] then reject; accept; }

protocol bgp amix_as47050 {
  local as 207257;
  neighbor 185.1.53.13 as 47050;
  ipv4 { import filter ix_in4; export filter announce; };
}

protocol bgp amix_as47050_v6 {
  local as 207257;
  neighbor 2001:7f8:d8::d:1 as 47050;
  ipv6 { import filter ix_in6; export filter announce; };
}
```

## 5. peering 優先於 transit {#5-peering-before-transit}

會員也買 transit，所以你的上游同樣帶著他們的前綴，路徑最前面是上游的 AS。如果你替某個上游設了 local-pref 200（見 [多個上游](transit.md#several-upstreams)），它的路由就會勝過預設為 100 的交換中心路由：`birdc show route for 158.181.48.0/20 all` 會把 transit 路由排在最前。在比較路徑長度之前，local-pref 高者就已勝出（見 [最佳路徑選擇](bgp.md#best-path-selection)）。

在兩個匯入過濾器裡，替來自交換中心的路由設一個高於所有 transit 路由的 local-pref：

```bird
filter ix_in4 {
  if net = 0.0.0.0/0 then reject;
  if net ~ [ 185.232.112.0/24+ ] then reject;
  if net ~ [ 0.0.0.0/0{25,32} ] then reject;
  bgp_local_pref = 300;
  accept;
}
```

常見的順序是：客戶優先，其次 peer，最後 transit。

## 6. 盯住占比 {#6-watch-the-share}

[監控](app-monitor.md) 中 IX 埠顯示在 transit 鏈路旁邊。入口網站的 peering 占比是 IX 埠流量占全部外部流量（transit 加 IX）的比例，每條鏈路依較忙方向計算。會員在那裡有了到你的路由後，其流量就會轉到 IX；你的最佳路由變成交換中心後，客戶送往會員的流量也會轉過去。

transit 依 95th（95 百分位計費）收費（見 [transit 計費](billing.md)）。轉到 IX 的流量會把它降下來：burst（超額）費用立刻減少，續約時還能降低 commit（承諾頻寬）。埠不論承載多少都按月固定收費。
