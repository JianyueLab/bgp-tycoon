---
title: BIRD の RPKI
section: BIRD reference
order: 5
topics: bird-rpki, roa_check
---
BIRD は、RPKI キャッシュ（バリデーターとも呼びます）から RPKI-to-router プロトコル（RTR）で受け取った ROA（経路発信元の認可、[RPKI](rpki.md) を参照）と経路を照合します。3 つの部品が連携します。ROA テーブルが ROA を保持し、`protocol rpki` がキャッシュからテーブルを埋め、インポートフィルターの `roa_check` が各経路をそれと比較します。

## ROA はどこから来るか {#where-the-roas-come-from}

各上流は自社ネットワーク内で公開の RPKI キャッシュを運用しています。キャッシュはポート 3323 で待ち受け、アドレスは上流の traceroute 先が属するプレフィックスの `.10` です。traceroute 先が `212.103.174.1` なら、キャッシュは `212.103.174.10` です（IPv6 では traceroute 先の /48 の `::10`）。ルーターはインターネット上のほかのホストと同じく、手持ちの経路でキャッシュに到達します。キャッシュの側からもルーターに戻れる必要があります。

キャッシュは毎朝 1 回 ROA を公開します。前日の終わり時点で RIR ポータルにある ROA（自社と顧客のものを含む）に、ほかのネットワークが署名したものを加えたものです。今日作成した ROA がキャッシュに届き、それで検証するすべてのルーターに届くのは明日です。インターネットの多くには ROA がまったくありません。そうした経路は invalid（無効）ではなく unknown（不明）です。

## ROA テーブル {#roa-tables}

```bird
roa4 table r4;
roa6 table r6;
```

ROA テーブルは、使う前に宣言する必要があります。各型の最初のテーブルが、`table` を書かない `roa4` / `roa6` チャネルの既定値になります。

## protocol rpki {#protocol-rpki}

```bird
roa4 table r4;
roa6 table r6;

protocol rpki rpki1 {
  roa4 { table r4; };
  roa6 { table r6; };
  remote 212.103.174.10 port 3323;
  retry keep 90;
  refresh keep 900;
  expire keep 7200;
}
```

|オプション|意味|
|---|---|
|`remote ADDRESS [port N];`|キャッシュ。プロトコルごとに 1 台です。キャッシュを 2 台使うなら、同じテーブルを埋めるプロトコルを 2 つ書きます。アドレスで指定してください。ホスト名はサポートされていません。|
|`port N;`|TCP ポート。指定しなければ 323 です。|
|`local address ADDRESS;`|接続の送信元アドレス。指定しなければ、接続が出ていくインターフェースのアドレスです。キャッシュは応答を送り返せなければなりません。自分のアップストリームを持たないルーターはループバックを指定します。ループバックは自社がアナウンスしているブロックの中にあります。|
|`roa4 { table T; };`、`roa6 { table T; };`|このキャッシュが埋めるテーブル。チャネルが少なくとも 1 つ必要です。|
|`refresh [keep] N;`|更新を確認する間隔の秒数、1–86400（既定値 3600）。|
|`retry [keep] N;`|失敗後に再試行するまでの秒数、1–7200（既定値 600）。|
|`expire [keep] N;`|キャッシュを失ったあと ROA を保持する秒数、600–172800（既定値 7200）。|
|`transport tcp;`|既定値で、唯一のトランスポートです。|

タイマーは検査され、`birdc show protocols all` に表示されます。ゲーム内では、応答するキャッシュは常に同期しています。キャッシュを失うと（経路がない、拒否された、応答がない）、そのプロトコルは `start` になりますが、ROA は最後の更新から `expire` 秒が過ぎるまでテーブルに残り、その後 BIRD が削除します。ゲームの 1 日は 24 時間として数えます。今日失ったキャッシュの ROA は翌朝まで残り、`expire 172800` ならさらに 1 日残ります。

よくあるエラー：`IP address or hostname of cache server must be set`（`remote` がない）、`Channel not specified`（`roa4` も `roa6` もない）、`Routing table not specified`（チャネルに `table` がなく、その型のテーブルも宣言されていない）、`Incompatible table type`（`roa4` チャネルに `roa6` テーブルや `master4` を指定した）、`Only one cache server per protocol allowed`。

