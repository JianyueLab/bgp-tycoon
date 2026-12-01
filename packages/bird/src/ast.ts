import type { Af, IpAddr, Prefix } from "@bgp-tycoon/core";

export interface Pos { line: number; col: number }

/** Type names as written in declarations; `X set` is one name. Unsupported BIRD types are kept so the checker can name them. */
export type TypeName =
  | "int" | "bool" | "ip" | "prefix" | "string" | "pair" | "quad" | "lc" | "ec" | "rd" | "enum" | "bytestring"
  | "bgppath" | "bgpmask" | "clist" | "eclist" | "lclist"
  | "int set" | "pair set" | "prefix set" | "lc set" | "quad set" | "ip set" | "ec set" | "rd set" | "enum set" | "string set";

/** `=` is equality (BIRD writes `a = b`; `==` is accepted as a synonym). */
export type BinaryOp = "||" | "&&" | "=" | "!=" | "<" | ">" | "<=" | ">=" | "~" | "!~" | "+" | "-" | "*" | "/";

export type Expr =
  | { k: "num"; pos: Pos; v: number }
  | { k: "bool"; pos: Pos; v: boolean }
  | { k: "ip"; pos: Pos; v: IpAddr }
  | { k: "prefix"; pos: Pos; v: Prefix }
  | { k: "str"; pos: Pos; v: string }
  /** `+empty+` (bgppath), `-empty-` (clist), `---empty---` (lclist). */
  | { k: "empty"; pos: Pos; t: "bgppath" | "clist" | "lclist" }
  | { k: "pair"; pos: Pos; a: Expr; b: Expr }
  | { k: "lc"; pos: Pos; a: Expr; b: Expr; c: Expr }
  | { k: "set"; pos: Pos; items: SetItem[] }
  | { k: "mask"; pos: Pos; items: MaskItem[] }
  /** Variable, constant, route attribute, enum value or ROA table. */
  | { k: "name"; pos: Pos; name: string }
  | { k: "unary"; pos: Pos; op: "!" | "-"; e: Expr }
  | { k: "binary"; pos: Pos; op: BinaryOp; l: Expr; r: Expr }
  /** `e.name` without arguments (`.len`, `.first`, ...). */
  | { k: "prop"; pos: Pos; e: Expr; name: string }
  /** `e.name(args)` (`.mask(8)`, `.prepend(1)`, `.add((1,2))`, ...). */
  | { k: "method"; pos: Pos; e: Expr; name: string; args: Expr[] }
  | { k: "call"; pos: Pos; name: string; args: Expr[] };

/** One field of a pair or large-community pattern in a set: `*`, a value or `a..b`. */
export type PatPart = { k: "any" } | { k: "val"; e: Expr } | { k: "range"; lo: Expr; hi: Expr };
export type PrefixMod = { k: "exact" } | { k: "plus" } | { k: "minus" } | { k: "range"; lo: number; hi: number };
export type SetItem =
  | { k: "prefix"; pos: Pos; p: Prefix; mod: PrefixMod }
  /** A scalar value (`5`, `CONST`, `(2+1)`, `RTS_BGP`) or a range `lo..hi`. */
  | { k: "scalar"; pos: Pos; lo: Expr; hi: Expr | null }
  | { k: "pair"; pos: Pos; a: PatPart; b: PatPart }
  | { k: "lc"; pos: Pos; a: PatPart; b: PatPart; c: PatPart };

/** Path mask items; `plus` is BIRD's `+` ("one or more of the previous item"). */
export type MaskItem =
  | { k: "any"; pos: Pos }
  | { k: "one"; pos: Pos }
  | { k: "asn"; pos: Pos; e: Expr; plus: boolean }
  | { k: "range"; pos: Pos; lo: Expr; hi: Expr; plus: boolean }
  | { k: "set"; pos: Pos; set: Expr; plus: boolean };

export interface CaseArm { pos: Pos; labels: SetItem[]; body: Stmt[] }

