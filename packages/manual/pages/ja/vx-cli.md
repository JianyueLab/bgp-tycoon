---
title: vendor-x CLI
section: vendor-x reference
order: 1
topics: vendor-x, vx, junos, configure, commit-confirmed, rollback
---
`vendor-x` は 2 つ目の機器パーソナリティで、Junos 風のコマンドラインです。[vx-edge](ds-vx-edge.md) で動作しています。ほかのルーターと同じく、[ターミナル](app-terminal.md) のタブから `ssh cr1` で接続します。シェルはありません。設定はコマンドで変更し、commit した時点で反映されます。`/var/tmp` のファイルを使えば、[エディタ](app-editor.md) で設定を書いて読み込むこともできます。[ファイル](#files) を参照してください。

## モード {#modes}

CLI には 2 つのモードがあり、プロンプトで現在のモードがわかります。

|プロンプト|モード|そこで行うこと|
|---|---|---|
|`noc@cr1>`|運用モード|ルーターの状態を見る: `show bgp summary`、`show route`、`ping`、`traceroute`|
|`noc@cr1#`|設定モード|候補設定を変更して commit する|

`configure` で設定モードに入り、`exit` で抜けます。設定モードでは、各コマンドの後に [階層](vx-hierarchy.md) 内の現在位置を示す行が表示されます。たとえば最上位では `[edit]`、`edit` の後では `[edit protocols bgp group bit]` です。

```text
noc@cr1> configure
Entering configuration mode

[edit]
noc@cr1#
```

## 運用コマンド {#operational-commands}

|コマンド|機能|
|---|---|
|`configure`|設定モードに入る|
|`show bgp summary`|BGP セッションと経路数。[show コマンド](vx-show.md) を参照|
|`show route [destination] [exact] [protocol P] [table T]`|ルーティングテーブル|
|`show ospf neighbor`、`show ospf3 neighbor`|OSPF の隣接関係|
|`show interfaces terse [name]`|インターフェースとその状態、アドレス|
|`show configuration [statement]`|commit 済みの設定。`display set` にパイプすると set コマンドで表示|
|`show system commit`|commit 履歴|
|`show version`|ホスト名、モデル、ソフトウェア|
|`ping ADDRESS [count N] [source ADDRESS]`|`count` の指定がなければ 5 回 ping|
|`traceroute ADDRESS [source ADDRESS]`|アドレスまでの経路|
|`clear bgp neighbor [ADDRESS]`|そのネイバー、またはすべての BGP セッションをリセットする。何も表示しない。`prefix-limit teardown` で `Idle` のままのセッションも再接続する|
|`file list`、`file show FILE`|`/var/tmp` 内のファイル|
|`file edit FILE`|`/var/tmp` 内のファイルをターミナルのタブ内のエディタで開く（存在しなければ新規ファイル）|
|`help`|コマンドの短い一覧|
|`exit`、`quit`|ログアウト|

キーワードは曖昧にならない限り省略できます。`sh bgp sum` は `show bgp summary` です。CLI が知らない単語には、その下に `^` が付きます。

```text
noc@cr1> shwo version
        ^
unknown command.
```

## 設定コマンド {#configuration-commands}

|コマンド|機能|
|---|---|
|`set STATEMENT`|ステートメントを追加する、または値を変更する|
|`delete STATEMENT`|ステートメントとその下のすべてを削除する。`delete` だけなら現在の階層を空にする|
|`edit STATEMENT`|階層の下のレベルに移動する。以降の `set` と `delete` はそこからの相対指定になる|
|`up [N]`、`top`|1（または N）レベル上へ、または最上位へ移動する|
|`show [STATEMENT]`|現在位置からの候補設定|
|`show` を `compare` にパイプ|候補設定が commit 済みの設定に対して何を変えるか|
|`show` を `display set` にパイプ|候補設定を `set` コマンドで表示|
|`commit check`|候補設定を適用せずにチェックする|
|`commit`|候補設定をチェックして適用する|
|`commit confirmed [N]`|適用し、N 営業日以内に確定しなければロールバックする|
|`commit and-quit`|commit して設定モードを抜ける|
|`rollback [N]`|以前の設定を候補設定に読み込む|
|`load set FILE`|ファイル内の `set` と `delete` コマンドを候補設定に適用する|
|`save FILE`|候補設定を `set` コマンドとしてファイルに書き出す|
|`run COMMAND`|運用コマンドを実行する（例: `run show bgp summary`）|
|`exit`|最上位に戻る。最上位なら設定モードを抜ける。`exit configuration-mode` ですぐに抜ける|

```text
[edit]
noc@cr1# edit protocols bgp group bit

[edit protocols bgp group bit]
noc@cr1# set peer-as 25834

[edit protocols bgp group bit]
noc@cr1# top
```

## 候補設定と commit 済みの設定 {#candidate-and-committed-configuration}

ルーターは **commit 済み** の設定で動作します。`set` と `delete` が変更するのは **候補設定**、つまり編集用のコピーだけです。`commit` するまでネットワークには何の変化もありません。候補設定はルーターごとに 1 つで、すべてのターミナルタブで共有され、設定モードを抜けても残ります。未 commit の変更があるときは `configure` がそう知らせます。

`commit` はまず候補設定全体をチェックします。何かが欠けていたり誤っていたりすると、すべての問題を所属する階層レベルとともに表示し、何も変更しません。

```text
noc@cr1# commit
[edit protocols bgp group bit] 'peer-as' is required
error: configuration check-out failed
```

`commit check` は、何も適用せずに同じチェックを行います。

## commit 履歴とロールバック {#commit-history-and-rollback}

commit のたびに、置き換えられた設定が保存されます。最大 20 個で、新しい順です。`show system commit` で一覧できます。`rollback 1` は直前の commit より前の設定を候補設定に読み込み、`rollback 2` はさらにその前、以降も同様です。`rollback` または `rollback 0` は未 commit の変更を破棄します。ロールバックもほかと同じ候補設定です。`show | compare` で確認し、`commit` で適用します。

## commit confirmed {#commit-confirmed}

`commit confirmed N` は候補設定をすぐに適用しますが、あくまで試験的にです。N 営業日以内（既定は 1、つまりその日のうち）にもう一度 `commit` を実行して確定させます。誰も確定しなければ、翌朝ルーターは以前の設定に戻り、メールが届きます。唯一の上流に新しいインポートポリシーを入れるなど、自分が接続できなくなるおそれのある変更に使ってください。

## ヘルプと補完 {#help-and-completion}

行末に `?` を付けると、次に入力できるものが表示されます。

```text
noc@cr1# set protocols bgp group bit type ?
Possible completions:
  internal
  external
```

Tab でコマンド、キーワード、固定値を補完します。上下キーでセッションの履歴をたどります。

## エラー {#errors}

階層が許さない `set` は、レベル、単語、期待されていたものとともに拒否されます。

```text
noc@cr1# set protocols bgp grop bit
[edit protocols bgp]
  'grop'
    syntax error, expecting <statement>
```

`protocols isis` や `firewall` など、実際の vendor-x にあってゲームがモデル化していないステートメントは `not supported by the game` と表示されます。[linux-bird との違い](vx-differences.md) を参照してください。

## ファイル {#files}

vendor-x の各ルーターには、設定ファイル用の `/var/tmp` ディレクトリがあります。`/` を含まないファイル名はそこにあるファイルを指し、ほかの場所のファイルは拒否されます。

- `file edit cr1.set` は、同じタブの中に vendor-x のハイライト付きで [エディタ](app-editor.md) を開きます。`:w`（または Ctrl+S）で保存し、`:q` で終了すると CLI に戻ります。
- `load set cr1.set`（設定モード）はファイルを 1 行ずつ読み込みます。各行は階層の最上位からの `set` または `delete` コマンドで、空行と `#` で始まる行は飛ばされます。どれか 1 行でも誤っていれば何も読み込まれず、エラーがその行を示します。読み込んだら `show | compare` で結果を確認し、`commit` します。
- `save cr1.set` は、候補設定を `set` コマンドとしてファイルに書き出します。次の編集の出発点になります。
- `file show cr1.set` はファイルを表示し、`file list` はファイルを一覧します。

```text
noc@cr1> file edit cr1.set
noc@cr1> configure
Entering configuration mode

[edit]
noc@cr1# load set cr1.set
load complete

[edit]
noc@cr1# show | compare
```
