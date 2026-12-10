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
|`bgp_next_hop = ADDRESS;`|Set the next hop|
|`bgp_origin = ORIGIN_IGP;`|Set the origin: `ORIGIN_IGP`, `ORIGIN_EGP` or `ORIGIN_INCOMPLETE`|
|`bgp_community = -empty-;`|Remove every community; `bgp_large_community = -empty-;` likewise|
|`bgp_community.delete([(65000, *)]);`|Remove the communities a pattern matches: `*` is any value, `a..b` a range|
|`bgp_community = filter(bgp_community, [(65000, *)]);`|Keep only the communities a pattern matches|
|`int n = 5;` / `n = 6;`|Declare or set a local variable; see [Variables and case](bird-filters.md#variables-and-case)|
|`case V { … }`|Run the branch of the first label that matches V|
|`print …;` / `printn …;`|Write the values to `/var/log/bird.log`; `printn` does not end the line|

A route that reaches the end of a filter without `accept` or `reject` is rejected, as in BIRD, and `/var/log/bird.log` gets `Filter NAME did not return accept nor reject. Make up your mind`.

In an export filter, `bgp_next_hop = ADDRESS;` is what the neighbour receives, unless the channel has `next hop self`.

The well-known communities `NO_EXPORT` (`65535:65281`, not sent over eBGP), `NO_EXPORT_SUBCONFED` (`65535:65283`, likewise) and `NO_ADVERTISE` (`65535:65282`, sent to nobody) are checked on the route before the export filter runs, as in BIRD: adding one in the export filter does not stop that route, and deleting one there does not release it.

`print` output appears as `<INFO>` lines when the filter runs after `birdc configure`, `birdc enable`, `birdc restart`, or a reload or restart of BIRD: at most 100 lines each time.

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
|`bgp_local_pref > 100`|a comparison: `=`, `!=`, `<`, `>`, `<=`, `>=` on numbers, addresses, pairs and constants such as `ORIGIN_IGP`; also `bgp_med`, `bgp_origin`, `gw`|
|`net.len <= 24`|the prefix length; `net.ip` is the prefix's address|
|`bgp_path.len > 5`|the number of ASes in the path; `bgp_path.first` is the neighbour, `bgp_path.last` the origin|
|`ifname = "eth1"`|the route leaves by that interface|
|`defined(bgp_med)`|the attribute is set; an empty path or community list counts as not set|
|`bgp_community ~ [(65000, *)]`|the route has a community the pattern matches|
|`NAME()`|a function that returns a value returns true|

Combine conditions with `&&`, `||`, `!` and parentheses. `!~` and `!=` negate a match.

Route sources: `RTS_STATIC`, `RTS_DEVICE` (from `protocol direct`), `RTS_BGP`, `RTS_OSPF` (OSPF routes inside the area) and `RTS_OSPF_IA` (OSPF routes from another area). `RTS_STATIC_DEVICE`, `RTS_OSPF_EXT1` and `RTS_OSPF_EXT2` are accepted but match nothing: the game has no interface routes in `protocol static` and no OSPF external routes.

On a route without them, `bgp_med`, `bgp_next_hop`, and on non-BGP routes `bgp_local_pref` and `bgp_origin`, are not set. An unset attribute compares as smaller than any value, so `<` is true and `>` is false: `bgp_med < 100` accepts every route without a MED. Test `defined(…)` first.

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

A function takes typed arguments, separated by `,` or `;`, and may return a value; `-> TYPE` after the arguments names the type it returns. A function that returns `bool` is a condition. A function may end without reaching `return`; the call then has no value. One without a return value runs statements; called with a value, the value is dropped. `accept` or `reject` inside a function ends the whole filter. A function cannot call itself.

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

## Variables and case

Declare a local variable anywhere in a filter or function, with an optional starting value: `int`, `bool`, `ip`, `prefix`, `pair`, `quad`, `string`, `clist`, `lclist` or `bgppath`. It is visible to the end of its block and starts at zero, false, `0.0.0.0` or empty. `case` runs the statements of the first label that matches: a value, several values separated by commas, or a range `a..b`; `else` catches the rest.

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

## Errors in filters

Type mistakes are configuration errors in BIRD's words, for example `Argument 1 of EA_SET must be of type int, got type ip` for `bgp_local_pref = 10.0.0.1;`; the previous configuration keeps running. Some mistakes only show when a route passes: comparing values that cannot be compared (`Can't compare values of incompatible types`), or `roa_check` on a route without an AS path. BIRD then rejects that route and logs `<ERR> filters, line N: MESSAGE` in `/var/log/bird.log`.

Not supported: arithmetic (`+`, `-`, `*`, `/`), `for`, recursion, `proto` other than `proto = "name"`, and the attributes in [Unsupported BIRD features](bird-unsupported.md#filters).
