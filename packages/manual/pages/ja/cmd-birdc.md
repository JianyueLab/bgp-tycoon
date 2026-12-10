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
  show route [all] [for ADDRESS|PREFIX] [table NAME] [protocol NAME] [export NAME]
             [filtered] [where CONDITION]
                                     routes in BIRD's tables; all adds attributes
  show ospf neighbors [NAME]         OSPF neighbours
  show status                        version and router id
  configure [check]                  apply /etc/bird/bird.conf (check: only test it)
  enable NAME|all                    start again a protocol a route limit disabled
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

BIRD の経路をテーブル（`master4`、`master6`、続いて種類ごとの最初の ROA テーブル）ごとに一覧表示します。プレフィックスの最適経路には `*` が付きます。括弧内はプロトコル、preference、BGP の場合は発信元 AS と origin コード（`i` IGP、`e` EGP、`?` incomplete）です。

- `for ADDRESS` は、そのアドレスを含む最長のプレフィックス、つまりルーターが実際に使う経路を表示します。
- `protocol NAME` は一覧を 1 つのプロトコルに絞ります。
- `export NAME` は、BIRD が BGP ネイバー NAME にエクスポートフィルターを通して送る経路を一覧します。そのネイバーがあなたから受け取るものです。
- `table NAME` は 1 つのテーブルだけを一覧します。たとえば ROA テーブル: `show route table r4`。
- `filtered` は、インポートフィルターが拒否した経路を一覧します。`import keep filtered` を設定したチャネルが対象です。
- `where CONDITION` は、フィルター条件が成り立つ経路を一覧します。例: `birdc 'show route where roa_check(r4, net, bgp_path.last) = ROA_INVALID'`。行の最後に書きます。シェルは引用符のない `(` を受け付けないので、コマンド全体を引用符で囲みます。birdc は引数をつなげて 1 行のコマンドにします。
- `all` は属性を加えます: `BGP.as_path`、`BGP.next_hop`、`BGP.local_pref`、`BGP.med`、`BGP.community`、OSPF のメトリック。

## show ospf neighbors {#show-ospf-neighbors}

各 OSPF ネイバーを、ルーター ID、状態（隣接関係が確立していれば `Full`）、インターフェース、アドレスとともに一覧表示します。

## configure {#configure}

`birdc configure` は `/etc/bird/bird.conf` を読み込みます。成功すると `Reconfigured` と表示します。エラーがあれば行と列を含むメッセージを表示し、古い設定を維持します。`configure check` はファイルのテストだけを行います。`configure soft` は `configure` と同じです。別のファイルの読み込み（`configure "file"`）はサポートされていません。

```text
root@br1:~# birdc configure check
root@br1:~# birdc show route for 212.103.174.1 all
root@br1:~# birdc show protocols all bit
```

## enable {#enable}

`birdc enable NAME` は、action が `disable` の経路数制限で閉じた BGP プロトコルを再開し、`NAME: enabled` と表示します。BIRD は `Enabling protocol NAME` を記録します。ネイバーがまだ多すぎる経路を送ってくれば、制限がまた閉じます。それ以外のプロトコルには `NAME: already enabled` と答えます。`enable all` はすべてのプロトコルに対して行います。`disable` と `restart` はサポートされていません。`birdc configure`（または `systemctl reload bird`）が成功したときも、ファイルが変わったかどうかに関係なく、そのようなプロトコルをすべて再開し、`Reconfiguring` と `Reconfigured` の間に `Enabling protocol NAME` を記録します。
