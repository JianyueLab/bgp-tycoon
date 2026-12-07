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
  restart  bird: start BIRD again, every protocol afresh; systemd-networkd: as reload
```

`reload` 套用設定，與 `birdc configure` 或 `networkctl reload` 相同。`restart bird` 停止並重新啟動 BIRD：讀取 `bird.conf`，重新啟動每個協定（包括被停掉的；BGP 工作階段重新連線），並記錄 `Shutting down`、`Shutdown completed` 與 `Started`，沒有重新設定的記錄行。`restart systemd-networkd` 重新套用每條鏈路，並丟棄用 `ip route` 新增的路由。`reload-or-restart` 等同 `reload`，`try-restart` 等同 `restart`。如果 `bird.conf` 有錯誤，工作會失敗，BIRD 繼續執行原本的設定；請用 `systemctl status bird` 或 `birdc configure` 查看訊息。不支援列出單元及其他動詞。

```text
root@br1:~# systemctl status bird
root@br1:~# systemctl restart bird
root@br1:~# systemctl reload systemd-networkd
```
