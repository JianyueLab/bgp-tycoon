# @bgp-tycoon/bird

The BIRD 2 dialect: turns a router's `bird.conf` into a `CompiledConfig` (see `@bgp-tycoon/core`) with
BIRD-style diagnostics, and runs filters with BIRD 2 semantics. Pure: no I/O, no globals, deterministic.

```ts
import { bird2 } from "@bgp-tycoon/bird";

const { config, diagnostics } = bird2.compile({ "bird.conf": text }, { locked: { rpki: false, communities: false } });
```

`config` is `null` when any diagnostic is an error; warnings keep it. Lower-level stages are exported too:
`lex`, `parse`, `check`, `compile`, `compileText`, `formatDiagnostic`.

Pipeline: `lexer.ts` → `parser.ts` (AST in `ast.ts`) → `check.ts` (names, templates, types, locked and
unsupported features; evaluates constants and set literals) → `compile.ts` (protocols and `Filter`
closures) → `interp.ts` (tree-walking filter interpreter, value semantics in `values.ts`).

## Config surface

| Statement | Notes |
|---|---|
| `router id <ipv4 \| number>;` | Missing → warning; `routerId` 0 means "use the loopback IPv4 address". |
| `define NAME = expr;` | Any constant expression, including sets. Must be defined before use. |
| `roa4 table NAME;` `roa6 table NAME;` | |
| `template bgp NAME [from T] { ... }` | Only BGP templates. |
| `protocol KIND [NAME] [from T] { ... }` | Kinds `device`, `direct`, `static`, `ospf [v2\|v3]`, `bgp`, `rpki`. Unnamed protocols get BIRD's names: `device1`, `bgp1`, `bgp2`, … per kind. |
| `filter NAME { ... }` | Old-style local declarations before `{` are accepted. |
| `function NAME(type a, type b) [-> type] { ... }` | Parameters may be separated by `,` or `;`. Functions and filters may be referenced before their definition. |

`from` copies the options of an earlier template (or BGP protocol), then the protocol's own options
override; channels of the same family merge.

| Protocol | Options |
|---|---|
| all but `device`/`rpki` | channels `ipv4 [{ ... }];` `ipv6 [{ ... }];` |
| channel | `table master4\|master6;` `import\|export all\|none\|filter NAME\|filter { ... }\|where EXPR;` `import limit N\|off [action X];` (action ignored, warning) `next hop self [switch];` (BGP only) |
| `direct` | `interface "pat", ...;` (none = `"*"`) |
| `static` | exactly one channel; `route PREFIX via IP;` `route PREFIX blackhole;` |
| `ospf` | one channel (default `ipv4` for v2, `ipv6` for v3); `area N\|IPv4 { interface "pat", ... [{ cost N; type ptp\|pointopoint\|broadcast\|bcast; stub [switch]; hello N; dead N; }]; };` |
| `bgp` | `local [IP] [as N];` `neighbor IP as N;` `source address IP;` `multihop [N];` `direct;` `rr client [switch];` `rr cluster id IPv4\|N;` `default bgp_local_pref N;` `password "s";` |
| `rpki` | `roa4 { table NAME; };` `roa6 { table NAME; };` Cache options (`remote`, `port`, `refresh`, `retry`, `expire`, `transport`, …) → warning "ignored by the game". |

Defaults (BIRD 2 user guide §3.5): channels import `all` and export `none`. eBGP channels without
`import`/`export` are `none` both ways (RFC 8212, with the warning
`RFC 8212: no filter on eBGP channel, defaulting to none`); iBGP keeps import `all` / export `none`, so an
iBGP session announces nothing without an `export` line. `default bgp_local_pref` 100. iBGP sessions are multihop (TTL 64) unless `direct`;
eBGP sessions are direct unless `multihop`. OSPF interfaces: cost 10, broadcast, hello 10, dead 4 × hello.

## Filter language

| Statement | |
|---|---|
| `if EXPR then STMT [else STMT]` | `EXPR` must be `bool`. |
| `{ STMTS }` | Block with its own variable scope. |
| `case EXPR { LABELS: STMTS ... else: STMTS }` | Labels are set items (values, `a..b`, enums, pairs); no prefixes. |
| `accept [EXPR];` `reject [EXPR];` | The message goes to the game log. `accept`/`reject` in a function ends the filter. |
| `return [EXPR];` | Functions only. |
| `print EXPR, ...;` `printn ...;` | Concatenated into one game log line. |
| `TYPE NAME [= EXPR];` | Local variable. |
| `NAME = EXPR;` | Variable or writable attribute. |
| `NAME.prepend(x);` `.add(x);` `.delete(x);` `.filter(x);` `.empty;` | Modifies the variable or attribute in place. |
| `NAME(ARGS);` | Function call. |

Types: `int` (unsigned 32-bit, wrapping), `bool`, `ip`, `prefix`, `string`, `pair`, `lc`, `enum`, `bgppath`,
`bgpmask`, `clist`, `lclist`, `int set`, `pair set`, `lc set`, `prefix set`, `enum set`.

Operators, loosest first: `||`, `&&`, `= == != < > <= >= ~ !~`, `+ -`, `* /`, unary `! -`, postfix
`.prop` / `.method(args)`. Literals: numbers (`0x` hex), `true`/`false`, IPs, prefixes, strings, pairs
`(a,b)`, large communities `(a,b,c)`, `+empty+` / `-empty-` / `---empty---`, sets `[ ... ]` (prefix
patterns `p`, `p+`, `p-`, `p{a,b}`; numbers and ranges `a..b`; pair/lc patterns with `*` and ranges;
enums), path masks `[= * 64600 ? 3..5 [1, 2] 7+ (1+2) var =]`.

