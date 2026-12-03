---
title: systemctl
section: Command reference
order: 9
topics: systemctl
---
`systemctl` 控制游戏建模的两个服务：`bird` 和 `systemd-networkd`。

```help systemctl
Usage: systemctl status|reload|restart UNIT
Units: bird, systemd-networkd
  status   service state and, for bird, the last lines of its log
  reload   apply the configuration (same as birdc configure or networkctl reload)
```

`restart`、`reload-or-restart` 和 `try-restart` 与 `reload` 效果相同。如果 `bird.conf` 有错误，任务会失败；运行 `systemctl status bird` 或 `birdc configure` 查看错误信息。不支持列出 unit 和其他子命令。

```text
root@br1:~# systemctl status bird
root@br1:~# systemctl reload systemd-networkd
```
