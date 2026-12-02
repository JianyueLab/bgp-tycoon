---
title: 引導模式與桌面導覽
section: Getting started
order: 4
topics: guided, hints, tour
---
新玩家會得到兩種協助：CTO 專案郵件上的提示，以及一段簡短的桌面導覽。

## 引導模式 {#guided-mode}

新遊戲開始時，引導模式預設開啟。可從選單列的 **Help → Guided mode** 關閉或重新開啟；這個選擇會隨遊戲一起儲存。

開啟期間，每封劇情郵件（開啟 CTO 專案某個步驟的郵件，從第一個上游到第一位客戶）的內文下方都會顯示 **Hint** 按鈕。每按一次就多揭露一層：

1. **做法**：要做什麼、在哪個 App 做，以及如何確認成功。
2. **手冊頁面**：說明相關內容的頁面連結，會在[手冊](app-manual.md)中開啟。
3. **參考設定**：這個步驟可運作的設定，使用你這局遊戲的位址。可以照著輸入，或拿來跟你的設定比對。

已揭露的層級會保留：郵件會持續顯示它們。開啟第 3 層會在 [OKR](app-okr.md) 頁面上記錄，每個步驟記一次，沒有任何懲罰。關閉引導模式時，按鈕和已揭露的提示都會隱藏。

參考設定以 `# r1: /etc/systemd/network/30-eth3.network` 加上完整檔案內容來呈現檔案，新增的部分則寫成 `# r1: add to /etc/bird/bird.conf`。在 App 中完成的步驟（Catalogue、DCIM、RIR 入口網站）則寫成簡短的操作說明。

## 桌面導覽 {#the-desktop-tour}

第一次開啟遊戲時，會有一排泡泡依序指向選單列、**Apps** 選單、Mail、Terminal、DCIM 和 **End day**。用 **Next** 和 **Back** 前後瀏覽；按 **Skip tour** 或 Escape 結束。看完或跳過之後就不會自動再出現（這個瀏覽器會把它記在設定中）。**Help → Desktop tour** 可以再看一次。

## Help 選單 {#help-menu}

|項目|功能|
|---|---|
|Manual|在[入門](getting-started.md)頁開啟手冊|
|Guided mode|開啟或關閉劇情郵件上的提示|
|Desktop tour|再次顯示導覽|
