---
title: BIRD のフィルター、関数、定数
section: BIRD reference
order: 4
topics: bird-filters, filter
---
フィルターは、BGP セッションがどの経路をインポート・エクスポートするかを決め、途中で属性を変更することもできます。

## フィルターの置き場所 {#where-filters-go}

BGP チャネルの中に書きます。

```text
import all;                     # accept every route
import none;                    # accept nothing
import filter NAME;             # a named filter
import filter { … };            # an inline filter
import where CONDITION;         # accept the routes that match
```

`export` も同じ形を取ります。`where C` は `filter { if C then accept; reject; }` の省略形です。

## フィルターのステートメント {#filter-statements}

```bird
filter from_customer {
  if net ~ [ 31.172.1.0/24{24,24} ] then {
    bgp_local_pref = 150;
    bgp_large_community.add((207257, 0, 100));
    accept;
  }
  reject;
}
```

|ステートメント|効果|
|---|---|
|`accept;` / `accept "text";`|経路を受け入れて終了|
|`reject;` / `reject "text";`|経路を捨てて終了|
|`if C then S; [else S;]`|C が成り立つときにステートメントまたは `{ … }` ブロックを実行|
|`bgp_local_pref = N;`|local preference を設定|
|`bgp_med = N;`|MED（multi-exit discriminator）を設定|
|`bgp_path.prepend(N);`|AS path の先頭に AS N を追加|
|`bgp_community.add((A, B));`|community を追加。`[ … ]` のリストや定数も可|
|`bgp_community.delete((A, B));`|community を削除|
|`bgp_community = add(bgp_community, (A, B));`|`.add` と同じ。`delete(…)` も同様|
|`bgp_large_community.add((A, B, C));`|large community（RFC 8092）を追加。`.delete`、`= add(…)`、`= delete(…)` は `bgp_community` と同じように使えます|
|`NAME();`|関数を実行|
|`print …;`|受け付けるが無視|

`accept` も `reject` もないままフィルターの最後に達した経路は、BIRD と同じく拒否されます。

## 条件 {#conditions}

|条件|成り立つとき|
|---|---|
|`net ~ [ … ]`|プレフィックスがプレフィックスセットに一致する|
|`net ~ 185.232.112.0/24`|プレフィックスが 185.232.112.0/24 の内側にある（それより長い任意の長さ）|
|`net = 185.232.112.0/24`|プレフィックスがちょうど 185.232.112.0/24|
|`net ~ NAME`|プレフィックスが定数のプレフィックスセットに一致する|
|`bgp_path ~ [= 25834 * =]`|AS path がパターンに一致する|
|`bgp_community ~ (A, B)`|経路がその community を持つ。`[ (A,B), … ]` も可|
|`(A, B) ~ bgp_community`|同上|
|`bgp_large_community ~ (A, B, C)`|経路がその large community を持つ。`[ (A,B,C), … ]` も可。`*` は任意の数値に一致します（例: `(207257, 666, *)`）|
|`source = RTS_STATIC`|経路がその種類のプロトコルから来た|
|`source ~ [ RTS_STATIC, RTS_DEVICE ]`|経路がそのいずれかから来た|
|`proto = "name"`|経路が指定した名前の static、direct、OSPF プロトコルから来た|
|`true`、`false`|常に、決して|
|`NAME()`|値を返す関数が true を返す|

条件は `&&`、`||`、`!` と括弧で組み合わせます。`!~` と `!=` は一致を否定します。

経路の出所: `RTS_STATIC`、`RTS_DEVICE`（`protocol direct` から）、`RTS_BGP`、`RTS_OSPF`。さらに `RTS_STATIC_DEVICE`、`RTS_OSPF_IA`、`RTS_OSPF_EXT1`、`RTS_OSPF_EXT2` があり、それぞれ主となる種類と同じ経路に一致します。

`proto = "…"` に BGP プロトコルは指定できません。代わりに AS path や community で一致させてください。

## プレフィックスセット {#prefix-sets}

