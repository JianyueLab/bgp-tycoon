---
title: vi
section: Command reference
order: 3
topics: vi, vim
---
`vi FILE` 用 vim 打开路由器上的文件，在你输入命令的终端标签页中全屏显示；退出 vim 后回到 shell。尚不存在的文件会在保存时创建，只要其目录存在。不指定文件时，vim 从一个空缓冲区开始，`:w FILE` 为它命名。`vim` 是同一个命令。按键见 [编辑文件](app-editor.md)。

```help vi
Usage: vi [+LINE] [FILE]
Edit FILE with vim, full-screen in this terminal. Save with :w, quit with :q.
  +LINE  start on that line (+ alone: the last line)
```

```help vim
Usage: vim [+LINE] [FILE]
Edit FILE with vim, full-screen in this terminal. Save with :w, quit with :q.
```

最多指定一个文件。不允许你修改的文件以只读方式打开。保存不会应用修改：之后请运行 `networkctl reload` 或 `birdc configure`。

```text
root@br1:~# vi /etc/bird/bird.conf
root@br1:~# vi +12 /etc/systemd/network/30-eth3.network
```
