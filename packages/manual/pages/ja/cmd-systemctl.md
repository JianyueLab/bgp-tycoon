---
title: systemctl
section: Command reference
order: 9
topics: systemctl
---
`systemctl` は、ゲームがモデル化している 2 つのサービス、`bird` と `systemd-networkd` を制御します。

```help systemctl
Usage: systemctl status|reload|restart UNIT
Units: bird, systemd-networkd
  status   service state and, for bird, the last lines of its log
  reload   apply the configuration (same as birdc configure or networkctl reload)
```

`restart`、`reload-or-restart`、`try-restart` は `reload` と同じです。`bird.conf` にエラーがあるとジョブは失敗します。メッセージを確認するには `systemctl status bird` または `birdc configure` を実行してください。ユニットの一覧表示やほかの動詞はサポートされていません。

```text
root@br1:~# systemctl status bird
root@br1:~# systemctl reload systemd-networkd
```
