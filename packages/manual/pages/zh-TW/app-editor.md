---
title: 編輯檔案
section: Apps
order: 2
topics: editor
---
路由器上裝著 Debian 13 伺服器內建的兩個編輯器：vim 9.1 和 GNU nano 8。在路由器 shell 中執行 `vi <file>` 或 `vim <file>`，或在 [vendor-x](vx-cli.md) 路由器上執行 `file edit <file>`，會啟動 vim；執行 `nano <file>` 或 `editor <file>`（Debian 的預設編輯器）會啟動 nano。編輯器在你輸入指令的那個[終端機](app-terminal.md)分頁裡執行，像在真實伺服器上一樣直接繪製在終端機裡：只用鍵盤，不用滑鼠。離開後分頁回到 shell，畫面維持原樣，提示字元等待下一個指令。開啟檔案期間，其他分頁和視窗照常可用。

儲存會把檔案寫到路由器上，但不會套用它：修改 networkd 檔案後執行 `networkctl reload`，修改 `bird.conf` 後執行 `birdc configure`。沒有權限修改的檔案會以唯讀方式開啟。

## vim {#vim}

vim 啟動時處於一般模式，按鍵都是指令。`i` 在游標前開始輸入，`a` 在游標後開始輸入，`o` 在新的一行開始輸入；按 Esc 回到一般模式。最底行在輸入時顯示 `-- INSERT --`，也會顯示 `"bird.conf" 42L, 1024B written` 這類訊息，右側顯示游標位置（行、欄）和在檔案中的位置。vim 使用 Debian 的預設設定：語法高亮開啟，不顯示行號（輸入 `:set nu` 顯示，`:set nonu` 隱藏）。

|按鍵|作用|
|---|---|
|`h` `j` `k` `l` 或方向鍵|向左、下、上、右移動。|
|`w` `b` `e`，`0` `^` `$`|下一個字、上一個字、字尾；行首、第一個非空白字元、行尾。|
|`gg`、`G`、`:42`|第一行、最後一行、第 42 行。|
|`x`、`dd`、`dw`、`D`|刪除一個字元、一行、一個字、行的其餘部分。|
|`cw`、`cc`、`r`|修改一個字、修改一行、取代一個字元。|
|`yy`、`p`、`P`|複製一行；貼到游標之後或之前。|
|`u`、Ctrl+R、`.`|復原、重做、重複上一次修改。|
|`v`、`V`|以字元或以行選取，然後用 `d`、`y`、`c`、`>` 或 `<`。|
|`/text`、`n`、`N`|向前搜尋、下一個符合、上一個符合（`?text` 向後搜尋）。|
|`:%s/old/new/g`|把檔案中所有的 `old` 取代成 `new`。|
|Ctrl+G|顯示檔名、狀態以及目前在檔案中的位置。|

指令可以帶次數：`3dd` 刪除三行，`5j` 向下移動五行。

|指令|作用|
|---|---|
|`:w`|儲存。|
|`:q`|離開。有未儲存的修改時 vim 會拒絕：`E37: No write since last change (add ! to override)`。|
|`:wq`、`:x` 或 `ZZ`|儲存並離開（`:x` 和 `ZZ` 只在有修改時儲存）。|
|`:q!` 或 `ZQ`|不儲存直接離開。|
|`:e!`|放棄修改，重新載入檔案。|

修改唯讀檔案時會警告 `W10: Warning: Changing a readonly file`，`:w` 會以 `E45: 'readonly' option is set (add ! to override)` 拒絕。

## nano {#nano}

nano 在頂端顯示檔名，在底部顯示指令；`^` 表示 Ctrl，`M-` 表示 Alt。直接打字即可輸入文字，方向鍵移動游標。

|按鍵|作用|
|---|---|
|Ctrl+O 或 F3|寫入檔案：按 Enter 確認檔名，nano 會顯示 `[ Wrote 42 lines ]`。|
|Ctrl+X 或 F2|離開。有未儲存的修改時 nano 會詢問 `Save modified buffer?`：`Y` 儲存，`N` 放棄，Ctrl+C 取消。|
|Ctrl+F 或 F6|向前搜尋（Ctrl+B 向後；Alt+F 和 Alt+B 尋找下一個和上一個符合）。|
|Ctrl+K、Ctrl+U|剪下目前這一行、貼上。|
|Alt+U、Alt+E|復原、重做。|
|Ctrl+G 或 F1|說明。|

## 離開編輯器按鈕 {#exit-button}

瀏覽器會自己佔用一些按鍵（Ctrl+W、Ctrl+T 和 Ctrl+N，有些系統上還有 Ctrl+Q），這些按鍵到不了編輯器。編輯器執行時，終端機的分頁列上會顯示 **離開編輯器** 按鈕。沒有未儲存的修改時會直接離開；有修改時會先詢問：**儲存並離開**、**不儲存直接離開** 或 **取消**。唯讀檔案會直接關閉。

## 高亮 {#highlighting}

vim 會以預設配色的顏色高亮檔案：`/etc/bird` 下的檔案依 BIRD 設定，`.network` 檔案依 systemd 單元，vendor-x 路由器上的檔案（位於 `/var/tmp`，或以 `.set` 結尾）依 vendor-x 設定，`.sh` 檔案依 shell 指令稿。其他檔案是純文字。Debian 內建的 nano 不做任何高亮。
