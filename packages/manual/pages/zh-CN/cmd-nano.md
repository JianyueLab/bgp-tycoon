---
title: nano
section: Command reference
order: 3
topics: nano
---
`nano FILE` 用 GNU nano 打开路由器上的文件，nano 会占满你输入命令的终端标签页；退出 nano 后回到 shell。`editor` 也会运行 nano：它是 Debian 的默认编辑器。尚不存在的文件会在保存时创建，前提是其所在目录存在。按键用法参见[编辑文件](app-editor.md)。

```help nano
Usage: nano FILE
Edit FILE with nano, full-screen in this terminal. Save with Ctrl+O, exit with Ctrl+X.
```

```help editor
Usage: editor FILE
Edit FILE with Debian's default editor, nano. Save with Ctrl+O, exit with Ctrl+X.
```

只能指定一个文件。你无权修改的文件以只读方式打开。保存不会应用改动：之后要运行 `networkctl reload` 或 `birdc configure`。

```text
root@br1:~# nano /etc/bird/bird.conf
root@br1:~# editor /etc/systemd/network/30-eth3.network
```
