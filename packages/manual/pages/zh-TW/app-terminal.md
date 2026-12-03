---
title: 終端機
section: Apps
order: 1
topics: terminal
---
終端機提供你工作站上的命令列，並可透過 `ssh` 登入你的路由器。

## 分頁 {#tabs}

每個終端機視窗都有分頁。新分頁從工作站開始。分頁標題會顯示你目前所在的位置：`workstation`，或你登入的路由器主機名稱。用分頁的 × 按鈕，或在工作站上輸入 `exit` 即可關閉分頁。你可以從選單開啟多個終端機視窗。

## 工作站 {#the-workstation}

工作站 shell 只認得幾個指令：

|指令|功能|
|---|---|
|`ssh <host>`|登入設備。主機可以是完整主機名稱（`br1.ald1`）、短名稱（`br1`）或其 id。|
|`help`|列出指令和你的設備。|
|`clear`|清除畫面。|
|`exit`|關閉分頁。|

請參閱 [ssh](cmd-ssh.md)。

## 路由器 shell {#router-shells}

`ssh` 之後，你就是路由器上的 root，位於一個類似 bash 的 shell 中。提示字元會顯示短主機名稱和工作目錄，例如 `root@br1:~#`。`exit` 或 `logout` 會回到工作站。[指令參考](cmd-shell.md)列出了所有指令。

[vx-edge](ds-vx-edge.md) 沒有 shell：`ssh` 會開啟它的 [vendor-x CLI](vx-cli.md)，提示字元是 `noc@cr1>`（設定模式中為 `noc@cr1#`）。在操作模式中輸入 `exit` 會回到工作站。

## 行編輯 {#line-editing}

- 上、下方向鍵可瀏覽本次連線的指令歷史。
- Tab 可自動完成指令名稱和檔名。
- 左、右方向鍵以及 Home、End 可在行內移動；Alt+B 和 Alt+F 以字詞為單位移動；Backspace 和 Delete 刪除字元。
- `clear` 清除畫面。

## 分頁器 {#pager}

`man <topic>` 會在分頁器中顯示手冊頁，在你離開前取代 shell。最下面一行顯示頁面標題和你正在看的行數。

|按鍵|功能|
|---|---|
|空白鍵或 `f`|下一頁|
|`b`|上一頁|
|Enter、下方向鍵或 `j`|往下一行|
|上方向鍵或 `k`|往上一行|
|`g` / `G`|頁首／頁尾|
|`/` 字詞 Enter|往後搜尋該字詞；相符處會醒目標示。空白搜尋會重複上一次的搜尋。|
|`n` / `N`|下一個／上一個相符處|
|`q` 或 Ctrl+C|離開並回到 shell|

## 編輯檔案 {#editing-files}

在路由器 shell 中執行 `vi FILE`（或 `vim FILE`），或在 [vendor-x](vx-cli.md) 路由器上執行 `file edit FILE`，會在同一個分頁中用 vim 開啟檔案；`nano FILE`（或 `editor FILE`）則執行 nano。編輯器像在真實伺服器上一樣直接繪製在終端機裡。離開後會回到 shell，畫面維持原樣。編輯器執行時，分頁列上的 **離開編輯器** 按鈕可以代替被瀏覽器佔用的按鍵結束它。請參閱[編輯檔案](app-editor.md)。
