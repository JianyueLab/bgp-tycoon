---
title: vi
section: Command reference
order: 3
topics: vi, vim
---
`vi FILE` 會在[編輯器](app-editor.md)中開啟路由器上的檔案，編輯器會佔滿你輸入指令的終端機分頁；離開編輯器後會回到 shell。尚不存在的檔案會在儲存時建立，前提是其目錄存在。`vim` 是同一個指令。

```help vi
Usage: vi FILE
Edit FILE full-screen in this terminal. Save with :w or Ctrl+S, quit with :q.
```

```help vim
Usage: vim FILE
Edit FILE full-screen in this terminal. Save with :w or Ctrl+S, quit with :q.
```

請只指定一個檔案。你無權修改的檔案會以唯讀方式開啟。儲存並不會套用變更：之後請執行 `networkctl reload` 或 `birdc configure`。

```text
root@br1:~# vi /etc/bird/bird.conf
root@br1:~# vi /etc/systemd/network/30-eth3.network
```