## roa_check {#roacheck}

```bird
roa4 table r4;
roa6 table r6;

filter from_upstream4 {
  if roa_check(r4, net, bgp_path.last) = ROA_INVALID then reject;
  accept;
}

filter from_upstream6 {
  if roa_check(r6, net, bgp_path.last) = ROA_INVALID then reject;
  accept;
}
```

`roa_check(T, net, ASN)` は、経路のプレフィックスを発信元 ASN とともにテーブル T で調べ、`ROA_VALID`、`ROA_INVALID`、`ROA_UNKNOWN` のいずれかを返します。結果は `=`、`!=`、または集合で比較します：`roa_check(r4, net, bgp_path.last) ~ [ROA_VALID, ROA_UNKNOWN]`。

- `bgp_path.last` は経路の発信元 AS です。自社の経路には自社の AS 番号を指定します。たとえばエクスポートフィルターで `roa_check(r4, net, 207257)` と書けば、自社の ROA がカバーしないものを広報せずに済みます。
- BGP 経路では、`roa_check(r4)` は `roa_check(r4, net, bgp_path.last)` の省略形です。AS パスのない経路（static、direct、OSPF）ではフィルターの実行時エラーになり、経路は拒否されます。エクスポートフィルターでは使わないでください。
- もう一方のファミリーのテーブルは `ROA_UNKNOWN` を返します。`ipv4` チャネルでは `roa4` テーブルを、`ipv6` チャネルでは `roa6` テーブルを使ってください。
- `roa_check(master4, …)` は本物の BIRD と同じく `birdc configure` を通りますが、フィルターが動くたびに失敗します。経路は拒否され、`/var/log/bird.log` に `filters, line N: Table type must be either ROA4 or ROA6` が記録されます。

検証は通常、eBGP チャネルごとに 1 行です：`import where roa_check(r4, net, bgp_path.last) != ROA_INVALID;`。あるいは既存のインポートフィルターの先頭に `if` を 1 つ加えます。テーブルが変わると、BIRD は経路を検査し直します（`rpki reload`、既定で有効）。

## invalid な経路を確認する {#seeing-invalid-routes}

BIRD は経路に invalid の印を付けません。インポートフィルターが拒否した経路は、単に `show route` に出てこないだけです。検証の結果を確認するには：

- チャネルに `import keep filtered;` を書くと、拒否された経路が別に保持されます。`birdc show route filtered` で一覧でき、`birdc show protocols all NAME` で数えられます（`3 imported, 1 filtered, …`）。
- `birdc 'show route where roa_check(r4, net, bgp_path.last) = ROA_INVALID'` は、テーブルにまだ残っている invalid な経路を一覧します。検証を有効にする前などに使います。引用符があるので、シェルが `(` を拒否しません。
- `birdc show route table r4` は ROA を一覧します。引数なしの `birdc show route` は、`master4` と `master6` のあとに ROA テーブルを一覧します。2 台のキャッシュが 1 つのテーブルを埋めている場合、各 ROA はキャッシュごとに 1 回ずつ表示されます。最初のキャッシュの経路が優先経路（`*`）で、`show route protocol rpki2` は 1 台分だけを表示します。
- `birdc show protocols` は各キャッシュを表示します。動いていれば `up` と `Established`、動いていなければ `start` と `Connecting`（応答なし）または `Transport-Error`（拒否された、または経路がない）です。`show protocols all rpki1` では、キャッシュのシリアル番号、タイマー、ROA 数も表示されます。

```text
root@br1:~# birdc show protocols rpki1
BIRD 2.15 ready.
Name       Proto      Table      State  Since         Info
rpki1      RPKI       ---        up     00:00:00      Established
root@br1:~# birdc show route table r4
BIRD 2.15 ready.
Table r4:
185.232.112.0/22-24 AS207257  [rpki1 00:00:00] * (100)
212.103.174.0/24-24 AS25834  [rpki1 00:00:00] * (100)
root@br1:~# birdc show route filtered
BIRD 2.15 ready.
Table master4:
212.103.174.0/25     unicast [bit 00:00:00] (100) [AS64666i]
	via 212.103.28.48 on eth1
```
