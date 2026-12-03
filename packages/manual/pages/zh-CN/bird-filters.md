---
title: BIRD 过滤器、函数与常量
section: BIRD reference
order: 4
topics: bird-filters, filter
---
过滤器决定 BGP 会话导入和导出哪些路由，并可以在途中修改路由属性。

## 过滤器写在哪里 {#where-filters-go}

在 BGP channel 中：

```text
import all;                     # accept every route
import none;                    # accept nothing
import filter NAME;             # a named filter
import filter { … };            # an inline filter
import where CONDITION;         # accept the routes that match
```

`export` 接受相同的形式。`where C` 是 `filter { if C then accept; reject; }` 的简写。

## 过滤器语句 {#filter-statements}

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

|语句|效果|
|---|---|
|`accept;` / `accept "text";`|接受路由并停止|
|`reject;` / `reject "text";`|丢弃路由并停止|
|`if C then S; [else S;]`|C 成立时执行一条语句或一个 `{ … }` 块|
|`bgp_local_pref = N;`|设置 local-pref|
|`bgp_med = N;`|设置多出口鉴别器（MED）|
|`bgp_path.prepend(N);`|在 AS path 前端加上 AS N|
|`bgp_community.add((A, B));`|添加一个 community；也可以是 `[ … ]` 中的列表或一个常量|
|`bgp_community.delete((A, B));`|删除一个 community|
|`bgp_community = add(bgp_community, (A, B));`|与 `.add` 相同；`delete(…)` 同理|
|`bgp_large_community.add((A, B, C));`|添加一个 large community（RFC 8092）；`.delete`、`= add(…)` 和 `= delete(…)` 的用法与 `bgp_community` 相同|
|`NAME();`|执行一个函数|
|`print …;`|接受但忽略|

路由走到过滤器末尾仍没有遇到 `accept` 或 `reject` 时会被拒绝，与 BIRD 一致。

## 条件 {#conditions}

|条件|何时为真|
|---|---|
|`net ~ [ … ]`|前缀匹配该前缀集合|
|`net ~ 185.232.112.0/24`|前缀位于 185.232.112.0/24 之内（任意更长的长度）|
|`net = 185.232.112.0/24`|前缀恰好是 185.232.112.0/24|
|`net ~ NAME`|前缀匹配一个常量前缀集合|
|`bgp_path ~ [= 25834 * =]`|AS path 匹配该模式|
|`bgp_community ~ (A, B)`|路由带有该 community；也可写 `[ (A,B), … ]`|
|`(A, B) ~ bgp_community`|同上|
|`bgp_large_community ~ (A, B, C)`|路由带有该 large community；也可以写成 `[ (A,B,C), … ]`，其中 `*` 匹配任意数字，例如 `(207257, 666, *)`|
|`source = RTS_STATIC`|路由来自该类协议|
|`source ~ [ RTS_STATIC, RTS_DEVICE ]`|路由来自其中任一类|
|`proto = "name"`|路由来自指定名称的 static、direct 或 OSPF 协议|
|`true`、`false`|总是、从不|
|`NAME()`|有返回值的函数返回 true|

用 `&&`、`||`、`!` 和括号组合条件。`!~` 和 `!=` 表示不匹配。

路由来源：`RTS_STATIC`、`RTS_DEVICE`（来自 `protocol direct`）、`RTS_BGP`、`RTS_OSPF`，以及 `RTS_STATIC_DEVICE`、`RTS_OSPF_IA`、`RTS_OSPF_EXT1` 和 `RTS_OSPF_EXT2`，它们匹配的路由与各自的主类别相同。

`proto = "…"` 不能指定 BGP 协议；请改为匹配 AS path 或 community。

## 前缀集合 {#prefix-sets}

前缀集合在方括号中列出前缀模式。所有条目必须属于同一地址族。

|模式|匹配|
|---|---|
|`10.0.0.0/8`|恰好 10.0.0.0/8|
|`10.0.0.0/8+`|10.0.0.0/8 及其内部所有更长的前缀|
|`10.0.0.0/8-`|10.0.0.0/8 及所有包含它的更短前缀|
|`10.0.0.0/8{16,24}`|10.0.0.0/8 内长度为 16 到 24 的前缀|

主机位不为零的前缀（例如 `10.0.0.1/8`）是错误。

## AS path 模式 {#as-path-patterns}

`[= … =]` 匹配整条 AS path，从邻居（左）到起源（右）。`*` 匹配任意数量的 AS，`?` 恰好匹配一个，数字匹配该 AS。

|模式|匹配|
|---|---|
|`[= =]`|空路径：你自己的路由|
|`[= 25834 =]`|邻居 25834 自己起源的路由|
|`[= 25834 * =]`|经由 25834 学到的路由|
|`[= * 64999 =]`|由 64999 起源的路由|
|`[= ? =]`|恰好只有一个 AS 的路径|

## 常量 {#constants}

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

常量可以是数字、IP 地址、前缀、前缀集合、community 或 community 列表，或者 AS path 模式。不支持 `207257 + 1` 这样的常量表达式和字符串常量。

32 位 ASN 使用 large community（RFC 8092）。标准 community 由两个 16 位数字组成，放不下 207257 这样的 32 位 AS 号；large community 由三个 32 位数字组成，即 `(ASN, data1, data2)`，本页的示例就用它来标记路由。

## 函数 {#functions}

函数没有参数，也没有局部变量。函数分两种。

有返回值的函数是一个条件：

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

没有返回值的函数执行语句，例如设置属性：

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

一个函数不能两者兼有，也不能调用自身。

## 游戏过滤器模型的限制 {#limits-of-the-game-s-filter-model}

游戏会把每个过滤器转换成一组匹配规则。真实运维人员写的大多数过滤器都能放进去。少数写法会被拒绝，并附上改写提示：

- 在条件需要 `||` 的 `if` 中修改路由：拆成多个独立的 `if` 语句；
- 在测试 `bgp_path` 或 `bgp_community` 的 `if` 中修改了同一属性后还有语句：用 `accept` 或 `reject` 结束该分支；
- `then` 分支修改了条件所测试的内容之后的 `else` 分支；
- 展开后超过 64 种组合的条件。

不支持对 `bgp_local_pref` 和 `bgp_med` 的条件判断、局部变量、`case`、`for`，以及[不支持的 BIRD 功能](bird-unsupported.md#filters)中列出的属性。
