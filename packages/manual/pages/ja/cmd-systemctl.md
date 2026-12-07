---
title: systemctl
section: Command reference
order: 9
topics: systemctl
---
`systemctl` は、ゲームが扱う 2 つのサービス、`bird` と `systemd-networkd` を操作します。

```help systemctl
Usage: systemctl status|reload|restart UNIT
Units: bird, systemd-networkd
  status   service state and, for bird, the last lines of its log
  reload   apply the configuration (same as birdc configure or networkctl reload)
  restart  bird: start BIRD again, every protocol afresh; systemd-networkd: as reload
```

`reload` は、`birdc configure` や `networkctl reload` と同じく設定を適用します。`restart bird` は BIRD を止めて起動し直します。`bird.conf` を読み、すべてのプロトコルを新しく始め（止まっていたものも含み、BGP セッションはつなぎ直します）、`Shutting down`、`Shutdown completed`、`Started` を書きます（再設定の行は書きません）。`restart systemd-networkd` はすべてのリンクを適用し直し、`ip route` で追加した経路を捨てます。`reload-or-restart` は `reload`、`try-restart` は `restart` と同じです。`bird.conf` にエラーがあるとジョブは失敗し、BIRD は今の設定のまま動き続けます。メッセージは `systemctl status bird` か `birdc configure` で確認してください。ユニットの一覧やほかの動詞はサポートされていません。

```text
root@br1:~# systemctl status bird
root@br1:~# systemctl restart bird
root@br1:~# systemctl reload systemd-networkd
```
