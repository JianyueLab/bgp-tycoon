---
title: systemctl
section: Command reference
order: 9
topics: systemctl
---
`systemctl` 控制游戏模拟的两个服务：`bird` 和 `systemd-networkd`。

```help systemctl
Usage: systemctl status|reload|restart UNIT
Units: bird, systemd-networkd
  status   service state and, for bird, the last lines of its log
  reload   apply the configuration (same as birdc configure or networkctl reload)
  restart  bird: start BIRD again, every protocol afresh; systemd-networkd: as reload
```

`reload` 应用配置，与 `birdc configure` 或 `networkctl reload` 相同。`restart bird` 停止并重新启动 BIRD：读取 `bird.conf`，重新启动每个协议（包括被停掉的；BGP 会话重新连接），并记录 `Shutting down`、`Shutdown completed` 和 `Started`，没有重新配置的日志行。`restart systemd-networkd` 重新应用每条链路，并丢弃用 `ip route` 添加的路由。`reload-or-restart` 等同于 `reload`，`try-restart` 等同于 `restart`。如果 `bird.conf` 有错误，任务失败，BIRD 继续运行原来的配置；用 `systemctl status bird` 或 `birdc configure` 查看错误信息。不支持列出单元及其他动词。

```text
root@br1:~# systemctl status bird
root@br1:~# systemctl restart bird
root@br1:~# systemctl reload systemd-networkd
```
