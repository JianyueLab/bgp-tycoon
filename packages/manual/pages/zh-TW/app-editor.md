---
title: 編輯檔案
section: Apps
order: 2
topics: editor
---
路由器上附有 Debian 13 伺服器的兩個編輯器：vim 9.1 和 GNU nano 8。在路由器 shell 中輸入 `vi <file>` 或 `vim <file>`，或在 [vendor-x](vx-cli.md) 路由器上輸入 `file edit <file>`，會執行 vim；`nano <file>` 和 `editor <file>`（Debian 的預設編輯器）執行 nano。不指定檔案時，兩者都從一個空緩衝區開始，儲存時再詢問檔名。`vim +42 <file>` 從第 42 行開始（`vim + <file>` 從最後一行開始）；`nano +42,5 <file>` 從第 42 行第 5 欄開始；`nano -l` 顯示行號。編輯器在你輸入指令的那個 [終端機](app-terminal.md) 分頁裡執行，像真正的伺服器上一樣直接繪製在終端機中。離開後，分頁回到 shell，畫面保持原樣，提示字元等待下一個指令。開啟檔案期間，其他分頁和視窗照常可用。

儲存會把檔案寫到路由器上，但不會套用它：修改 networkd 檔案後執行 `networkctl reload`，修改 `bird.conf` 後執行 `birdc configure`。不允許你修改的檔案以唯讀方式開啟。另存新檔或讀入其他檔案時輸入的檔名，相對於啟動編輯器時 shell 所在的目錄。如果另一個編輯器儲存了你正開啟的檔案，你下次儲存時會先收到警告：nano 顯示 `File was modified since you opened it`，vim 顯示 `WARNING: The file has been changed since reading it!!!`。

## vim {#vim}

vim 啟動後處於一般模式，按鍵就是指令。`i` 在游標前開始輸入，`a` 在游標後，`o` 在新的一行；Esc 回到一般模式。最底行在輸入時顯示 `-- INSERT --`，也會顯示 `"bird.conf" 42L, 1024B written` 之類的訊息，右側顯示游標位置（行、欄）和你在檔案中的位置。vim 使用 Debian 的預設設定：開啟語法醒目提示，不顯示行號（輸入 `:set nu` 顯示，`:set nonu` 隱藏）。

|按鍵|功能|
|---|---|
|`h` `j` `k` `l` 或方向鍵|往左、下、上、右移動。|
|`w` `b` `e`，`0` `^` `$`|下一個字、上一個字、字尾；行首、第一個非空白字元、行尾。|
|`gg`、`G`、`:42`|第一行、最後一行、第 42 行。|
|`x`、`dd`、`dw`、`D`|刪除一個字元、一行、一個字、行的其餘部分。|
|`cw`、`cc`、`r`|修改一個字、修改一行、取代一個字元。|
|`yy`、`p`、`P`|複製一行；貼到游標之後或之前。|
|`u`、Ctrl+R、`.`|復原、重做、重複上一次修改。|
|`v`、`V`|以字元或以行選取，再用 `d`、`y`、`c`、`>` 或 `<`。|
|Ctrl+V|選取一個欄區塊。`d`、`y`、`c` 和 `r` 作用於該區塊，`I` 在每行的區塊前插入，`A` 在區塊後附加，`$` 延伸到每行行尾，`o` 和 `O` 移到另一個角；`p` 把區塊以區塊貼回。|
|`qa` … `q`、`@a`、`@@`|把按鍵錄到暫存器 `a`，播放（`3@a` 播放三次），再播放一次上一個。|
|Ctrl+A、Ctrl+X|把游標處或其後的數字加一、減一（`5` Ctrl+A 加五）；在視覺模式下作用於每個選取的行。|
|Ctrl+O、Ctrl+I 或 Tab|回到跳躍（`G`、`gg`、搜尋、`n`、`%`、`:42`、標記）之前的位置，再前進；`''` 回到上一個位置。|
|`/text`、`n`、`N`|往後搜尋、下一個相符、上一個相符（`?text` 往前搜尋）。|
|`:%s/old/new/g`|把檔案中所有的 `old` 換成 `new`。|
|Ctrl+G|顯示檔名、狀態以及目前在檔案中的位置。|

指令可以帶次數：`3dd` 刪除三行，`5j` 往下移動五行。

