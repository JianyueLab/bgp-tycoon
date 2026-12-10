---
title: BIRD の BGP
section: BIRD reference
order: 3
topics: bird-bgp
---
BGP のネイバーは、1 つにつき 1 つの protocol ブロックです。BGP の仕組みについては [BGP](bgp.md) を参照してください。

```bird
protocol bgp bit {
  local as 207257;
  neighbor 212.103.28.48 as 25834;
  ipv4 {
    import all;
    export where source = RTS_STATIC;
  };
}
```

## オプション {#options}

|オプション|意味|
|---|---|
|`local [ADDRESS] as N;`|自社の AS 番号と、任意でセッションの送信元アドレス。必須です。|
|`neighbor ADDRESS as N;`|ネイバーのアドレスと AS。必須です。|
|`neighbor ADDRESS internal;`|iBGP（同一 AS 内の BGP）のネイバー。AS は自社と同じです。|
|`source address ADDRESS;`|セッションのローカルアドレス。iBGP ではループバックを使います。|
|`multihop [N];`|ネイバーが直結ネットワーク上にありません。|
|`direct;`|ネイバーは直結ネットワーク上になければなりません。|
|`rr client;`|この iBGP ネイバーはルートリフレクターのクライアントです。[iBGP](ibgp.md#route-reflectors) を参照してください。|

特に指定しない限り、eBGP セッションは direct、iBGP セッションは multihop です。すべての BGP プロトコルで同じローカル AS を使う必要があります。セッションのアドレスファミリーはネイバーのアドレスに従います。IPv6 のネイバーは `ipv6` チャネルを運びます。

タイマーや動作に関するオプション（`hold time`、`keepalive time`、`connect retry time`、`startup hold time`、`graceful restart`、`ttl security`、`enable route refresh`、`interpret communities` など）は受け付けられますが無視されます。

## セッションのオプション {#session-options}

|オプション|意味|
|---|---|
|`passive;`|BIRD は自分からセッションを開かず、ネイバーからの接続を待ちます。両端が passive なら、セッションは確立しません。|
|`allow local as [N];`|自分の AS を N 回まで含む AS path の経路を受け入れます。N を省くと、BIRD 2.15 と同じくループの確認を完全にやめます。通常こうした経路はループとして捨てられます。|
|`disable after error;`|セッションのエラー（ネイバーの AS の誤り、またはアクション `restart` の経路数制限によるセッション切断）の後、`birdc enable NAME` までプロトコルは `down` のままです。|

```bird
protocol bgp upstream {
  local as 207257;
  neighbor 212.103.28.48 as 25834;
  passive;
  disable after error;
  ipv4 { import all; export none; };
}
```

## インポートとエクスポートの既定値 {#import-and-export-defaults}

チャネルブロックがない場合、セッションにはネイバーのアドレスファミリーのチャネルが 1 つ作られます。既定値は BIRD 2 と同じく RFC 8212 に従います。

|セッション|インポートの既定値|エクスポートの既定値|
|---|---|---|
|eBGP（異なる AS）|none|none|
|iBGP（同じ AS）|all|none|

フィルターのない eBGP セッションはアップしますが、経路を交換しません。必ず両方のフィルターを書いてください。

## next hop self {#next-hop-self}

```bird
protocol bgp br2 {
  local 185.232.112.1 as 207257;
  neighbor 185.232.112.2 as 207257;
  ipv4 { import all; export all; next hop self; };
  ipv6 { import all; export all; };
}
```

`next hop self` はチャネルのオプションです。エクスポートするすべての経路の next hop を自分のアドレスにします。iBGP セッションでは通常これが望ましい設定です。[iBGP](ibgp.md#next-hop-self) を参照してください。チャネルの外に書くと BIRD 2 はエラーを報告します。`next hop self ebgp`、`next hop self ibgp`、`next hop address`、`next hop keep` はサポートされていません。

## 経路数制限 {#route-limits}

チャネルでは、セッションが持ち込む経路や送り出す経路の数に上限を設けられます。

```bird
protocol bgp bit {
  local 185.232.112.1 as 207257;
  neighbor 212.103.28.48 as 25834;
  ipv4 {
    import all;
    import limit 1000 action block;
    export none;
  };
}
```

`import limit N` はインポートフィルターが受け入れた経路を、`receive limit N` は受信したすべての経路を（`import keep filtered` があれば拒否された経路も）、`export limit N` は送信した経路を数えます。`import limit off` で制限を外します。セッションが N を超えたときの動作は action で決まります。

|Action|効果|
|---|---|
|`warn`|何も変わりません。BIRD はログに記録するだけです。|
|`block`|N を超えた経路は捨てられます。`import limit` ではフィルターで拒否された経路として数えられ、`receive limit` では忘れられ、`export limit` では送信されません。|
|`restart`|セッションを閉じ、BIRD のエラー待ち時間のあとで再開します。状況が変わらなければ、また制限に達します。セッションはフラップを繰り返します。|
|`disable`|既定値です。セッションを閉じ、`birdc enable NAME` を実行するか、次に `birdc configure` が成功するまで閉じたままにします。BIRD と同じく、ファイルが変わっていなくても configure はそのプロトコルを再開し、`Enabling protocol NAME` を記録します。|

BIRD は制限に達するたびに `/var/log/bird.log` に記録します。例：`Protocol bit hits route import limit (1000), action: block`。receive または import の制限で閉じたセッションでは、さらに `bit: Route limit exceeded, shutting down` が記録されます。`birdc show protocols` では、そのセッションは `down`（disable）または `start` と `Idle`（restart）になり、`Automatic shutdown: Route limit exceeded` が表示されます。ネイバー側には `Received: Maximum number of prefixes reached` と表示されます。`birdc show protocols all bit` はチャネルの下に制限を一覧し、達したものには `[HIT]` が付きます。

```text
    Import limit:   1000 [HIT]
      Action:       block
```

再開するセッションはまず 60 秒待ち、失敗が続くと 120、240、300 秒と待ちます。前回のエラーから 300 秒たってエラーになると、また 60 秒に戻ります。`show protocols all` は待ち時間を `Error wait:       30.000/60` のように表示します。ゲーム内では 1 日のうちは時間が止まっています。そのようなセッションはその日の残りは `Idle` のままで、翌朝までに一晩じゅうフラップしており、そのたびにログに 2 行が残ります。ネイバーが送る経路が減るまで続きます。

## テンプレート {#templates}

テンプレートには、複数のセッションで共有する設定をまとめます。プロトコルは `from` でそれを取り込みます。

```bird
template bgp ibgp {
  local 185.232.112.1 as 207257;
  ipv4 { import all; export all; next hop self; };
}

protocol bgp br2 from ibgp {
  neighbor 185.232.112.2 internal;
}

protocol bgp cr1 from ibgp {
  neighbor 185.232.112.3 internal;
  rr client;
}
```

プロトコル内のオプションは、テンプレートのオプションに追加されます。テンプレート自体も、同じ種類の別のテンプレートを `from` で使えます。

## サポートされていないもの {#not-supported}

`password`、`bfd`、コンフェデレーション、`neighbor range`（動的ネイバー）、リンクローカルのネイバー（`%eth1`）、`port`、`vrf`、`disabled`、プロトコルごとの `router id`、`default bgp_med` と `default bgp_local_pref`、`add paths`、`gateway`、`igp table`、ルートリフレクターのクラスタオプション。`neighbor … external`（任意のリモート AS）もサポートされていません。
