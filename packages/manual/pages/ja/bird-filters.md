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
|`bgp_next_hop = ADDRESS;`|ネクストホップを設定する|
|`bgp_origin = ORIGIN_IGP;`|オリジンを設定する: `ORIGIN_IGP`、`ORIGIN_EGP`、`ORIGIN_INCOMPLETE`|
|`bgp_community = -empty-;`|community をすべて取り除く。`bgp_large_community = -empty-;` も同様|
|`bgp_community.delete([(65000, *)]);`|パターンに一致する community を取り除く。`*` は任意の値、`a..b` は範囲|
|`bgp_community = filter(bgp_community, [(65000, *)]);`|パターンに一致する community だけを残す|
|`int n = 5;` / `n = 6;`|ローカル変数を宣言または設定する。[変数と case](bird-filters.md#variables-and-case) を参照|
|`case V { … }`|V に一致する最初のラベルの分岐を実行する|
|`print …;` / `printn …;`|値を `/var/log/bird.log` に書く。`printn` は行を終えない|

`accept` も `reject` もないままフィルターの最後に達した経路は、BIRD と同じく拒否され、`/var/log/bird.log` に `Filter NAME did not return accept nor reject. Make up your mind` が記録されます。

エクスポートフィルターで `bgp_next_hop = ADDRESS;` を設定すると、チャネルに `next hop self` がない限り、ネイバーはその値を受け取ります。

ウェルノウン community の `NO_EXPORT`（`65535:65281`、eBGP には送らない）、`NO_EXPORT_SUBCONFED`（`65535:65283`、同じ）、`NO_ADVERTISE`（`65535:65282`、どこにも送らない）は、BIRD と同じくエクスポートフィルターの前に経路に対して確認されます。エクスポートフィルターで追加してもその経路は止まらず、そこで削除しても送られるようにはなりません。

`print` の出力は、`birdc configure`、`birdc enable`、`birdc restart`、または BIRD の reload や restart の後にフィルターが動いたとき、`<INFO>` 行として現れます。1 回につき最大 100 行です。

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
|`bgp_local_pref > 100`|比較: 数値、アドレス、ペア、`ORIGIN_IGP` などの定数に対する `=`、`!=`、`<`、`>`、`<=`、`>=`。`bgp_med`、`bgp_origin`、`gw` も同様|
|`net.len <= 24`|プレフィックス長。`net.ip` はプレフィックスのアドレス|
|`bgp_path.len > 5`|パス中の AS の数。`bgp_path.first` はネイバー、`bgp_path.last` はオリジン|
|`ifname = "eth1"`|経路がそのインターフェースから出る|
|`defined(bgp_med)`|属性が設定されている。空のパスや community リストは未設定とみなす|
|`bgp_community ~ [(65000, *)]`|パターンに一致する community を経路が持つ|
|`NAME()`|値を返す関数が true を返す|

条件は `&&`、`||`、`!` と括弧で組み合わせます。`!~` と `!=` は一致を否定します。

経路のソース: `RTS_STATIC`、`RTS_DEVICE`（`protocol direct` から）、`RTS_BGP`、`RTS_OSPF`（エリア内の OSPF 経路）、`RTS_OSPF_IA`（別のエリアからの OSPF 経路）。`RTS_STATIC_DEVICE`、`RTS_OSPF_EXT1`、`RTS_OSPF_EXT2` は受け付けますが、どの経路にも一致しません。ゲームには `protocol static` のインターフェース経路も OSPF の外部経路もないためです。

その属性を持たない経路では、`bgp_med`、`bgp_next_hop`、そして BGP 以外の経路では `bgp_local_pref` と `bgp_origin` が未設定です。未設定の属性はどの値よりも小さいものとして比較されるため、`<` は真、`>` は偽になります。`bgp_med < 100` は MED のない経路をすべて受け入れます。先に `defined(…)` で確かめてください。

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

関数は型付きの引数（`,` または `;` で区切る）を取り、値を返すこともできます。引数の後の `-> TYPE` で返す型を示します。`bool` を返す関数は条件になります。関数は `return` に達しないまま終わることもでき、その場合の呼び出しは値を持ちません。値を返さない関数はステートメントを実行します。値を返す関数を文として呼ぶと、値は捨てられます。関数の中の `accept` や `reject` はフィルター全体を終えます。関数は自分自身を呼べません。

```bird
define BOGONS = [ 10.0.0.0/8+, 192.168.0.0/16+ ];

function is_bogon(prefix p) -> bool {
  return p ~ BOGONS;
}

function prefer(int n) {
  bgp_local_pref = n;
}

filter from_customer {
  if is_bogon(net) then reject;
  prefer(150);
  accept;
}
```

## 変数と case {#variables-and-case}

ローカル変数はフィルターや関数のどこでも宣言でき、初期値も付けられます。型は `int`、`bool`、`ip`、`prefix`、`pair`、`quad`、`string`、`clist`、`lclist`、`bgppath` です。変数はそのブロックの終わりまで見え、ゼロ、false、`0.0.0.0`、または空から始まります。`case` は一致する最初のラベルのステートメントを実行します。ラベルは値、カンマで区切った複数の値、または範囲 `a..b` で、`else` が残りを受けます。

```bird
define OURS = [ (207257, 100, *) ];

filter from_upstream {
  int limit = 8;
  if bgp_path.len > limit || net.len > 24 then reject;
  case bgp_path.first {
    25834: bgp_local_pref = 200;
    64601..64610: bgp_local_pref = 150;
    else: bgp_local_pref = 100;
  }
  if defined(bgp_med) && bgp_med > 100 then bgp_med = 100;
  bgp_community.delete([(25834, *)]);
  if bgp_large_community ~ OURS then bgp_origin = ORIGIN_IGP;
  printn "from upstream: ", net;
  accept;
}
```

## フィルターのエラー {#errors-in-filters}

型の誤りは、BIRD の文言による設定エラーです。たとえば `bgp_local_pref = 10.0.0.1;` は `Argument 1 of EA_SET must be of type int, got type ip` になり、前の設定が動き続けます。経路が通ったときに初めてわかる誤りもあります。比較できない値どうしの比較（`Can't compare values of incompatible types`）や、AS path のない経路に対する `roa_check` です。BIRD はその経路を拒否し、`/var/log/bird.log` に `<ERR> filters, line N: MESSAGE` を書きます。

サポートされていないもの: 算術演算（`+`、`-`、`*`、`/`）、`for`、再帰、`proto = "name"` 以外の `proto`、[サポートされていない BIRD の機能](bird-unsupported.md#filters) にある属性。