プレフィックスセットは、角括弧の中にプレフィックスのパターンを並べたものです。すべての要素は同じアドレスファミリーでなければなりません。

|パターン|一致するもの|
|---|---|
|`10.0.0.0/8`|ちょうど 10.0.0.0/8|
|`10.0.0.0/8+`|10.0.0.0/8 と、その内側のすべてのより長いプレフィックス|
|`10.0.0.0/8-`|10.0.0.0/8 と、それを含むすべてのより短いプレフィックス|
|`10.0.0.0/8{16,24}`|10.0.0.0/8 の内側で長さ 16〜24 のプレフィックス|

`10.0.0.1/8` のようにホスト部のビットが立っているプレフィックスはエラーです。

## AS path パターン {#as-path-patterns}

`[= … =]` は AS path 全体に、ネイバー（左）から発信元（右）まで一致します。`*` は任意個の AS、`?` はちょうど 1 つの AS、数値はその AS に一致します。

|パターン|一致するもの|
|---|---|
|`[= =]`|空のパス。自社の経路|
|`[= 25834 =]`|ネイバー 25834 自身が発信する経路|
|`[= 25834 * =]`|25834 経由で学習した経路|
|`[= * 64999 =]`|64999 が発信した経路|
|`[= ? =]`|AS がちょうど 1 つのパス|

## 定数 {#constants}

```bird
define MY_AS = 207257;
define BOGONS = [ 0.0.0.0/8+, 10.0.0.0/8+, 127.0.0.0/8+, 169.254.0.0/16+, 172.16.0.0/12+, 192.168.0.0/16+, 224.0.0.0/3+ ];
define NO_EXPORT_UP = (207257, 0, 666);
define UPSTREAM_PATH = [= 25834 * =];

filter from_upstream {
  if net ~ BOGONS then reject;
  if bgp_path ~ UPSTREAM_PATH then bgp_local_pref = 120;
  if bgp_large_community ~ NO_EXPORT_UP then reject;
  accept;
}
```

定数は、数値、IP アドレス、プレフィックス、プレフィックスセット、community または community のリスト、AS path パターンのいずれかです。`207257 + 1` のような定数式や文字列定数はサポートされていません。

32 ビット ASN では large community（RFC 8092）を使います。標準の community は 16 ビットの数値 2 つなので、207257 のような 32 ビットの AS 番号は入りません。large community は 32 ビットの数値 3 つ `(ASN, data1, data2)` で、このページの例はこれで経路にタグを付けています。

## 関数 {#functions}

関数には引数もローカル変数もありません。関数には 2 種類あります。

値を返す関数は条件として使います。

```bird
define BOGONS = [ 10.0.0.0/8+, 192.168.0.0/16+ ];

function is_bogon() {
  if net ~ BOGONS then return true;
  return false;
}

filter in4 {
  if is_bogon() then reject;
  accept;
}
```

値を返さない関数は、属性の設定などのステートメントを実行します。

```bird
function tag_customer() {
  bgp_large_community.add((207257, 0, 100));
  bgp_local_pref = 150;
}

filter from_customer {
  tag_customer();
  accept;
}
```

1 つの関数で両方を行うことはできず、自分自身を呼び出すこともできません。

## ゲームのフィルターモデルの制限 {#limits-of-the-game-s-filter-model}

ゲームは、すべてのフィルターを一致ルールのリストに変換します。実際の運用者が書くフィルターのほとんどはこれに収まります。いくつかの形は、書き直し方のヒント付きで拒否されます。

- 条件に `||` が必要な `if` の中で経路を変更する: 別々の `if` ステートメントに分けてください。
- 同じ属性を調べる `if` の中で `bgp_path` や `bgp_community` を変更した後にステートメントがある: その分岐を `accept` か `reject` で終えてください。
- `then` の分岐が条件で調べる対象を変更した後の `else` 分岐。
- 64 通りを超える組み合わせに展開される条件。

`bgp_local_pref` と `bgp_med` に対する条件、ローカル変数、`case`、`for`、[サポートされていない BIRD の機能](bird-unsupported.md#filters) に挙げた属性はサポートされていません。
