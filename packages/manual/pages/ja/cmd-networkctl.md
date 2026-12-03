---
title: networkctl
section: Command reference
order: 8
topics: networkctl
---
`networkctl` は、systemd-networkd が管理するリンクを表示し、その設定を適用します。

```help networkctl
Usage: networkctl [list [IFACE...] | status [IFACE...] | reload]
  list     one line per link (the default)
  status   addresses, MTU, state and the .network file of each link
  reload   check and apply /etc/systemd/network/*.network
```

## 状態 {#states}

|OPERATIONAL|意味|
|---|---|
|`routable`|アップしており、キャリアとアドレスがある|
|`carrier`|アップしてキャリアはあるが、アドレスがない|
|`no-carrier`|アップしているがキャリアがない。ケーブル、光モジュール（optic）、対向側を確認してください|
|`off`|管理上ダウン、または管理対象外|

SETUP は、`.network` ファイルがインターフェースに一致すれば `configured`、一致しなければ `unmanaged` です。

## reload {#reload}

`networkctl reload` はすべてのファイルをチェックします。成功するとすぐに適用し、何も表示しません。失敗するとそれぞれの問題を表示し、以前の設定を維持します。`up`、`down`、`renew` などの動詞はサポートされていません。ファイルを変更してリロードしてください。[networkd](networkd.md) を参照してください。

```text
root@br1:~# networkctl
root@br1:~# networkctl status eth1
root@br1:~# networkctl reload
```