|指令|功能|
|---|---|
|`:w`|儲存。|
|`:q`|離開。有未儲存的修改時 vim 會拒絕：`E37: No write since last change (add ! to override)`。|
|`:wq`、`:x` 或 `ZZ`|儲存並離開（`:x` 和 `ZZ` 只在有修改時儲存）。|
|`:q!` 或 `ZQ`|不儲存離開。|
|`:e!`|捨棄修改，重新載入檔案。|
|`:w FILE`、`:r FILE`|以 FILE 為名儲存一份副本（已存在的檔案需要 `:w!`）；把 FILE 讀入到游標下方。|
|`:g/pat/cmd`、`:v/pat/cmd`|對每個相符的行（`:v`：不相符的行）執行指令（`d`、`s/a/b/`、`normal A;`、`m0`、`t$`、`p`）。|
|`:m ADDR`、`:t ADDR`|把行移動或複製到第 ADDR 行下方（`0` 表示第一行之上）：`:5,8m0`、`:t.`。|
|`:sort`、`:sort n`、`:sort u`、`:sort!`|對整個檔案或 `:3,9sort` 這樣的範圍排序：依數字、去除重複、反向。|
|`:normal KEYS`|在範圍內的每一行輸入一般模式按鍵：`:%norm A;` 在每行結尾加上 `;`。|
|`:set ft=bird`|以 `bird`、`networkd`、`vx`、`sh` 或 `text` 醒目提示；`:set ft?` 顯示目前設定。|

這些指令都可以用一次 `u` 復原。修改唯讀檔案會警告 `W10: Warning: Changing a readonly file`，`:w` 會以 `E45: 'readonly' option is set (add ! to override)` 拒絕。

## nano {#nano}

nano 在頂端顯示檔名，在底部顯示指令；`^` 代表 Ctrl，`M-` 代表 Alt。直接輸入即可插入文字；方向鍵移動游標。

|按鍵|功能|
|---|---|
|Ctrl+O 或 F3|寫入檔案：按 Enter 確認檔名（輸入另一個名稱則以該名稱另存），nano 會提示 `[ Wrote 42 lines ]`。|
|Ctrl+X 或 F2|離開。有未儲存的修改時 nano 會詢問 `Save modified buffer?`：`Y` 儲存，`N` 捨棄，Ctrl+C 取消。|
|Ctrl+F 或 F6|往後搜尋（Ctrl+B 往前；Alt+F 和 Alt+B 尋找下一個和上一個相符）。|
|Ctrl+R|把另一個檔案讀入到游標處。|
|Ctrl+K、Ctrl+U|剪下目前這一行、貼上。|
|Alt+U、Alt+E|復原、重做。|
|Alt+Y|開關語法上色。|
|Alt+N|行號（`nano -l` 啟動時就顯示）。|
|Alt+S|軟換行：長行在下面幾行繼續顯示。|
|Alt+M|滑鼠支援：點一下即可把游標移到該處。|
|Ctrl+G 或 F1|說明。|

## 離開編輯器按鈕 {#exit-button}

瀏覽器會自己佔用一些按鍵（Ctrl+W、Ctrl+T 和 Ctrl+N，有些系統上還有 Ctrl+Q），這些按鍵到不了編輯器：在 nano 中用 Ctrl+F 或 F6 搜尋，在 shell 中用 Alt+Backspace 刪除字詞。編輯器執行時，終端機的分頁列會顯示 **離開編輯器** 按鈕。沒有未儲存的修改時，它會立刻離開編輯器。有未儲存的修改時，會先詢問：**儲存並離開**、**不儲存直接離開** 或 **取消**。唯讀檔案會直接關閉。

## 高亮 {#highlighting}

vim 和 nano 會把 `/etc/bird` 下的檔案以 BIRD 設定醒目提示，把 `.network` 檔案以 systemd 單元醒目提示，把 vendor-x 路由器上的檔案（位於 `/var/tmp`，或以 `.set` 結尾）以 vendor-x 設定醒目提示，把 `.sh` 檔案以 shell 指令稿醒目提示——vim 使用其預設配色的顏色，nano 使用它自己的顏色。其他檔案為純文字。vim 的 `:set ft=` 和 nano 的 Alt+Y 可以變更。
