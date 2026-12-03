---
title: vi
section: Command reference
order: 3
topics: vi, vim
---
`vi FILE` 會在[編輯器](app-editor.md)中開啟路由器上的檔案。尚不存在的檔案會在儲存時建立，前提是其目錄存在。`vim` 是同一個指令。

```help vi
Usage: vi FILE
Edit FILE in the Editor window. Save with Ctrl+S or :w.
```

```help vim
Usage: vim FILE
Edit FILE in the Editor window. Save with Ctrl+S or :w.
```

請只指定一個檔案。你無權修改的檔案會以唯讀方式開啟。儲存並不會套用變更：之後請執行 `networkctl reload` 或 `birdc configure`。

```text
root@br1:~# vi /etc/bird/bird.conf
root@br1:~# vi /etc/systemd/network/30-eth3.network
```
