---
title: ファイル操作コマンド
section: Command reference
order: 3
topics: files, touch, mkdir, rmdir, rm, cp, mv, diff, find
---
これらのコマンドは、ルーター上のファイルやディレクトリを作成・コピー・移動・削除します。メッセージは GNU coreutils と同じです。ファイルの内容を書くには [vi](cmd-vi.md)、[nano](cmd-nano.md)、または `echo … > file` のようなリダイレクトを使います（[シェルの基本](cmd-shell.md#redirection) を参照）。

`/run`（最後に適用した設定）と `/var/log` はシステムのものです。これらを変更しようとする操作はすべて `Read-only file system` で失敗します。システムディレクトリ（`/etc`、`/etc/bird`、`/etc/systemd/network`、`/root` など）は常に存在し、`rm -r` を実行しても中身が空になるだけです。

よくある使い方の 1 つは、networkd が無視するファイルの名前を変えることです。systemd-networkd は名前が `.network` で終わるファイルしか読みません。

```text
root@br1:~# mv /etc/systemd/network/bit.conf /etc/systemd/network/20-bit.network
root@br1:~# networkctl reload
```

もう 1 つは、`bird.conf` を、そこからインクルードする複数のファイルに分けることです（[include](bird-overview.md#include) を参照）。

```text
root@br1:~# mkdir /etc/bird/peers
root@br1:~# vi /etc/bird/peers/bit.conf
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
Usage: rm [-r] [-f] [-i] FILE...
Remove files. A directory needs -r.
  -r, -R  remove directories and their contents
  -f      ignore files that do not exist
  -i      ask before each removal (not supported yet)
```

```help cp
Usage: cp [-r] [-a] [-p] [-i] SOURCE DEST
  or:  cp [-r] [-a] [-p] [-i] SOURCE... DIRECTORY
Copy SOURCE to DEST, or each SOURCE into DIRECTORY.
  -r, -R  copy directories and their contents
  -a      same as -r (every file has the same owner and time)
  -p      accepted
  -i      ask before replacing a file (not supported yet)
```

```help mv
Usage: mv [-f] [-n] [-i] SOURCE DEST
  or:  mv [-f] [-n] [-i] SOURCE... DIRECTORY
Rename SOURCE to DEST, or move each SOURCE into DIRECTORY.
  -f  replace without asking (the default)
  -n  never replace an existing file
  -i  ask before replacing a file (not supported yet)
```

## ファイルの検索 {#finding-files}

`find` はディレクトリをたどり、すべてのテストに合格したパスを、指定されたパスの形のまま表示します。

```help find
Usage: find [PATH]... [-name GLOB] [-iname GLOB] [-type f|d] [-maxdepth N] [-mindepth N]
Print the files and directories below each PATH (default .) that match every test.
```

```text
root@br1:~# find /etc -name '*.network'
root@br1:~# find /etc/bird -type f
```

## ファイルの比較 {#comparing-files}

`diff` は 2 つのファイルを行ごとに比較し、GNU diff と同じ形式で出力します。`-u` を付けると、変更箇所の前後 3 行を含む unified 形式になります。バックアップと比べて何が変わったかを確かめるのに最も手早い方法です。

```text
root@br1:~# diff -u /etc/bird/bird.conf.bak /etc/bird/bird.conf
```

```help diff
Usage: diff [-u] FILE1 FILE2
Compare FILE1 and FILE2 line by line. Exit status 0 if they are the same, 1 if they differ, 2 on trouble.
  -u  unified format, with 3 lines of context
```
