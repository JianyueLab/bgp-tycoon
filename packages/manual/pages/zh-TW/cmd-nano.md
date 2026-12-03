---
title: nano
section: Command reference
order: 3
topics: nano
---
`nano FILE` 會用 GNU nano 開啟路由器上的檔案，nano 會佔滿你輸入指令的終端機分頁；離開 nano 後會回到 shell。`editor` 也會執行 nano：它是 Debian 的預設編輯器。尚不存在的檔案會在儲存時建立，前提是其目錄存在。按鍵用法請參閱[編輯檔案](app-editor.md)。

```help nano
Usage: nano FILE
Edit FILE with nano, full-screen in this terminal. Save with Ctrl+O, exit with Ctrl+X.
```

```help editor
Usage: editor FILE
Edit FILE with Debian's default editor, nano. Save with Ctrl+O, exit with Ctrl+X.
```

請只指定一個檔案。你無權修改的檔案會以唯讀方式開啟。儲存並不會套用變更：之後請執行 `networkctl reload` 或 `birdc configure`。

```text
root@br1:~# nano /etc/bird/bird.conf
root@br1:~# editor /etc/systemd/network/30-eth3.network
```
