---
title: 遠端協助
section: Datacenter
order: 4
topics: remote-hands
---
在你沒有派駐人員的資料中心，由資料中心自己的技術人員替你做實體工作。每項工作就是一張遠端協助工單。

## 下單 {#ordering}

像在本地一樣，在 [DCIM](app-dcim.md) 中進行變更。在遠端資料中心，DCIM 不會立即執行，而是把它轉成一張工單。一張工單就是一項操作：

|操作|範例|
|---|---|
|install|把已到貨的設備上架到 U 20|
|insert optic|在 r2 eth3 插入一個 `SFP+-10G-LR`|
|cable|用跳線把 r2 eth3 接到配線架 1 的埠 4|
|uncable|拔除 r2 eth3 的線|
|power|把 r2 的 PSU 2 改接到供電路 B|
|cross-connect|把客戶的 cross-connect（交叉連接）交付到某個配線架埠，或改接到另一個埠|

每項工作 $150，1 到 2 個工作日完成。工作日是週一到週五；遊戲第 1 天是週一。工作完成時會收到郵件。

## 失誤 {#mistakes}

技術人員大約每十次會出錯一次：線、optic 或 cross-connect 接到正確埠的隔壁、設備上架時錯開一個 U，或是該接的 PSU 接到了另一個供電路。不論如何，完成通知郵件都會說工作已完成。請務必檢查結果：

- 路由器上的 `ip link` 和 `networkctl`：鏈路起來了嗎？
- `birdc show protocols`：會話建立了嗎？
- DCIM 中的連線表：線是否接到你指定的位置？
- Monitor 中的接收功率：埠上有光嗎？

有問題就下單修正。這是一項新工作，要再付 $150。請參閱[找出接錯的線](dc-cabling.md#finding-a-wrong-cable)。
