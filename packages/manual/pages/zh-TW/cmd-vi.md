---
title: vi
section: Command reference
order: 3
topics: vi, vim
---
`vi FILE` 用 vim 開啟路由器上的檔案，在你輸入指令的終端機分頁中全螢幕顯示；離開 vim 後回到 shell。尚不存在的檔案會在儲存時建立，只要其目錄存在。不指定檔案時，vim 從一個空緩衝區開始，`:w FILE` 為它命名。`vim` 是同一個指令。按鍵請參閱 [編輯檔案](app-editor.md)。

```help vi
Usage: vi [+LINE] [FILE]
Edit FILE with vim, full-screen in this terminal. Save with :w, quit with :q.
  +LINE  start on that line (+ alone: the last line)
```

```help vim
Usage: vim [+LINE] [FILE]
Edit FILE with vim, full-screen in this terminal. Save with :w, quit with :q.
```

最多指定一個檔案。不允許你修改的檔案以唯讀方式開啟。儲存不會套用修改：之後請執行 `networkctl reload` 或 `birdc configure`。

```text
root@br1:~# vi /etc/bird/bird.conf
root@br1:~# vi +12 /etc/systemd/network/30-eth3.network
```