export type Stmt =
  | { k: "if"; pos: Pos; cond: Expr; then: Stmt; else: Stmt | null }
  | { k: "block"; pos: Pos; body: Stmt[] }
  | { k: "case"; pos: Pos; e: Expr; arms: CaseArm[]; else: Stmt[] | null }
  | { k: "accept" | "reject"; pos: Pos; msg: Expr | null }
  | { k: "return"; pos: Pos; e: Expr | null }
  | { k: "print"; pos: Pos; args: Expr[] }
  | { k: "assign"; pos: Pos; name: string; e: Expr }
  /** `name.method(args);` assigns the result back; `name.empty;` has method "empty" and no args. */
  | { k: "methodStmt"; pos: Pos; target: string; name: string; args: Expr[] }
  | { k: "call"; pos: Pos; name: string; args: Expr[] }
  | { k: "decl"; pos: Pos; type: TypeName; name: string; init: Expr | null }
  /** Parsed so the checker can report it as unsupported. */
  | { k: "for"; pos: Pos };

export type FilterSpec =
  | { k: "all"; pos: Pos }
  | { k: "none"; pos: Pos }
  | { k: "named"; pos: Pos; name: string }
  | { k: "inline"; pos: Pos; body: Stmt[] }
  | { k: "where"; pos: Pos; e: Expr };

export type ChannelOpt =
  | { k: "table"; pos: Pos; name: string }
  | { k: "import" | "export"; pos: Pos; spec: FilterSpec }
  /** `null` = `import limit off`. */
  | { k: "importLimit"; pos: Pos; limit: number | null }
  | { k: "nextHopSelf"; pos: Pos; on: boolean };

export type OspfType = "ptp" | "broadcast";
export type OspfIfaceOpt =
  | { k: "cost" | "hello" | "dead"; pos: Pos; v: number }
  | { k: "type"; pos: Pos; v: OspfType }
  | { k: "stub"; pos: Pos; v: boolean };
export interface OspfIfaceDecl { pos: Pos; patterns: string[]; opts: OspfIfaceOpt[] }

export type ProtoKind = "device" | "direct" | "static" | "ospf" | "bgp" | "rpki";

export type ProtoOpt =
  | { k: "channel"; pos: Pos; af: Af; opts: ChannelOpt[] }
  | { k: "roaChannel"; pos: Pos; af: Af; table: string | null; tablePos: Pos }
  /** `local [ip] [as N]`; either part may be absent, repeated options merge. */
  | { k: "local"; pos: Pos; ip: IpAddr | null; asn: number | null }
  | { k: "neighbor"; pos: Pos; ip: IpAddr | null; asn: number | null }
  | { k: "sourceAddress"; pos: Pos; ip: IpAddr }
  /** `multihop [N]` gives N (64 when omitted); `direct` gives null. */
  | { k: "multihop"; pos: Pos; n: number | null }
  | { k: "rrClient"; pos: Pos; on: boolean }
  | { k: "rrClusterId"; pos: Pos; v: number }
  | { k: "defaultLocalPref"; pos: Pos; v: number }
  | { k: "password"; pos: Pos; v: string }
  | { k: "interface"; pos: Pos; patterns: string[] }
  /** `via` null = `blackhole`. */
  | { k: "route"; pos: Pos; net: Prefix; via: IpAddr | null }
  | { k: "area"; pos: Pos; id: number; ifaces: OspfIfaceDecl[] };

interface Named { pos: Pos; name: string; namePos: Pos }

export interface TemplateDecl extends Named { k: "template"; kind: "bgp"; from: string | null; fromPos: Pos | null; opts: ProtoOpt[] }
/** `name` is null when BIRD generates one (`bgp1`); `namePos` is then the keyword position. */
export interface ProtocolDecl { k: "protocol"; pos: Pos; kind: ProtoKind; version: 2 | 3; name: string | null; namePos: Pos; from: string | null; fromPos: Pos | null; opts: ProtoOpt[] }
export interface FilterDecl extends Named { k: "filter"; body: Stmt[] }
export interface Param { pos: Pos; type: TypeName; name: string }
export interface FunctionDecl extends Named { k: "function"; params: Param[]; ret: TypeName | null; body: Stmt[] }
export interface DefineDecl extends Named { k: "define"; e: Expr }
export interface RoaTableDecl extends Named { k: "roaTable"; af: Af }

export type Decl =
  | { k: "routerId"; pos: Pos; v: number }
  | DefineDecl
  | RoaTableDecl
  | TemplateDecl
  | ProtocolDecl
  | FilterDecl
  | FunctionDecl;

export interface Ast { file: string; decls: Decl[] }
