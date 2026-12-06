---
title: ssh
section: Command reference
order: 11
topics: ssh, workstation
---
`ssh` 登录到你的某台设备：可以在 [终端](app-terminal.md) 标签页中从工作站登录，也可以从一台路由器登录到另一台设备。

```help ssh
Usage: ssh [USER@]HOST
Log in to a device. HOST is its host name (br1.ald1), short name (br1) or id.
```

工作站上的 `help` 和 `ls` 会列出你的设备。在路由器上，`ssh` 会像真实的 ssh 一样，在当前会话里打开另一台设备的会话，标签页标题也随之改变。在那里 `exit` 会回到你来的路由器，同一行中 `ssh` 之后输入的内容这时才运行。不是你的设备的名字会得到 `ssh: Could not resolve hostname x: Name or service not known`。游戏不检查网络能否到达该设备；不支持 ssh 选项和远程命令。

```text
root@br1:~# ssh br2
root@br2:~# exit
logout
Connection to br2.ald1 closed.
root@br1:~#
```
