---
title: vi
section: Command reference
order: 3
topics: vi, vim
---
`vi FILE` 在[编辑器](app-editor.md)中打开路由器上的文件。尚不存在的文件会在保存时创建，前提是其所在目录存在。`vim` 是同一个命令。

```help vi
Usage: vi FILE
Edit FILE in the Editor window. Save with Ctrl+S or :w.
```

```help vim
Usage: vim FILE
Edit FILE in the Editor window. Save with Ctrl+S or :w.
```

只能指定一个文件。你无权修改的文件以只读方式打开。保存不会应用改动：之后要运行 `networkctl reload` 或 `birdc configure`。

```text
root@br1:~# vi /etc/bird/bird.conf
root@br1:~# vi /etc/systemd/network/30-eth3.network
```
