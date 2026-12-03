---
title: ファイル操作コマンド
section: Command reference
order: 3
topics: files, touch, mkdir, rmdir, rm, cp, mv
---
これらのコマンドは、ルーター上のファイルやディレクトリを作成・コピー・移動・削除します。メッセージは GNU coreutils と同じです。ファイルの内容を書くには [vi](cmd-vi.md) を使います。

`/run`（最後に適用した設定）と `/var/log` はシステムのものです。これらを変更しようとする操作はすべて `Read-only file system` で失敗します。システムディレクトリ（`/etc`、`/etc/bird`、`/etc/systemd/network`、`/root` など）は常に存在し、`rm -r` を実行しても中身が空になるだけです。

よくある使い方の 1 つは、networkd が無視するファイルの名前を変えることです。systemd-networkd は名前が `.network` で終わるファイルしか読みません。

```text
root@r1:~# mv /etc/systemd/network/upstream-a.conf /etc/systemd/network/20-upstream-a.network
root@r1:~# networkctl reload
```

もう 1 つは、`bird.conf` を、そこからインクルードする複数のファイルに分けることです（[include](bird-overview.md#include) を参照）。

```text
root@r1:~# mkdir /etc/bird/peers
root@r1:~# vi /etc/bird/peers/upstream-a.conf
```

```help touch
Usage: touch [-c] FILE...
Create each FILE that does not exist, empty.
  -c  do not create any files
```

```help mkdir
Usage: mkdir [-p] DIRECTORY...
Create directories.
  -p  create parent directories as needed; no error if the directory exists
```

```help rmdir
Usage: rmdir DIRECTORY...
Remove empty directories.
```

```help rm
Usage: rm [-r] [-f] FILE...
Remove files. A directory needs -r.
  -r, -R  remove directories and their contents
  -f      ignore files that do not exist
```

```help cp
Usage: cp [-r] SOURCE DEST
  or:  cp [-r] SOURCE... DIRECTORY
Copy SOURCE to DEST, or each SOURCE into DIRECTORY.
  -r, -R  copy directories and their contents
```

```help mv
Usage: mv [-f] SOURCE DEST
  or:  mv [-f] SOURCE... DIRECTORY
Rename SOURCE to DEST, or move each SOURCE into DIRECTORY.
  -f  accepted; mv never asks before replacing a file
```
