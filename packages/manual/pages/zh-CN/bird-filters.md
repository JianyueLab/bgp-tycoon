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
|`bgp_next_hop = ADDRESS;`|设置下一跳|
|`bgp_origin = ORIGIN_IGP;`|设置 origin：`ORIGIN_IGP`、`ORIGIN_EGP` 或 `ORIGIN_INCOMPLETE`|
|`bgp_community = -empty-;`|删除所有 community；`bgp_large_community = -empty-;` 同理|
|`bgp_community.delete([(65000, *)]);`|删除与模式匹配的 community：`*` 表示任意值，`a..b` 表示范围|
|`bgp_community = filter(bgp_community, [(65000, *)]);`|只保留与模式匹配的 community|
|`int n = 5;` / `n = 6;`|声明或设置局部变量，参见 [变量与 case](bird-filters.md#variables-and-case)|
|`case V { … }`|执行第一个与 V 匹配的标签下的分支|
|`print …;` / `printn …;`|把值写入 `/var/log/bird.log`；`printn` 不结束这一行|

路由走到过滤器末尾仍没有遇到 `accept` 或 `reject` 时会被拒绝，与 BIRD 一致，并在 `/var/log/bird.log` 中记录 `Filter NAME did not return accept nor reject. Make up your mind`。

在 export 过滤器中写 `bgp_next_hop = ADDRESS;`，邻居收到的就是这个下一跳，除非该 channel 设置了 `next hop self`。

公认 community `NO_EXPORT`（`65535:65281`，不发给 eBGP 邻居）、`NO_EXPORT_SUBCONFED`（`65535:65283`，同上）和 `NO_ADVERTISE`（`65535:65282`，不发给任何邻居）与 BIRD 一样，在 export 过滤器运行之前按路由本身检查：在 export 过滤器里添加它们不会挡住这条路由，在那里删除它们也不会放行。

在 `birdc configure`、`birdc enable`、`birdc restart`，或 BIRD 的 reload 或 restart 之后过滤器运行时，`print` 的输出以 `<INFO>` 行出现，每次最多 100 行。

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
|`bgp_local_pref > 100`|比较：对数字、地址、pair 以及 `ORIGIN_IGP` 这类常量使用 `=`、`!=`、`<`、`>`、`<=`、`>=`；`bgp_med`、`bgp_origin`、`gw` 也一样|
|`net.len <= 24`|前缀长度；`net.ip` 是前缀的地址|
|`bgp_path.len > 5`|路径中 AS 的个数；`bgp_path.first` 是邻居，`bgp_path.last` 是起源|
|`ifname = "eth1"`|路由从该接口出去|
|`defined(bgp_med)`|该属性已设置；空路径或空 community 列表视为未设置|
|`bgp_community ~ [(65000, *)]`|路由带有与模式匹配的 community|
|`NAME()`|有返回值的函数返回 true|

用 `&&`、`||`、`!` 和括号组合条件。`!~` 和 `!=` 表示不匹配。

路由来源：`RTS_STATIC`、`RTS_DEVICE`（来自 `protocol direct`）、`RTS_BGP`、`RTS_OSPF`（区域内的 OSPF 路由）和 `RTS_OSPF_IA`（来自其他区域的 OSPF 路由）。`RTS_STATIC_DEVICE`、`RTS_OSPF_EXT1` 和 `RTS_OSPF_EXT2` 会被接受，但不匹配任何路由：游戏中 `protocol static` 没有接口路由，OSPF 也没有外部路由。

在没有这些属性的路由上，`bgp_med`、`bgp_next_hop`，以及非 BGP 路由上的 `bgp_local_pref` 和 `bgp_origin` 都是未设置的：未设置的属性比任何值都小，所以 `<` 为真、`>` 为假：`bgp_med < 100` 会接受所有没有 MED 的路由。请先用 `defined(…)` 检查。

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

函数接受带类型的参数（用 `,` 或 `;` 分隔），也可以返回值；参数后的 `-> TYPE` 写出返回的类型。返回 `bool` 的函数可以作为条件。函数可以不经过 `return` 就结束，这时调用没有值。没有返回值的函数执行语句；把有返回值的函数当作语句调用时，返回值被丢弃。函数中的 `accept` 或 `reject` 会结束整个过滤器。函数不能调用自己。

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

## 变量与 case {#variables-and-case}

局部变量可以在过滤器或函数中的任何位置声明，并可带初始值，类型有 `int`、`bool`、`ip`、`prefix`、`pair`、`quad`、`string`、`clist`、`lclist` 和 `bgppath`。变量在所在块结束前可见，初始为零、false、`0.0.0.0` 或空。`case` 执行第一个匹配的标签下的语句：标签可以是一个值、用逗号分隔的多个值或范围 `a..b`，`else` 接住其余情况。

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

## 过滤器中的错误 {#errors-in-filters}

类型错误是配置错误，使用 BIRD 的措辞，例如 `bgp_local_pref = 10.0.0.1;` 会报 `Argument 1 of EA_SET must be of type int, got type ip`；之前的配置继续运行。有些错误要等路由经过时才显现：比较无法比较的值（`Can't compare values of incompatible types`），或对没有 AS path 的路由做 `roa_check`。这时 BIRD 拒绝该路由，并在 `/var/log/bird.log` 中记录 `<ERR> filters, line N: MESSAGE`。

不支持：算术运算（`+`、`-`、`*`、`/`）、`for`、递归、`proto = "name"` 以外的 `proto` 用法，以及 [不支持的 BIRD 功能](bird-unsupported.md#filters) 中列出的属性。
