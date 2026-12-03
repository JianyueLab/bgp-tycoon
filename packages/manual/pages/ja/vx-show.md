---
title: vendor-x の show コマンド
section: vendor-x reference
order: 4
topics: show, show-route, show-bgp
---
運用モードの `show` コマンドは、稼働中のネットワークの状態を読み取ります。設定モードでは `run` を付けて実行します（例: `run show bgp summary`）。どの `show` にもパイプを続けられます。

## show bgp summary {#show-bgp-summary}

```text
noc@cr1> show bgp summary
Groups: 2 Peers: 3 Down peers: 1
Table          Tot Paths  Act Paths Suppressed    History Damp State    Pending
inet.0
                       4          4          0          0          0          0
Peer                     AS      InPkt     OutPkt    OutQ   Flaps Last Up/Dwn State|#Active/Received/Accepted/Damped...
212.103.28.48         25834          7          4       0       0        0:00 Establ
  inet.0: 4/4/4/0
213.187.63.48         44527          0          0       0       0        0:00 Active
```

`Establ` は確立したセッションです。その下にテーブルごとに、使用中（active）、受信、インポートポリシーが受け入れた数、ダンプされた数（常に 0）が表示されます。`Active`、`Connect`、`Idle` はセッションがダウンしていることを意味します。アドレス、`peer-as`、リンクを確認してください。インポートポリシーが何も受け入れないセッションでは、受け入れ数が `0` になります。

## show route {#show-route}

```text
noc@cr1> show route 212.103.174.77

inet.0: 1 destinations, 1 routes (1 active, 0 holddown, 0 hidden)
+ = Active Route, - = Last Active, * = Both

212.103.174.0/24   *[BGP/170] 00:00:00, localpref 100
                      AS path: 25834 ?, validation-state: unverified
                    > to 212.103.28.48 via xe-0/0/0.0
```

`*` は使用中の経路を示します。括弧内はプロトコルとその preference（低いほうが優先）で、Direct 0、Static 5、OSPF 10、BGP 170 です。BGP の経路には、local preference、設定されていれば MED、iBGP ではネイバー（`from`）、発信元で終わる AS path（`I` IGP、`E` EGP、`?` incomplete）が表示されます。

|形式|表示内容|
|---|---|
|`show route`|すべての経路。IPv4（`inet.0`）の後に IPv6（`inet6.0`）|
|`show route 212.103.174.77`|そのアドレスを含む最長のプレフィックス|
|`show route 212.103.174.0/24`|そのプレフィックスと、より詳細なものすべて|
|`show route 212.103.174.0/24 exact`|そのプレフィックスだけ|
|`show route protocol bgp`|BGP の経路だけ（`static`、`direct`、`ospf` も同様）|
|`show route table inet6.0`|1 つのテーブル|

## show ospf neighbor {#show-ospf-neighbor}

```text
noc@cr1> show ospf neighbor
Address          Interface              State           ID               Pri  Dead
10.0.0.1         xe-0/0/1.0             Full            185.232.112.2    128    35
```

`Full` は正常な隣接関係です。`ExStart` から先に進まない場合は、両端で MTU が一致していません。`show ospf3 neighbor` は OSPFv3 のネイバーをリンクローカルアドレス付きで表示します。

## show interfaces terse {#show-interfaces-terse}

```text
noc@cr1> show interfaces terse xe-0/0/0
Interface               Admin Link Proto    Local                 Remote
xe-0/0/0                up    up
xe-0/0/0.0              up    up   inet     212.103.28.49/31
                                   inet6    2a00:9e8:11c::31/127
```

Admin は設定上の状態です（`disable` で `down` になります）。Link は、ポートが対向側のアップしているインターフェースと正常なリンクを持っているかどうかです。`down` のままのリンクは DCIM の問題（光モジュール（optic）、ケーブル配線、電源）です。[ケーブル配線](dc-cabling.md) を参照してください。

## show configuration と show system commit {#show-configuration-and-show-system-commit}

`show configuration` は commit 済みの設定を表示します。一部だけ表示することもできます（`show configuration protocols bgp`）。`| display set` を付けると set コマンドで表示します。`show system commit` は commit 履歴と、保留中の `commit confirmed` とその期限を一覧します。

## ping と traceroute {#ping-and-traceroute}

`ping 212.103.174.1` は 5 回 ping を送ります。`count N` で回数を変えられます。`traceroute 212.103.174.1` は途中のルーターを一覧します。どちらも `source` を指定しなければ出力インターフェースのアドレスから送ります。ループバックから送るなら `source 185.232.112.3` のように指定します。誰も経路を返さないリンクアドレス宛ての応答は届かず、トレースは `* * *` で終わります。

## パイプ {#pipes}

コマンドの後にパイプ記号と次のいずれかを付けます。

- `match TEXT`: TEXT（大文字小文字を区別しない正規表現）に一致する行だけ。例: `show route | match BGP`。
- `except TEXT`: 一致しない行。
- `count`: 行数。
- `last N`: 最後の N 行。
- `display set`: 設定を set コマンドで表示。
- `compare`: 設定モードで `show` の後に付け、候補設定を commit 済みの設定と比較。
- `no-more`: 受け付けるが無視（ページングはありません）。
