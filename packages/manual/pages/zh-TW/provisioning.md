---
title: 開通客戶
section: Business
order: 2
topics: provisioning, loa, customer
---
客戶簽約後，請在交付期限前交付它的埠。[工單](app-tickets.md)中的開通工單會以檢查清單列出下列步驟。

## 1. 寄送 LOA {#1-send-the-loa}

授權書（LOA）告訴資料中心你接受客戶的線路。在客戶的簽約郵件上點選 **將 LOA 寄給資料中心**。資料中心會回覆說線路已進入它的 meet-me room（電信匯接室），編號為 cross-connect（交叉連接）`xc-cust-<id>`，但尚未交付給你。

## 2. 訂購 cross-connect {#2-order-the-cross-connect}

在 [DCIM](app-dcim.md)中開啟放有你配線架的機櫃，點選一個空閒的配線架埠，再點選 **將 xc-cust-… 交付到這裡（遠端協助）**。這是一件[遠端協助](remote-hands.md)工作：$150，1 到 2 個工作日完成。這段期間工單會等待資料中心。技術人員有時會把 cross-connect 接到隔壁的埠，所以工作完成後請確認它實際接在哪裡：連線表下方的 cross-connect 清單會顯示。

## 3. 接線 {#3-cable-it}

在路由器的空閒埠插入一個光模組（optic），並用跳線把該埠接到 cross-connect 所在的配線架埠。若已沒有庫存，請及早從[產品目錄](app-catalogue.md)訂購光模組和跳線。請參閱[接線](dc-cabling.md)。鏈路一啟用，客戶就會寄來它的 BGP 資料：鏈路位址、AS 號碼和前綴。

## 4. 檢查它的 IRR 資料 {#4-check-its-irr-data}

在 RIR 入口網站（[瀏覽器](app-browser.md)）中，它的 route object 會以客戶為維護者列出。它的位址空間還沒有 ROA：你是它的贊助 LIR，由你以它的 AS 為起源來建立（請參閱 [演練 - 應對劫持](incident-response.md#2-roas-for-every-prefix)）。把它的 AS 號碼加進你的 as-set：只有起源在你 as-set 中時，上游才會接受客戶的前綴。請參閱 [RIR 與 IRR](registry.md#irr-objects)。

## 5. 設定會話 {#5-configure-the-sessions}

在路由器上，為該埠設定鏈路網段中你這一端的位址：

```networkd 40-eth4.network
[Match]
Name=eth4

[Network]
Address=10.255.1.0/31
Address=fd00:c:1::/127
```

接著每個位址族各加一個 BGP 會話。**把匯入限制在客戶自己的前綴**，並把你的路由送給它：

```bird
protocol bgp cust_brightlane {
  local as 207257;
  neighbor 10.255.1.1 as 197678;
  ipv4 { import where net ~ [ 198.19.1.0/24 ]; export all; };
}

protocol bgp cust_brightlane6 {
  local as 207257;
  neighbor fd00:c:1::1 as 197678;
  ipv6 { import where net ~ [ 2a0e:46c0:c001::/48 ]; export all; };
}
```

最後，把客戶的前綴宣告給你的上游。若你的上游匯出過濾器只接受你的靜態路由，請把客戶的前綴加進去：

```bird
filter announce {
  if source = RTS_STATIC then accept;
  if net ~ [ 198.19.1.0/24 ] then accept;
  if net ~ [ 2a0e:46c0:c001::/48 ] then accept;
  reject;
}
```

執行 `networkctl reload` 和 `birdc configure`，再用 `birdc show protocols` 與 `birdc show route protocol cust_brightlane` 檢查。

## 上線 {#live}

與客戶的會話一進入 Established，且兩個前綴都已收到，服務就算交付：當天開始計費，工單也會解決。工單會註明你的匯入過濾器是否到位。隔天早上客戶會寄信確認。若你準時交付，聲譽就會上升。

遊戲檢查過濾器的方式，是拿一個不屬於該客戶的前綴去測試你的匯入政策。接受它的會話等於沒有真正的過濾器，客戶遲早會透過它洩漏路由。請參閱[路由洩漏](leaks.md)。

超過交付期限後，每個工作日都要付合約的逾期違約金，並損失一些聲譽。逾期 20 個工作日，客戶就會解約：合約終止、工單關閉，聲譽再掉一次。請參閱[報價與合約](sales.md#signing)。
