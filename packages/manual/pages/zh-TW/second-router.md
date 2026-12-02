---
title: 實作導覽 - 新增第二台路由器
section: Getting started
order: 3
topics: tutorial-dc
---
只有一台路由器就是單點故障。這份導覽會在同一資料中心的另一個機櫃新增第二台路由器，把兩台連起來，並在它們之間執行 OSPF 和 iBGP。

## 1. 訂購硬體 {#1-order-the-hardware}

開啟 [Catalogue](app-catalogue.md)。第二台路由器需要：

- 路由器本身，例如 [r-small](ds-r-small.md)，
- 每個要用到的埠所需的 optic（光模組）：一個用於連到第一台路由器的鏈路，每條新鏈路的兩端也各需一個，
- 光纖類型與長度正確的跳線。

optic 與光纖必須相符。資料中心內的短鏈路通常在多模光纖上使用 SR optic。請參閱 [Optic](dc-optics.md)。訂單會在 3 個工作日後送達資料中心的庫存，到貨時會收到郵件通知。

## 2. 上架、供電與接線 {#2-rack-power-and-cable-it}

開啟 [DCIM](app-dcim.md)，前往該機櫃，把路由器從庫存拖到一個空閒的 U 位置。輸入主機名稱 `r2`，點選 **Install**。接著：

1. 點選每個 PSU，把 PSU 1 接到供電路 A、PSU 2 接到供電路 B。兩個 PSU 都接在同一供電路的設備屬於單路供電，該供電路故障時就會斷電。請參閱[機櫃與電力](dc-racks-power.md)。
2. 點選一個埠，插入 optic。
3. 從新路由器的某個埠拖曳到第一台路由器的某個埠，即可建立一條線。不同機櫃的路由器通常經由配線架連接。請參閱[接線](dc-cabling.md)。

在你自己的資料中心，這些操作會立即生效。在遠端資料中心，每項操作都會變成一張[遠端協助](remote-hands.md)工單。

## 3. 為鏈路設定位址 {#3-address-the-link}

為鏈路兩端各設定一個位址，並為每台路由器設定一個回環位址。iBGP 會話使用的是回環位址，因為只要兩台路由器之間還有任何路徑，回環位址就會保持可達。

例如在 r2 上：

```networkd 10-lo.network
[Match]
Name=lo

[Network]
Address=10.255.0.2/32
```

```networkd 20-eth3.network
[Match]
Name=eth3

[Network]
Address=10.0.12.1/31
```

## 4. OSPF 與 iBGP {#4-ospf-and-ibgp}

OSPF 在路由器之間承載回環位址，iBGP 承載網際網路路由。在 r1（回環位址 `10.255.0.1`）上：

```bird
router id 10.255.0.1;

protocol device {}

protocol ospf v2 core {
  area 0 {
    interface "eth3" { cost 10; };
    interface "lo" { stub; };
  };
}

protocol bgp r2 {
  local 10.255.0.1 as 64512;
  neighbor 10.255.0.2 as 64512;
  ipv4 { import all; export all; next hop self; };
}
```

r2 的設定相同，只是位址對調。用 `birdc show ospf neighbors` 和 `birdc show protocols` 檢查。鄰居應達到 `Full`，BGP 會話應為 `Established`。

`next hop self` 很重要：沒有它，r2 學到的路由 next hop 會是 r1 的上游，一個 r2 到不了的位址。請參閱 [iBGP](ibgp.md#next-hop-self)。

## 5. 搬移上游 {#5-move-an-upstream}

把上游搬到新路由器，就是在資料中心變更 cross-connect（交叉連接）。在 DCIM 訂購，然後把介面位址和 BGP 會話從 r1 的設定移到 r2 的設定。遊戲裡沒有 `rm`：要拿掉 r1 上的位址，請編輯它的 `.network` 檔；不再使用的埠，可在 `[Link]` 中用 `ActivationPolicy=down` 關閉，或在 DCIM 中移除它的線。已設定的埠若插著 optic、線卻沒接到任何地方，會顯示 LOS。遠端協助回報完成後，請自己用 `ip link` 和 `birdc show protocols` 檢查鏈路。遠端協助有時會出錯。鏈路一直沒起來時，用 DCIM 中的連線表和 Monitor 中的接收光功率找出原因。
