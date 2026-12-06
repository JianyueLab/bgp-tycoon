---
title: nano
section: Command reference
order: 3
topics: nano
---
`nano FILE` 用 GNU nano 開啟路由器上的檔案，在你輸入指令的終端機分頁中全螢幕顯示；離開 nano 後回到 shell。`editor` 也會執行 nano：它是 Debian 的預設編輯器。尚不存在的檔案會在儲存時建立，只要其目錄存在。不指定檔案時，nano 從一個空緩衝區開始，儲存時詢問檔名。按鍵請參閱 [編輯檔案](app-editor.md)。

```help nano
Usage: nano [-l] [+LINE[,COLUMN]] [FILE]
Edit FILE with nano, full-screen in this terminal. Save with Ctrl+O, exit with Ctrl+X.
  -l              show line numbers
  +LINE[,COLUMN]  start at that line and column
```

```help editor
Usage: editor [-l] [+LINE[,COLUMN]] [FILE]
Edit FILE with Debian's default editor, nano. Save with Ctrl+O, exit with Ctrl+X.
```

最多指定一個檔案。不允許你修改的檔案以唯讀方式開啟。儲存不會套用修改：之後請執行 `networkctl reload` 或 `birdc configure`。

```text
root@br1:~# nano /etc/bird/bird.conf
root@br1:~# nano -l +40 /etc/bird/bird.conf
root@br1:~# editor /etc/systemd/network/30-eth3.network
```
