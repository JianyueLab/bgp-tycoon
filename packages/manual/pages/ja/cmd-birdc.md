---
title: birdc
section: Command reference
order: 10
topics: birdc
---
`birdc` は、動作中の BIRD にコマンドを 1 つ送り、応答を表示します。対話モードはサポートされていないため、常にコマンドを同じ行で指定してください。

```help birdc
Usage: birdc COMMAND
  show protocols [all] [NAME]        protocol states; all adds BGP and RPKI details
  show route [all] [[for] ADDRESS|PREFIX] [table NAME] [protocol NAME] [export NAME]
             [filtered] [count] [where CONDITION]
                                     routes in BIRD's tables; all adds attributes,
                                     count prints only how many
  show interfaces [summary]          interfaces BIRD knows
  show ospf interface|neighbors|state|topology [NAME]
                                     OSPF interfaces, neighbours and database
  show status                        version and router id
  configure [check]                  apply /etc/bird/bird.conf (check: only test it)
  enable|disable|restart NAME|all    start, stop or restart a protocol
  reload [in|out] NAME|all           run a protocol's filters again
  help                               this summary
Words can be shortened while they stay unambiguous: birdc s p, birdc sh ro all.
```

## show protocols {#show-protocols}

```text
root@br1:~# birdc show protocols
BIRD 2.15 ready.
Name       Proto      Table      State  Since         Info
device1    Device     ---        up     00:00:00
static1    Static     ---        up     00:00:00
bit BGP        ---        up     00:00:00      Established
```

BGP の場合、Info 列にはセッションの状態と、アップしていないときはその理由が表示されます。[BGP](bgp.md#session-states) を参照してください。`show protocols all NAME` では、ネイバーのアドレスと AS、ネイバーのルーター ID、最後のエラー、チャネルごとのフィルターと経路数が加わります。RPKI キャッシュの場合はキャッシュの状態を表示します。[BIRD の RPKI](bird-rpki.md#seeing-invalid-routes) を参照してください。

## show route {#show-route}

BIRD の経路をテーブルごと（`master4`、`master6`、続いて種類ごとに最初の ROA テーブル）に一覧します。プレフィックスの最適経路には `*` が付きます。角括弧の中はプロトコル、プリファレンス、BGP ならオリジン AS とオリジンコード（`i` IGP、`e` EGP、`?` incomplete）です。OSPF の経路は ` I`（エリア内）または ` IA`（別のエリアから）、プリファレンスとメトリック、広報したルーターのルーター ID を示します。

- `for ADDRESS`（または `for PREFIX`）は、それを含む最長のプレフィックス、つまりルーターが使う経路を表示します。
- プレフィックスだけを書くと、そのネットワークだけを表示し、なければ `Network not found` になります。アドレスだけを書くと構文エラーです。
- `protocol NAME` は一覧を 1 つのプロトコルに絞ります。
- `export NAME` は、BIRD が BGP ネイバー NAME にエクスポートフィルターを通して送る経路、つまりそのネイバーがあなたから受け取るものを一覧します。
- `table NAME` は 1 つのテーブルを一覧します。たとえば ROA テーブル: `show route table r4`。
- `filtered` は、`import keep filtered` のチャネルでインポートフィルターが拒否した経路を一覧します。
- `count` は件数だけをテーブルごとに表示します: `X of Y routes for Z networks`（表示した経路数、テーブル内の経路数、ネットワーク数）、複数のテーブルなら最後に合計。
- `where CONDITION` は、フィルター条件が成り立つ経路を一覧します。例: `birdc 'show route where roa_check(r4, net, bgp_path.last) = ROA_INVALID'`。行の最後に書きます。シェルは引用符なしの `(` を受け付けず、birdc は引数を 1 行につなげるので、コマンド全体を引用符で囲んでください。
- `all` は属性を追加します: `BGP.as_path`、`BGP.next_hop`、`BGP.local_pref`、`BGP.med`、`BGP.community`、OSPF のメトリック。

## show ospf {#show-ospf}

- `show ospf neighbors [NAME]` は OSPF ネイバーごとに、ルーター ID、優先度、状態と役割、インターフェース、アドレスを一覧します。隣接したネイバーは `Full` です。スイッチ上で DR でも BDR でもないルーターどうしは `2-Way` のままで、これは正常です。[OSPF](ospf.md#broadcast-segments) を参照してください。
- `show ospf interface [NAME]` は OSPF インターフェースごとに、種類（ルーターへのケーブルなら `ptp`、スイッチやループバックなら `broadcast`）、エリア、状態（`PtP`、`DR`、`Backup`、`DROther`、`Loopback`）、優先度、コスト、broadcast インターフェースでは DR と BDR を表示します。
- `show ospf state [NAME]` はエリアごとのリンクステートデータベースを表示します。到達できるルーターそれぞれの距離とリンク（`router`、`network`、`stubnet`、エリア境界ルーターがエリアへ要約した経路の `xnetwork`）と、スイッチのセグメントそれぞれの DR です。`show ospf topology [NAME]` は stub ネットワークと要約を除いた同じものです。

## show interfaces {#show-interfaces}

`show interfaces` は、BIRD が device プロトコルで知っているインターフェースを一覧します。状態、インデックス、フラグ、MTU、すべてのアドレスとそのスコープで、`Preferred` はそのファミリーで BIRD が使うアドレスです。`show interfaces summary` はインターフェースごとに 1 行で、優先される IPv4 と IPv6 のアドレスを表示します。`protocol device` がないと一覧は空です。

```text
root@br1:~# birdc show interfaces summary
root@br1:~# birdc show ospf interface
```

## configure {#configure}

`birdc configure` は `/etc/bird/bird.conf` を読み込みます。成功すると `Reconfigured` と表示します。エラーがあれば行と列を含むメッセージを表示し、古い設定を維持します。`configure check` はファイルのテストだけを行います。`configure soft` は `configure` と同じです。別のファイルの読み込み（`configure "file"`）はサポートされていません。

```text
root@br1:~# birdc configure check
root@br1:~# birdc show route for 212.103.174.1 all
root@br1:~# birdc show protocols all bit
```

## enable, disable, restart, reload {#enable-disable-restart-reload}

- `birdc disable NAME` はプロトコルを止めます。BIRD はその経路を取り下げ、BGP のネイバーには `Administrative shutdown` が見え、`show protocols` では `down` になります。`birdc enable NAME`、成功した `birdc configure`、`systemctl restart bird` のどれかまで止まったままです。
- `birdc enable NAME` はプロトコルを再び動かします。あなたが止めたもの、アクション `disable` の経路数制限が止めたもの、`disable after error` が止めたものです。`NAME: enabled` と表示し、それ以外のプロトコルは `NAME: already enabled` と答えます。
- `birdc restart NAME` はプロトコルを再起動します。BGP セッションは切れて戻り、Since 列に再起動が表れます。
- `birdc reload [in|out] NAME` はプロトコルのフィルターを実行し直します。ゲームは何かが変わるたびにすべてのフィルターを実行し直しているので、これは `NAME: reloading` と表示するだけです。

名前の代わりに `all` を書くと、すべてのプロトコルが対象になります。どのコマンドも `Disabling protocol NAME` のような行を `/var/log/bird.log` に書きます。成功した `birdc configure`（または `systemctl reload bird`）も、ファイルの変更の有無にかかわらず止まっているプロトコルをすべて再び動かし、`Reconfiguring` と `Reconfigured` の間に `Enabling protocol NAME` を書きます。
