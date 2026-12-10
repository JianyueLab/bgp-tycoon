---
title: ssh
section: Command reference
order: 11
topics: ssh, workstation
---
`ssh` は自社の機器にログインします。[ターミナル](app-terminal.md) のタブでワークステーションから、またはルーターから別の機器へ使えます。

```help ssh
Usage: ssh [USER@]HOST
Log in to a device. HOST is its host name (br1.ald1), short name (br1) or id.
```

ワークステーションの `help` と `ls` で機器の一覧が見られます。ルーターで `ssh` を実行すると、本物の ssh と同じように、いまのセッションの中で別の機器のセッションが開き、タブのタイトルも変わります。そこで `exit` すると元のルーターに戻り、同じ行で `ssh` の後に入力したコマンドがそのとき実行されます。自社の機器でない名前を指定すると `ssh: Could not resolve hostname x: Name or service not known` になります。ネットワークがその機器に届くかどうかはゲームでは確かめません。ssh のオプションとリモートコマンドには対応していません。

```text
root@br1:~# ssh br2
root@br2:~# exit
logout
Connection to br2.ald1 closed.
root@br1:~#
```