`~` accepts: prefix ~ prefix set, prefix ~ prefix (more specific), ip ~ prefix, int ~ int set,
int ~ bgppath, bgppath ~ int set, bgppath ~ bgpmask, pair ~ pair set, pair ~ clist, clist ~ pair set,
lc ~ lc set, lc ~ lclist, lclist ~ lc set, enum ~ enum set, string ~ string (shell pattern).

| Attribute | Type | Write |
|---|---|---|
| `net` | prefix | read-only |
| `source` | enum (`RTS_BGP`, `RTS_OSPF`, `RTS_STATIC`, `RTS_DEVICE`) | read-only |
| `proto` | string | read-only |
| `from`, `gw` | ip | unsupported |
| `ifname` | string | unsupported |
| `bgp_path` | bgppath | yes |
| `bgp_local_pref`, `bgp_med` | int | yes |
| `bgp_next_hop` | ip | yes |
| `bgp_origin` | enum (`ORIGIN_IGP`, `ORIGIN_EGP`, `ORIGIN_INCOMPLETE`) | yes |
| `bgp_community` | clist | yes |
| `bgp_large_community` | lclist | yes |

On non-BGP routes `bgp_path` and the community lists read as empty, other `bgp_*` reads and every
`bgp_*` write are run-time errors. `bgp_med` is undefined until set.

| Property / method | On |
|---|---|
| `.len` `.first` `.last` | bgppath (`.first`/`.last` are 0 on an empty path) |
| `.len` `.ip` `.type` (`NET_IP4`/`NET_IP6`) | prefix |
| `.len` | clist, lclist |
| `.asn` `.data` / `.asn` `.data1` `.data2` | pair / lc |
| `.is_v4`, `.mask(n)` | ip |
| `.prepend(int)` `.delete(int \| int set)` `.filter(int set)` | bgppath |
| `.add(item \| list)` `.delete(item \| set \| list)` `.filter(set \| list)` | clist, lclist (`add` keeps the list sorted and unique) |

| Built-in | |
|---|---|
| `defined(ATTR)` | `bool` |
| `roa_check(TABLE)`, `roa_check(TABLE, PREFIX, ASN)` | `ROA_VALID`, `ROA_INVALID` or `ROA_UNKNOWN`; the short form uses `net` and `bgp_path.last`. Answered by `FilterContext.roaCheck`. |

Run time: each `Filter.run` works on a copy of the route. Every evaluated statement and expression node
is one step; past `ctx.maxSteps` the route is rejected with `error: "step limit exceeded"`. Falling off
the end rejects with `Filter NAME did not return accept nor reject. Make up your mind`. Run-time errors
(type errors, division by zero, undefined attributes, pair components over 65535) reject with the
message in `error`. Anonymous filters are named `(unnamed)`.

## Not supported

Valid BIRD 2 outside the subset is an `unsupported` error ("… is not supported by the game"), never a
syntax error: other protocol kinds (`kernel`, `babel`, `bfd`, `pipe`, `radv`, `rip`, `mrt`, `perf`,
`aggregator`, `l3vpn`, `bmp`); templates other than BGP; other tables and channel types (`ipv4 table`,
`vpn4`, `flow4`, `mpls`, `ipv4 multicast`, …); global options (`log`, `debug`, `include`, `attribute`,
`router id from`, …); protocol and channel options outside the tables above (`hold time`, `add paths`,
`graceful restart`, `interface` in BGP, OSPF `authentication`, area `stub`/`nssa`, `type nbma`, …);
constants in protocol options (`local as MYAS`); static routes via interfaces, multipath or
`unreachable`/`prohibit`; IPv6 zone identifiers; `for` loops; attributes such as `bgp_ext_community`,
`igp_metric`, `ospf_metric1`; writing `gw`, `from`, `ifname`; types `quad`, `ec`, `rd`, `bytestring`,
`eclist` and their sets; `.min`, `.max`, `.last_nonaggregated`; functions `unset`, `format`,
`aspa_check*` and the function forms `prepend()`, `add()`, `delete()`.

Locked features (`CompileOptions.locked`) give `locked` errors: `roa_check` when `rpki` is locked; pair and
large-community literals and sets, empty community lists, `bgp_community`, `bgp_large_community` and the
community types when `communities` is locked.

## Diagnostics

`bird.conf:LINE:COL message`, 1-based, from `formatDiagnostic`. Kinds: `syntax`
(`syntax error, unexpected '}'`, `syntax error, unexpected end of file`, lexer errors), `semantic`
(`Unknown filter X`, `Duplicate protocol name X`, `Type mismatch: …`, BIRD's BGP/static messages),
`unsupported`, `locked`. Diagnostics are sorted by position. After a syntax error the parser skips to
the next `;` or `}` at the same depth and continues, so independent syntax errors are all reported; the
semantic checker then does not run (it would only report follow-on errors).

## Golden tests

`test/golden/<name>.conf` compiles to `test/golden/<name>.out`: the diagnostics with
`[severity kind]`, then the config as JSON (addresses as text, filters as `{"filter": NAME}`) or
`config: null`. A first line `# locked: rpki, communities` locks features. To add a case, write the
`.conf`, run `UPDATE_GOLDEN=1 bun test packages/bird/test/golden.test.ts`, and review the new `.out`
before committing.
