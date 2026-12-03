---
title: systemctl
section: Command reference
order: 9
topics: systemctl
---
`systemctl` 控制遊戲模擬的兩個服務：`bird` 和 `systemd-networkd`。

```help systemctl
Usage: systemctl status|reload|restart UNIT
Units: bird, systemd-networkd
  status   service state and, for bird, the last lines of its log
  reload   apply the configuration (same as birdc configure or networkctl reload)
```

`restart`、`reload-or-restart` 和 `try-restart` 的效果與 `reload` 相同。若 `bird.conf` 有錯誤，工作會失敗；執行 `systemctl status bird` 或 `birdc configure` 查看訊息。不支援列出 unit 及其他動詞。

```text
root@br1:~# systemctl status bird
root@br1:~# systemctl reload systemd-networkd
```
