---
title: ping
section: Command reference
order: 5
topics: ping, ping6
---
`ping` は ICMP エコー要求を送り、応答を報告します。

```help ping
Usage: ping [-4|-6] [-c COUNT] [-s SIZE] [-M do|want|dont|probe] [-I IFACE|ADDRESS] ADDRESS
Send ICMP echo requests (default 4, at most 100).
  -c COUNT  number of requests
  -s SIZE   data bytes per request (default 56)
  -M MODE   do, probe: set the don't-fragment bit; want, dont: fragment
  -I IFACE  send out of this interface, or from this source address
  -4, -6    require that address family
```

```help ping6
Usage: ping6 [-c COUNT] [-s SIZE] [-M MODE] [-I IFACE|ADDRESS] ADDRESS
The same as ping -6.
```

ゲームには DNS がないため、アドレスを指定してください。`-c` がなければ ping は 4 回要求を送って止まります。ゲームに Ctrl+C はありません。

|出力|意味|
|---|---|
|`64 bytes from …`|応答。往復時間付き|
|`From X … Destination Net Unreachable`|ルーター X に宛先への経路がない|
|`Network is unreachable`|このルーターに経路がまったくない|
|応答なし、100% packet loss|パケットがどこかで捨てられているか、応答が戻ってこられない|
|`ping: local error: message too long, mtu=…`|要求がこのルーター自身のポートに収まらず、分割も許されていない|
|`From X … Frag needed and DF set (mtu = …)`|ルーター X がその大きさのパケットを転送できず、分割も許されていない。IPv6 では `Packet too big`|

ping が失敗するのは、行きではなく帰りの経路が壊れているせいかもしれません。相手側の経路も確認してください。

```text
root@br1:~# ping -c 3 212.103.28.48
root@br1:~# ping6 2a00:9e8:11c::30
```

## パケットサイズと MTU {#packet-size-and-mtu}

`-s SIZE` は各要求のデータのバイト数です。IPv4 パケットはこれより 28 バイト（IP ヘッダー 20 バイトと ICMP 8 バイト）、IPv6 パケットは 48 バイト大きくなります。そのため MTU 1500 のリンクでは、1 パケットに収まる最大の IPv4 要求は `-s 1472` です。

`-M` は分割禁止（DF）ビットを制御します。

|モード|リンクに対して大きすぎるパケットの扱い|
|---|---|
|`do`、`probe`|分割しない。このルーターがローカルエラーを報告するか、小さいリンクの手前のルーターが「Frag needed」を返す|
|`want`（既定）、`dont`|分割され、断片がそのまま進む|

ルーターが報告できるのは、自分が送信するリンクだけです。リンクの向こう側の MTU がこちら側より小さいと、送信側のポートには収まるが受信側には収まらないパケットは、何も言われずに捨てられます。エラーは出ず、ロスになるだけです。小さい ping は通り、大きい ping は消えます。上限を見つけるには、`-M do` で最大サイズの要求を送り、応答が戻るまで `-s` を下げていきます。

```text
root@br1:~# ping -c 2 -M do -s 1472 212.103.28.48
root@br1:~# ping -c 2 -M do -s 1372 212.103.28.48
```

この食い違いが困らせるのは ping だけではありません。そのようなリンクでは、小さい MTU の側へ向かう大きすぎるフレームが失われるため、その方向の TCP トラフィックは 3 分の 1 ほどしか届きません。Monitor には損失と落ちたスループットが表示されます。そこを通る BGP セッションは up しますが、UPDATE が小さい方の MTU より大きくなった途端に止まります。受信側のホールドタイマーが切れ（`Error: Hold timer expired`、相手側は `Received: Hold timer expired`）、セッションは落ち、つながり直し、また落ちます。小さな経路表なら影響はありません。

自社ポートの MTU は、`.network` ファイルの [Link] セクションの `MTUBytes=` で設定します。[systemd.network](networkd.md#link) を参照してください。`ip link` で確認できます。

## 特定のインターフェースから送る {#sending-from-one-interface}

`-I IFACE` はそのインターフェースから、そのアドレスを送信元にして要求を送ります。`-I ADDRESS` はルーターのそのアドレスを送信元にするので、応答はそのアドレスまで戻ってくる必要があります。ループバックアドレスから ping すると（`ping -I 203.0.113.1 …`）、相手側に自分のプレフィックスへの戻りの経路があるかを確認できます。そのインターフェースから出る経路がなければ `Network is unreachable` で失敗します。そのアドレスに対してルーターが使わないインターフェースから送ると、応答は返ってきません。
