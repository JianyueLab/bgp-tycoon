---
title: BIRD 過濾器、函式與常數
section: BIRD reference
order: 4
topics: bird-filters, filter
---
過濾器決定 BGP 會話匯入和匯出哪些路由，並能在途中修改其屬性。

## 過濾器放在哪裡 {#where-filters-go}

在 BGP channel 中：

```text
import all;                     # accept every route
import none;                    # accept nothing
import filter NAME;             # a named filter
import filter { … };            # an inline filter
import where CONDITION;         # accept the routes that match
```

`export` 接受相同的寫法。`where C` 是 `filter { if C then accept; reject; }` 的簡寫。

## 過濾器陳述式 {#filter-statements}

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

|陳述式|效果|
|---|---|
|`accept;` / `accept "text";`|接受路由並停止|
|`reject;` / `reject "text";`|丟棄路由並停止|
|`if C then S; [else S;]`|C 成立時執行一個陳述式或 `{ … }` 區塊|
|`bgp_local_pref = N;`|設定 local preference|
|`bgp_med = N;`|設定多出口鑑別值（MED）|
|`bgp_path.prepend(N);`|在 AS path 前端加上 AS N|
|`bgp_community.add((A, B));`|加上一個 community（路由標記）；也可以是 `[ … ]` 清單或常數|
|`bgp_community.delete((A, B));`|移除一個 community|
|`bgp_community = add(bgp_community, (A, B));`|與 `.add` 相同；`delete(…)` 亦同|
|`bgp_large_community.add((A, B, C));`|加入一個 large community（RFC 8092）；`.delete`、`= add(…)` 與 `= delete(…)` 的用法與 `bgp_community` 相同|
|`NAME();`|執行函式|
|`print …;`|接受但忽略|

路由走到過濾器結尾仍未遇到 `accept` 或 `reject`，就會被拒絕，與 BIRD 相同。

## 條件 {#conditions}

|條件|成立時機|
|---|---|
|`net ~ [ … ]`|前綴符合前綴集合|
|`net ~ 185.232.112.0/24`|前綴位於 185.232.112.0/24 之內（任何更長的長度）|
|`net = 185.232.112.0/24`|前綴恰好是 185.232.112.0/24|
|`net ~ NAME`|前綴符合某個常數前綴集合|
|`bgp_path ~ [= 25834 * =]`|AS path 符合該樣式|
|`bgp_community ~ (A, B)`|路由帶有該 community；也可以是 `[ (A,B), … ]`|
|`(A, B) ~ bgp_community`|同上|
|`bgp_large_community ~ (A, B, C)`|路由帶有該 large community；也可以寫成 `[ (A,B,C), … ]`，其中 `*` 符合任意數字，例如 `(207257, 666, *)`|
|`source = RTS_STATIC`|路由來自該類協定|
|`source ~ [ RTS_STATIC, RTS_DEVICE ]`|路由來自其中任一類|
|`proto = "name"`|路由來自指定名稱的 static、direct 或 OSPF 協定|
|`true`、`false`|永遠、永不|
|`NAME()`|有回傳值的函式回傳 true|

用 `&&`、`||`、`!` 和括號組合條件。`!~` 和 `!=` 表示不符合。

路由來源：`RTS_STATIC`、`RTS_DEVICE`（來自 `protocol direct`）、`RTS_BGP`、`RTS_OSPF`，以及 `RTS_STATIC_DEVICE`、`RTS_OSPF_IA`、`RTS_OSPF_EXT1` 和 `RTS_OSPF_EXT2`，後面這幾個與其主類別比對到的路由相同。

`proto = "…"` 不能指定 BGP 協定；請改用 AS path 或 community 比對。

## 前綴集合 {#prefix-sets}

前綴集合以方括號列出前綴樣式。所有項目必須屬於同一個位址族。

|樣式|符合|
|---|---|
|`10.0.0.0/8`|恰好是 10.0.0.0/8|
|`10.0.0.0/8+`|10.0.0.0/8 及其內所有更長的前綴|
|`10.0.0.0/8-`|10.0.0.0/8 及所有包含它的更短前綴|
|`10.0.0.0/8{16,24}`|10.0.0.0/8 之內長度 16 到 24 的前綴|

主機位元不為零的前綴，例如 `10.0.0.1/8`，屬於錯誤。

## AS path 樣式 {#as-path-patterns}

`[= … =]` 比對整條 AS path，從鄰居（左）到起源（右）。`*` 比對任意數量的 AS，`?` 恰好一個，數字則比對該 AS。

|樣式|符合|
|---|---|
|`[= =]`|空路徑：你自己的路由|
|`[= 25834 =]`|鄰居 25834 自己發起的路由|
|`[= 25834 * =]`|經由 25834 學到的路由|
|`[= * 64999 =]`|由 64999 發起的路由|
|`[= ? =]`|恰好只有一個 AS 的路徑|

## 常數 {#constants}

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

常數可以是數字、IP 位址、前綴、前綴集合、community 或 community 清單，或 AS path 樣式。不支援 `207257 + 1` 這類常數運算式及字串常數。

32 位元 ASN 使用 large community（RFC 8092）。標準 community 由兩個 16 位元數字組成，放不下 207257 這樣的 32 位元 AS 號碼；large community 由三個 32 位元數字組成，即 `(ASN, data1, data2)`，本頁的範例就用它來標記路由。

## 函式 {#functions}

函式沒有參數，也沒有區域變數。函式分為兩種。

有回傳值的函式是一個條件：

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

沒有回傳值的函式會執行陳述式，例如設定屬性：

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

函式不能兩者兼具，也不能呼叫自己。

## 遊戲過濾器模型的限制 {#limits-of-the-game-s-filter-model}

遊戲會把每個過濾器轉成一串比對規則。實際營運人員寫的過濾器大多都符合。少數寫法會被拒絕，並附上改寫建議：

- 在條件需要 `||` 的 `if` 中修改路由：拆成多個獨立的 `if` 陳述式，
- 在測試 `bgp_path` 或 `bgp_community` 的 `if` 中修改同一個屬性後還有其他陳述式：以 `accept` 或 `reject` 結束該分支，
- `then` 分支已修改條件所測試的內容，之後又有 `else` 分支，
- 展開後超過 64 種組合的條件。

不支援對 `bgp_local_pref` 和 `bgp_med` 的條件、區域變數、`case`、`for`，以及[不支援的 BIRD 功能](bird-unsupported.md#filters)中列出的屬性。
