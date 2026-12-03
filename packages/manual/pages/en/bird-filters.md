---
title: BIRD filters, functions and constants
section: BIRD reference
order: 4
topics: bird-filters, filter
---
Filters decide which routes a BGP session imports and exports, and can change their attributes on the way.

## Where filters go

In a BGP channel:

```text
import all;                     # accept every route
import none;                    # accept nothing
import filter NAME;             # a named filter
import filter { … };            # an inline filter
import where CONDITION;         # accept the routes that match
```

`export` takes the same forms. `where C` is short for `filter { if C then accept; reject; }`.

## Filter statements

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

|Statement|Effect|
|---|---|
|`accept;` / `accept "text";`|Take the route and stop|
|`reject;` / `reject "text";`|Drop the route and stop|
|`if C then S; [else S;]`|Run a statement or a `{ … }` block when C holds|
|`bgp_local_pref = N;`|Set the local preference|
|`bgp_med = N;`|Set the multi-exit discriminator (MED)|
|`bgp_path.prepend(N);`|Add AS N to the front of the AS path|
|`bgp_community.add((A, B));`|Add a community; also a list in `[ … ]` or a constant|
|`bgp_community.delete((A, B));`|Remove a community|
|`bgp_community = add(bgp_community, (A, B));`|The same as `.add`; `delete(…)` likewise|
|`bgp_large_community.add((A, B, C));`|Add a large community (RFC 8092); `.delete`, `= add(…)` and `= delete(…)` work as for `bgp_community`|
|`NAME();`|Run a function|
|`print …;`|Accepted and ignored|

A route that reaches the end of a filter without `accept` or `reject` is rejected, as in BIRD.

## Conditions

|Condition|True when|
|---|---|
|`net ~ [ … ]`|the prefix matches the prefix set|
|`net ~ 185.232.112.0/24`|the prefix is inside 185.232.112.0/24 (any longer length)|
|`net = 185.232.112.0/24`|the prefix is exactly 185.232.112.0/24|
|`net ~ NAME`|the prefix matches a constant prefix set|
|`bgp_path ~ [= 25834 * =]`|the AS path matches the pattern|
|`bgp_community ~ (A, B)`|the route has the community; also `[ (A,B), … ]`|
|`(A, B) ~ bgp_community`|the same|
|`bgp_large_community ~ (A, B, C)`|the route has the large community; also `[ (A,B,C), … ]`, where `*` matches any number, as in `(207257, 666, *)`|
|`source = RTS_STATIC`|the route came from that kind of protocol|
|`source ~ [ RTS_STATIC, RTS_DEVICE ]`|the route came from any of them|
|`proto = "name"`|the route came from the named static, direct or OSPF protocol|
|`true`, `false`|always, never|
|`NAME()`|a function that returns a value returns true|

Combine conditions with `&&`, `||`, `!` and parentheses. `!~` and `!=` negate a match.

Route sources: `RTS_STATIC`, `RTS_DEVICE` (from `protocol direct`), `RTS_BGP`, `RTS_OSPF`, plus `RTS_STATIC_DEVICE`, `RTS_OSPF_IA`, `RTS_OSPF_EXT1` and `RTS_OSPF_EXT2`, which match the same routes as their main kind.

`proto = "…"` cannot name a BGP protocol; match on the AS path or communities instead.

## Prefix sets

A prefix set lists prefix patterns in square brackets. All entries must be of one address family.

|Pattern|Matches|
|---|---|
|`10.0.0.0/8`|exactly 10.0.0.0/8|
|`10.0.0.0/8+`|10.0.0.0/8 and every longer prefix inside it|
|`10.0.0.0/8-`|10.0.0.0/8 and every shorter prefix containing it|
|`10.0.0.0/8{16,24}`|prefixes inside 10.0.0.0/8 of length 16 to 24|

A prefix with host bits set, such as `10.0.0.1/8`, is an error.

## AS path patterns

`[= … =]` matches the whole AS path, from the neighbour (left) to the origin (right). `*` matches any number of ASes, `?` exactly one, and a number that AS.

|Pattern|Matches|
|---|---|
|`[= =]`|an empty path: your own routes|
|`[= 25834 =]`|routes the neighbour 25834 originates itself|
|`[= 25834 * =]`|routes learned through 25834|
|`[= * 64999 =]`|routes originated by 64999|
|`[= ? =]`|paths of exactly one AS|

## Constants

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

A constant is a number, an IP address, a prefix, a prefix set, a community or a list of communities, or an AS path pattern. Constant expressions such as `207257 + 1` and string constants are not supported.

32-bit ASNs use large communities (RFC 8092). A standard community holds two 16-bit numbers, so a 32-bit AS number such as 207257 does not fit in one; a large community holds three 32-bit numbers, `(ASN, data1, data2)`, and the examples on this page tag routes with them.

## Functions

A function has no arguments and no local variables. There are two kinds.

A function that returns a value is a condition:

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

A function without a returned value runs statements, such as setting attributes:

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

A function cannot do both, and cannot call itself.

## Limits of the game's filter model

The game turns every filter into a list of match rules. Most filters that real operators write fit. A few shapes are refused with a hint on how to rewrite them:

- changing the route inside an `if` whose condition needs `||`: split it into separate `if` statements,
- a statement after changing `bgp_path` or `bgp_community` inside an `if` that tests the same attribute: end that branch with `accept` or `reject`,
- an `else` branch after the `then` branch changed what the condition tests,
- conditions that expand to more than 64 combinations.

Conditions on `bgp_local_pref` and `bgp_med`, local variables, `case`, `for`, and the attributes in [Unsupported BIRD features](bird-unsupported.md#filters) are not supported.
