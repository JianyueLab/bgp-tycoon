---
title: 終端機
section: Apps
order: 1
topics: terminal
---
終端機讓你使用工作站上的命令列，並可透過 `ssh` 使用路由器上的命令列。

## 分頁 {#tabs}

每個終端機視窗都有分頁。新分頁從工作站開始。分頁標題顯示你所在的位置：`workstation`，或目前顯示提示字元的設備的主機名稱。按分頁的 × 按鈕，或在工作站上輸入 `exit`，即可關閉分頁。如果分頁裡的編輯器有未儲存的修改，會先詢問你要 **儲存**、**捨棄** 還是 **取消**；關閉視窗、讀取存檔和新遊戲時也一樣。可以從選單開啟多個終端機視窗。

## 工作站 {#the-workstation}

工作站 shell 只認得少數幾個指令：

|指令|功能|
|---|---|
|`ssh <host>`|登入設備。主機可以是完整主機名稱（`br1.ald1`）、短名稱（`br1`）或其 id；前面加上 `root@` 也可以。|
|`ping <host>`|檢查設備是否回應：`br1 is alive`。|
|`ls`|列出你可以登入的設備。|
|`history`|在這個分頁輸入過的指令；`history -c` 清除。|
|`help`|列出指令和你的設備。|
|`clear`|清除畫面。|
|`exit`|關閉分頁。|

請參閱 [ssh](cmd-ssh.md)。

## 路由器 shell {#router-shells}

`ssh` 之後，你就以 root 身分進入路由器上一個類似 bash 的 shell。提示字元顯示短主機名稱和工作目錄，例如 `root@br1:~#`。在這裡用 `ssh` 可以再登入另一台設備，分頁標題也會跟著改變；`exit` 或 `logout` 回到上一層——上一台設備，或在最底層時回到工作站。[指令參考](cmd-shell.md) 列出了所有指令。

`cp -i`、`mv -i` 和 `rm -i` 在覆寫或刪除之前，會在終端機這一行上詢問（`cp: overwrite 'b'?`）：輸入 `y` 或 `yes` 繼續，其他任何輸入跳過該檔案，Ctrl+C 放棄這一行剩下的部分。

[vx-edge](ds-vx-edge.md) 沒有 shell：`ssh` 會開啟它的 [vendor-x CLI](vx-cli.md)，提示字元為 `noc@cr1>`（設定模式下為 `noc@cr1#`）。在操作模式下 `exit` 會回到你登入前的位置。

## 行編輯 {#line-editing}

- 上下方向鍵瀏覽目前主機的歷史：工作站自己的歷史，或設備的歷史——設備的歷史由所有登入共用，也就是它的 `history` 指令顯示的內容。
- Ctrl+R 隨著輸入往前搜尋這份歷史。再按 Ctrl+R 找更早的相符項目；Enter 執行；Esc 或方向鍵把它留在行裡繼續編輯；Ctrl+G 還原原本的行。
- Tab 補完指令名稱、檔案名稱、`ssh` 目標，以及 `birdc`、`systemctl`、`ip`、`networkctl` 的子指令。
- 左右方向鍵、Home 和 End 在行內移動；Alt+B 和 Alt+F 以字詞為單位移動；Backspace 和 Delete 刪除。
- Ctrl+U 和 Ctrl+K 剪下到行首或行尾，Alt+Backspace 和 Alt+D 剪下游標前或後的字詞；Ctrl+Y 貼上最後剪下的內容。Ctrl+W 被瀏覽器佔用，請改用 Alt+Backspace。
- Alt+. 插入上一個指令的最後一個字詞；再按一次換成更早那個指令的。
- `clear` 清除畫面。

## 分頁器 {#pager}

`man <topic>` 和 `less <file>` 會在分頁器中顯示文字，離開之前它會取代 shell 顯示。最底行顯示標題和目前檢視的行。

|按鍵|功能|
|---|---|
|空白鍵、`f` 或 Page Down|下一頁|
|`b` 或 Page Up|上一頁|
|Enter、下方向鍵或 `j`|往下一行|
|上方向鍵或 `k`|往上一行|
|`g` / `G`|頁首／頁尾|
|`/` 樣式 Enter|往後搜尋正規表示式；相符處會醒目標示。空白搜尋會重複上一次的搜尋。|
|`?` 樣式 Enter|往前搜尋。|
|`n` / `N`|沿搜尋方向／反方向的下一個相符處|
|`q` 或 Ctrl+C|離開並回到 shell|

搜尋區分大小寫。`less -i` 和 `man -i` 在樣式不含大寫字母時忽略大小寫；`less -I` 一律忽略。視窗大小改變時，分頁器會重新換行。

## 編輯檔案 {#editing-files}

在路由器 shell 中輸入 `vi FILE`（或 `vim FILE`），或在 [vendor-x](vx-cli.md) 路由器上輸入 `file edit FILE`，會在同一個分頁裡用 vim 開啟檔案；`nano FILE`（或 `editor FILE`）則用 nano 開啟。編輯器和在真正的伺服器上一樣，直接繪製在終端機裡。離開後，shell 會回來，畫面保持原樣。編輯器執行時，分頁列中的 **離開編輯器** 按鈕可以取代被瀏覽器佔用的按鍵來離開。請參閱 [編輯檔案](app-editor.md)。
