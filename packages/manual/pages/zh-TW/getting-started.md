---
title: 入門
section: Getting started
order: 1
topics: intro, desktop
---
你經營一家小型網路營運商。你擁有一個自治系統、一段 IPv4 與 IPv6 位址，以及資料中心裡的幾台路由器。你的工作是把網路接上網際網路、維持它運作，並在不把錢燒光的前提下讓它成長。

遊戲的外觀像一台桌上型電腦。你做的每件事都在這個桌面上的 App 裡進行：讀郵件、從 [Terminal](app-terminal.md) 登入路由器、在 [Editor](app-editor.md) 編輯設定檔，並在 [DCIM](app-dcim.md)（資料中心基礎設施管理）裡處理實體設備。

## 桌面 {#the-desktop}

頂端的選單列顯示你的公司名稱、遊戲日、現金和告警燈。一切正常時燈號為綠色，有告警觸發時為紅色；點一下就會開啟 [Monitor](app-monitor.md)，查看原因。

**Apps** 選單用來開啟 App：Terminal、Mail、Browser、DCIM、Monitor、[Map](app-map.md)、Finance、[OKR](app-okr.md)、Tickets、Catalogue、Manual 和 Settings。旁邊是 **New game**、**Save** 和 **Load**，**Help** 裡則有手冊、引導模式和桌面導覽。開啟的視窗會出現在底部的工作列。視窗標題列上的 **? Help** 按鈕會在手冊中開啟該 App 的頁面。

視窗可以拖曳標題列移動、從邊緣調整大小、最大化、最小化到工作列，以及關閉。Alt+W 會關閉目前焦點所在的視窗。你可以同時開啟多個 Terminal 視窗。視窗配置會隨遊戲一起儲存。

## 工作日 {#the-working-day}

只有在你結束這一天時，時間才會前進。

1. 早上會收到新郵件，前一晚的結果也會結算：到貨、完成的遠端協助工作、告警和費用。
2. 白天你可以自由行動。輸入指令、編輯檔案和布線都不花遊戲時間。有些事情需要數個工作日：到貨、遠端協助，以及其他公司代辦的工作。
3. 選單列的 **End day** 會模擬這一天剩下的時間：流量、費用和事件。然後下一個早上開始。
4. **Skip days** 會一直結束日子，直到發生新的事情，例如收到新郵件。重大告警也會讓它停下來。

## 金錢 {#money}

現金每天都會因機櫃租金而減少。transit（上游網際網路接入）和其他合約每月結算一次，購買設備、optic、線材和遠端協助則在下單時付款。請留意選單列的現金數字和 [Finance](app-finance.md)：現金若連續 30 天低於零，公司就會破產。網路服務如何計價請參閱 [Transit](transit.md)，帳單如何運作請參閱[帳單與破產](billing.md)。

## 第一步該做什麼 {#what-to-do-first}

先讀郵件。最初的幾封信會告訴你已經有哪些東西就緒，以及公司接下來要你做什麼。需要設定路由器時，[第一個上游的實作導覽](first-upstream.md)會示範一般步驟，[新增第二台路由器](second-router.md)則涵蓋之後的實體工作。卡住了嗎？在[引導模式](guided-mode.md)下，CTO 的每封專案郵件都有一個 **Hint** 按鈕。

路由器 shell 裡的每個指令都有手冊頁。在路由器 shell 中輸入 `man <topic>`，例如 `man birdc`，或在指令後加上 `--help` 取得簡短說明。[Manual App](app-manual.md) 也會顯示同樣的頁面，並提供搜尋和連結。
