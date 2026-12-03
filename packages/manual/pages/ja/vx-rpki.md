---
title: vendor-x の経路検証（RPKI）
section: vendor-x reference
order: 6
topics: vx-rpki, route-validation
---
vendor-x は、RPKI キャッシュから受け取った ROA（経路発信元の認可、[RPKI](rpki.md) を参照）と BGP 経路を照合します。キャッシュの場所と、新しい ROA がいつ届くかは [BIRD の RPKI](bird-rpki.md#where-the-roas-come-from) で説明しています。各上流がポート 3323 で 1 台ずつ運用しており、今日作成した ROA は明日届きます。

## 設定 {#configuration}

```vendorx
set routing-options autonomous-system 207257
set routing-options validation group rpki session 212.103.174.10 port 3323
set policy-options policy-statement rov term invalid from validation-state invalid
set policy-options policy-statement rov term invalid then reject
set policy-options policy-statement from-upstream then accept
set protocols bgp group bit type external
set protocols bgp group bit peer-as 25834
set protocols bgp group bit import [ rov from-upstream ]
set protocols bgp group bit neighbor 212.103.28.48
```

`routing-options validation group NAME session ADDRESS` はキャッシュへのセッションを開きます。どのグループのセッションも 1 つの検証データベースを埋めるので、2 台目のキャッシュは `session` をもう 1 つ書くだけです。session の下には次を書けます。

|ステートメント|意味|
|---|---|
|`port N`|TCP ポート。既定値の 2222 は上流のキャッシュが使うポートではないので、`port 3323` を設定してください。|
|`refresh-time N`|シリアル問い合わせの間隔の秒数、1–1800（既定値 300）。|
|`hold-time N`|データがなくてもセッションが up のままでいる秒数、10–3600（既定値 600）。|
|`record-lifetime N`|セッションが落ちたあとレコードを保持する秒数、60–604800（既定値 3600）。|

`refresh-time` と `hold-time` は受け付けられますが、効果はありません。応答するキャッシュは常に同期しています。`record-lifetime` は効きます。セッションが落ちると、そのレコードは最後の更新からその秒数が過ぎるまでデータベースに残ります。ゲームの 1 日は 24 時間として数えるので、既定値なら翌朝には消えています。`local-address`、`preference`、`max-sessions`、静的レコード、名前付きデータベースはサポートされていません。

## validation-state {#validation-state}

`routing-options validation` を設定すると、BGP で受信したすべての経路がインポート時に検証され、`valid`、`invalid`、`unknown`（カバーする ROA がない）のいずれかになります。インポートポリシーに `from validation-state invalid` と `then reject` の term を置くと、invalid な経路が捨てられます。チェーンの先頭、すべてを受け入れるポリシーより前に置いてください。`valid` と `unknown` も同じように使えます。たとえば unknown な経路の local-pref を下げられます。

`from validation-state` は BGP 経路にだけ一致します。`routing-options validation` がなければ、すべての経路は `unverified` で、`from validation-state` は何にも一致しません。AS パスが空の経路（iBGP で学んだ自社の経路）は、RFC 6811 のとおり自社の AS を発信元として検証されます。

## show コマンド {#show-commands}

```text
noc@cr1> show validation session
Session                                  State   Flaps     Uptime #IPv4/IPv6 records
212.103.174.10                           Up          0   00:00:00 24/18
```

`Up` はデータベースがこのキャッシュから埋められていることを示します。`Connect` は、キャッシュが応答しない、接続を拒否する、または到達できないことを示し、ルーターは試行を続けます。レコード数には、切れたセッションが `record-lifetime` の間保持しているレコードも含まれます。`show validation database` はレコードを一覧します。プレフィックスと最大長、発信元 AS、レコードの出どころのセッションです。レコードを渡したセッションごとに 1 行で、切れたセッションの保持中のレコードも含まれます。

`show route` は各 BGP 経路の AS path 行の末尾にその状態を表示し、インポートポリシーが拒否した経路を hidden（隠れた経路）として数えます。`show route hidden` で一覧できます。

```text
noc@cr1> show route hidden

inet.0: 9 destinations, 10 routes (8 active, 0 holddown, 1 hidden)
+ = Active Route, - = Last Active, * = Both

212.103.174.0/25    [BGP ] 00:00:00, localpref 100
                      AS path: 25834 64666 I, validation-state: invalid
                      to 212.103.28.48 via xe-0/0/0.0
```

## Junos との違い {#differences-from-junos}

Junos では、インポートポリシーが自分で状態を設定し（`from validation-database invalid` と `then validation-state invalid`）、それ以外の経路は `unverified` のままです。vendor-x は `routing-options validation` があれば、すべての BGP 経路をすぐに検証します。そのためポリシーに必要なのは `from validation-state` だけです。`from validation-database` と `then validation-state` はサポートされていません。
