---
title: ip
section: Command reference
order: 4
topics: ip, iproute2
---
`ip` は、インターフェース、アドレス、カーネルのルーティングテーブルを表示します。ゲームでは表示専用で、設定は networkd のファイルと `bird.conf` にあります。

```help ip
Usage: ip [-4|-6] [-brief] { addr | link | route } [show [dev IFACE]]
Show interfaces, addresses or routes.
  -4, -6    one address family (route shows IPv4 unless -6)
  -brief    one line per interface
Changes (add, del, set, ...) are not supported; edit the configuration files.
```

オブジェクト名は省略できます: `ip a`、`ip r`、`ip -br l`。

## ip link {#ip-link}

各インターフェースのフラグ、MTU、状態、MAC アドレスを表示します。フラグからリンクの様子がわかります。

|フラグ|意味|
|---|---|
|`UP,LOWER_UP`|管理上アップで、リンクにキャリアがある|
|`NO-CARRIER,…,UP`|管理上アップだがキャリアがない。ケーブルや光モジュール（optic）がないなどの物理的な問題|
|`UP` なし|管理上ダウン（`ActivationPolicy=down`）、または networkd で設定されていない|

## ip addr {#ip-addr}

各インターフェースのアドレスを表示します。キャリアのあるインターフェースには、IPv6 のリンクローカルアドレス（`fe80::…`、scope link）も付きます。

## ip route {#ip-route}

ルーターが転送に使う経路を表示します。直結ネットワーク（`proto kernel`）と BIRD の最適経路（`proto bird`）で、blackhole 経路と unreachable 経路も含みます。

```text
root@br1:~# ip -br addr
root@br1:~# ip link show dev eth1
root@br1:~# ip route
root@br1:~# ip -6 route
```
