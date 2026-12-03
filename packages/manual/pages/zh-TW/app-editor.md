---
title: 編輯器
section: Apps
order: 2
topics: editor
---
在路由器 shell 中執行 `vi <file>` 或 `vim <file>`，或在 [vendor-x](vx-cli.md) 路由器上執行 `file edit <file>` 時，就會開啟編輯器。它編輯的是那台路由器上的檔案。

## 儲存 {#saving}

點選 **儲存**，或按 Ctrl+S（Mac 上為 Cmd+S）。儲存會把檔案寫到路由器上，但不會套用：修改 networkd 檔案後請執行 `networkctl reload`，修改 `bird.conf` 後請執行 `birdc configure`。

狀態列會顯示檔案類型（例如 `BIRD`）、有未儲存的變更時顯示 **已修改**，無法修改的檔案則顯示 **唯讀**。

## 語法標示 {#highlighting}

`/etc/bird` 下的檔案以 BIRD 設定標示。`.network` 檔案以 INI 風格的 networkd 檔案標示。vendor-x 路由器上的檔案（位於 `/var/tmp`，或任何以 `.set` 結尾的檔案）以 vendor-x 設定標示：指令、陳述式、介面名稱和位址。其他檔案則是純文字。

## 縮排 {#indentation}

Tab 會在游標處插入兩個空格，這也是本手冊所有範例使用的縮排。選取多行時，Tab 會將它們全部縮排，Shift+Tab 則減少一層縮排。若要把鍵盤焦點移出編輯器，請先按 Esc 再按 Tab。

## Vim 模式 {#vim-mode}

勾選 **Vim** 即可使用 Vim 按鍵。在 Vim 模式中：

- `:w` 儲存，
- `:q` 關閉，有未儲存的變更時會拒絕，
- `:wq` 儲存並關閉，
- `:q!` 不儲存直接關閉。

## 差異比較 {#diff}

勾選 **與已儲存版本比較**，即可在儲存前比較你的變更與已儲存的檔案。
