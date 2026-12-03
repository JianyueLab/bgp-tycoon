---
title: ip
section: Command reference
order: 4
topics: ip, iproute2
---
`ip` は、インターフェース、アドレス、カーネルのルーティングテーブルを表示します。ゲームでは表示専用で、設定は networkd のファイルと `bird.conf` にあります。

```help ip
Usage: ip [-4|-6] [-brief] [-s] { addr | link | route } [show [dev IFACE]]
       ip route get ADDRESS [from ADDRESS]
Show interfaces, addresses or routes; route get shows the route one address takes.
  -4, -6    one address family (route shows IPv4 unless -6)
  -brief    one line per interface
  -s        packet and byte counters per interface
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

## ip route get {#ip-route-get}

`ip route get ADDRESS` は、あるアドレスがどの経路を使うかをカーネルに尋ねます。ネクストホップ（`via`）、インターフェース（`dev`）、ルーターが送信に使う送信元アドレス（`src`）が表示されます。`local` はルーター自身のアドレス、`Network is unreachable` はそのアドレスを含む経路がないことを意味します。`from ADDRESS` を付けると送信元アドレスを指定できます。

```text
root@br1:~# ip route get 212.103.28.48
root@br1:~# ip -6 route get 2a00:9e8:11c::30
```

## ip -s link {#ip-s-link}

`-s` を付けると、各インターフェースの下にパケット数とバイト数のカウンターが表示されます（`ip -s link` のみ。`ip -s addr` には表示されません）。設定済みのインターフェースはトラフィックを通しており、キャリアを失ってもカウンターは残ります。UP なのにキャリアのないポートは送信側で `carrier` エラーを数え、それ以上は何も受信しません。DCIM がそのポートに表示する光断（LOS）と同じ状態です。受光レベルが光モジュールの感度ぎりぎりのポートは、受信側で `errors` を数えます。壊れたフレームが届いているということです。

```text
root@br1:~# ip -s link show dev eth1
```
