---
title: BIRD の設定
section: BIRD reference
order: 1
topics: bird, bird.conf, include
---
`linux-bird` ルーターでは BIRD 2 が動いています。設定ファイルは `/etc/bird/bird.conf` です。ゲームは BIRD 2 のサブセットを理解します。このページ群に載っているものはすべて実際の BIRD と同じように動作し、実際の BIRD にあってゲームがモデル化していないものは、`not supported by the game` で終わるメッセージとともに拒否されます。[サポートされていない BIRD の機能](bird-unsupported.md) を参照してください。

## 設定の適用 {#applying-a-configuration}

ファイルを編集してから `birdc configure` を実行します。BIRD はファイル全体を読み込みます。エラーがあれば、行と列を含むメッセージを 1 つ表示して `/var/log/bird.log` に書き込み、以前の設定で動作を続けます。

```text
root@r1:~# birdc configure
BIRD 2.15 ready.
Reading configuration from /etc/bird/bird.conf
/etc/bird/bird.conf:12:3 syntax error, unexpected '}'
```

`birdc configure check` はファイルのチェックだけを行います。`systemctl reload bird` は `birdc configure` と同じです。[birdc](cmd-birdc.md) を参照してください。

## 構造 {#structure}

設定はステートメントの並びで、各ステートメントは `;` か `{ … }` ブロックで終わります。

|ステートメント|用途|ページ|
|---|---|---|
|`router id A.B.C.D;`|OSPF と BGP でのルーターの識別子|下記|
|`define NAME = value;`|名前付きの定数|[フィルター](bird-filters.md#constants)|
|`filter NAME { … }`|インポートまたはエクスポートのフィルター|[フィルター](bird-filters.md)|
|`function NAME() { … }`|再利用できるフィルターの部品|[フィルター](bird-filters.md#functions)|
|`protocol TYPE [NAME] { … }`|ルーティングプロトコルのインスタンス|[プロトコル](bird-protocols.md)、[BGP](bird-bgp.md)|
|`template TYPE NAME { … }`|共有するプロトコル設定|[BGP](bird-bgp.md#templates)|
|`include "PATH";`|別のファイルをここに挿入する|[下記](#include)|

シンボル（定数、フィルター、関数、テンプレート、プロトコル）は 1 つの名前空間を共有し、使う前に定義しなければなりません。`log`、`debug`、`timeformat`、`watchdog` ステートメントは受け付けられますが無視されます。

コメントは `#` から行末まで、または `/* … */` で囲みます。

## インクルード {#include}

`include "PATH";` という形の行は、ファイル PATH の内容に置き換えられます。その場所に直接書いたのと同じ扱いです。`{ … }` ブロックの中も含めてどこにでも置けますが、1 行に単独で書く必要があります。前に置けるのはスペースだけです。

- 相対パスの PATH は、それをインクルードするファイルがあるディレクトリが基準です。たとえば `/etc/bird/bird.conf` の中の `include "peers/upstream-a.conf";` は `/etc/bird/peers/upstream-a.conf` を読み込みます。
- PATH にはワイルドカード `*`（任意の文字列）と `?`（任意の 1 文字）を使えます。どちらも `/` や先頭の `.` にはマッチしません。マッチしたファイルは名前順にインクルードされます。何にもマッチしないパターンはエラーになりません。
- ワイルドカードを含まない PATH は存在しなければならず、存在しないと設定は `Unable to open included file PATH: No such file or directory` で失敗します。
- インクルードされたファイルからさらに別のファイルをインクルードできます。深さは `bird.conf` を含めて 8 ファイルまでです。それより深い入れ子や、結果的に自分自身をインクルードするファイルは `Max include depth reached` で失敗します。
- インクルードされたファイル内のエラーは、そのファイルのパス、行、列とともに報告されます。

```text
# /etc/bird/bird.conf
router id 10.255.0.1;
protocol device {}
include "peers/*.conf";

# /etc/bird/peers/upstream-a.conf
protocol bgp upstream_a {
  local as 64512;
  neighbor 198.51.100.0 as 64600;
  ipv4 { import all; export none; };
}
```

このファイルで `local as 64512` の後の `;` が抜けていると、次のようになります。

```text
root@r1:~# mkdir /etc/bird/peers
root@r1:~# vi /etc/bird/peers/upstream-a.conf
root@r1:~# birdc configure
BIRD 2.15 ready.
Reading configuration from /etc/bird/bird.conf
/etc/bird/peers/upstream-a.conf:3:3 syntax error, unexpected 'neighbor', expecting ';'
```

`birdc configure` は実行時にインクルードされたファイルを読み込み、適用した設定と一緒にそれぞれのコピーを保存します。そのため、インクルードされたファイルを編集しても、次に `birdc configure` を実行するまで何も変わりません。

## ルーター ID {#router-id}

```bird
router id 10.255.0.1;
```

ルーター ID は、ルーターを識別する IPv4 アドレスです。`router id` がない場合、BIRD は `127.0.0.0/8` を除くいずれかのインターフェース上で最も小さい IPv4 アドレスを使います。それもなければ、設定は `Cannot determine router ID, please configure it manually` で失敗します。インターフェースが変わってもルーター ID が変わらないよう、ループバックアドレスを明示的に設定してください。

## このマニュアルの例で使うアドレス {#example-addresses-in-this-manual}

このマニュアルの設定例は、次のアドレスを持つルーターを前提としており、すべての例がこれに対して検証されています。

|インターフェース|アドレス|
|---|---|
|`lo`|`10.255.0.1/32`、`2001:db8:100::1/128`|
|`eth1`|`198.51.100.1/31`、`2001:db8:ffff::1/127`（upstream A）|
|`eth2`|`198.51.100.3/31`、`2001:db8:ffff::3/127`（upstream B）|
|`eth3`|`10.0.12.0/31`、`fd00:12::/127`（r2 へのリンク）|

## 完全な例 {#a-complete-example}

```bird
router id 10.255.0.1;

define OWN4 = [ 203.0.113.0/24 ];

protocol device {}
protocol direct { ipv4; ipv6; interface "lo"; }
protocol kernel { ipv4 { export all; }; }

protocol static {
  ipv4;
  route 203.0.113.0/24 blackhole;
}

filter to_upstream {
  if net ~ OWN4 then accept;
  reject;
}

protocol bgp upstream_a {
  local as 64512;
  neighbor 198.51.100.0 as 64600;
  ipv4 { import all; export filter to_upstream; };
}
```
