---
title: vi
section: Command reference
order: 3
topics: vi, vim
---
`vi FILE` 用 vim 打开路由器上的文件，vim 会占满你输入命令的终端标签页；退出 vim 后回到 shell。尚不存在的文件会在保存时创建，前提是其所在目录存在。`vim` 是同一个命令。按键用法参见[编辑文件](app-editor.md)。

```help vi
Usage: vi FILE
Edit FILE with vim, full-screen in this terminal. Save with :w, quit with :q.
```

```help vim
Usage: vim FILE
Edit FILE with vim, full-screen in this terminal. Save with :w, quit with :q.
```

只能指定一个文件。你无权修改的文件以只读方式打开。保存不会应用改动：之后要运行 `networkctl reload` 或 `birdc configure`。

```text
root@br1:~# vi /etc/bird/bird.conf
root@br1:~# vi /etc/systemd/network/30-eth3.network
```
