---
title: ssh
section: Command reference
order: 11
topics: ssh, workstation
---
`ssh` 登入你的某台設備：可以在 [終端機](app-terminal.md) 分頁中從工作站登入，也可以從一台路由器登入另一台設備。

```help ssh
Usage: ssh [USER@]HOST
Log in to a device. HOST is its host name (br1.ald1), short name (br1) or id.
```

工作站上的 `help` 和 `ls` 會列出你的設備。在路由器上，`ssh` 會像真正的 ssh 一樣，在目前的工作階段裡開啟另一台設備的工作階段，分頁標題也會跟著改變。在那裡 `exit` 會回到你來的路由器，同一行中 `ssh` 之後輸入的內容這時才執行。不是你的設備的名稱會得到 `ssh: Could not resolve hostname x: Name or service not known`。遊戲不檢查網路能否到達該設備；不支援 ssh 選項和遠端指令。

```text
root@br1:~# ssh br2
root@br2:~# exit
logout
Connection to br2.ald1 closed.
root@br1:~#
```
