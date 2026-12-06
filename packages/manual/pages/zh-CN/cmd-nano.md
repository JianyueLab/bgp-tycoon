---
title: nano
section: Command reference
order: 3
topics: nano
---
`nano FILE` 用 GNU nano 打开路由器上的文件，在你输入命令的终端标签页中全屏显示；退出 nano 后回到 shell。`editor` 也会运行 nano：它是 Debian 的默认编辑器。尚不存在的文件会在保存时创建，只要其目录存在。不指定文件时，nano 从一个空缓冲区开始，保存时询问文件名。按键见 [编辑文件](app-editor.md)。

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

最多指定一个文件。不允许你修改的文件以只读方式打开。保存不会应用修改：之后请运行 `networkctl reload` 或 `birdc configure`。

```text
root@br1:~# nano /etc/bird/bird.conf
root@br1:~# nano -l +40 /etc/bird/bird.conf
root@br1:~# editor /etc/systemd/network/30-eth3.network
```
