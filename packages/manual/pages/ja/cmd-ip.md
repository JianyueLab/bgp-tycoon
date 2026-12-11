---
title: ip
section: Command reference
order: 4
topics: ip, iproute2
---
`ip` は、インターフェース、アドレス、カーネルのルーティングテーブルを表示し、経路を手で追加・削除します。インターフェースとアドレスは表示だけで、設定は networkd のファイルにあります。

```help ip
Usage: ip [-4|-6] [-brief] [-s] { addr | link } [show [dev IFACE]]
       ip [-4|-6] route [show] [SELECTOR]
       ip route get ADDRESS [from ADDRESS]
       ip route { add | del | replace } PREFIX [via ADDRESS] [dev IFACE] [metric N]
SELECTOR := [exact|match|root] PREFIX | dev IFACE | via ADDRESS | proto PROTO
            | scope SCOPE | table TABLE
Show interfaces, addresses or routes; route get shows the route one address takes.
  -4, -6    one address family (route shows IPv4 unless -6)
  -brief    one line per interface
  -s        packet and byte counters per interface
Route changes last until systemd-networkd reloads. Other changes (addr add, link set)
are not supported; edit the configuration files.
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

カーネルのルーティングテーブル、つまりルーターが転送に使う経路を表示します。`proto` は経路の出どころです: 直結ネットワークは `kernel`、networkd や `ip route add` の経路は `static`、BIRD の kernel プロトコルがエクスポートした経路は `bird`（`metric 32`）。同じプレフィックスに経路が 2 つあれば、メトリックの低いほうが勝ちます。BIRD に kernel プロトコルがなければ `proto bird` の経路はありません。[kernel](bird-protocols.md#kernel) を参照してください。

セレクターは iproute2 と同じく一覧を絞り込み、セレクターで決まった項目は各行から省かれます。

|セレクター|表示するもの|
|---|---|
|`PREFIX` または `exact PREFIX`|そのプレフィックスだけ|
|`match PREFIX`|それを含むプレフィックス|
|`root PREFIX`|その中にあるプレフィックス|
|`dev IFACE`|そのインターフェースから出る経路|
|`via ADDRESS`|そのネクストホップを通る経路|
|`proto PROTO`|その出どころの経路: `kernel`、`static`、`bird`|
|`scope SCOPE`|直結とゲートウェイなしの経路は `link`、それ以外は `global`|
|`table TABLE`|`main`（または `all`）がルーティングテーブル。ほかのテーブルは空|

```text
root@br1:~# ip -br addr
root@br1:~# ip link show dev eth1
root@br1:~# ip route
root@br1:~# ip route show proto bird
root@br1:~# ip -6 route
```

等コストの next hop を複数持つ経路は iproute2 と同じように表示されます。経路が 1 行、続いて next hop ごとに `nexthop via … dev … weight …` の行です。[OSPF](ospf.md#equal-cost-paths) を参照してください。

## ip route add, del, replace {#ip-route-add-del-replace}

`ip route add PREFIX via ADDRESS` は static 経路（`proto static`）を追加します。`dev IFACE` はゲートウェイなしでインターフェースから出し、`metric N` はメトリックを決めます（既定値は IPv4 で 0、IPv6 で 1024）。`ip route replace` は経路を追加するか、同じプレフィックスとメトリックの経路を上書きします。`ip route del PREFIX` は経路を 1 つ削除します。これらの経路は systemd-networkd が reload か restart するまで残ります。残し続けたい経路は networkd のファイルに書いてください（[networkd の経路](networkd.md#route) を参照）。BIRD からは見えません。

|メッセージ|意味|
|---|---|
|`RTNETLINK answers: File exists`|そのプレフィックスとメトリックの static 経路がすでにある。`replace` を使う|
|`RTNETLINK answers: No such process`|削除する static 経路がない|
|`Error: Nexthop has invalid gateway.`|ゲートウェイが、up しているインターフェースの直結ネットワーク上にない|
|`Cannot find device "X"`|そのインターフェースはない|
|`Error: Nexthop device is not up.`|インターフェースが管理上 down|

```text
root@br1:~# ip route add 198.18.0.0/15 via 212.103.28.48
root@br1:~# ip route del 198.18.0.0/15
```

`ip route add PREFIX nexthop via A [dev IFACE] [weight N] nexthop via B …` は 1 本のマルチパス経路を追加します。どのゲートウェイも直結ネットワーク上になければならず、重みは 1〜256 です。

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
