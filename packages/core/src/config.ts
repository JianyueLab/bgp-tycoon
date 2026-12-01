import type { Af, IpAddr, Prefix } from "./ip.ts";
import type { RouteAttrs } from "./route.ts";

export type DiagnosticKind = "syntax" | "semantic" | "unsupported" | "locked";
export interface Diagnostic { file: string; line: number; col: number; severity: "error" | "warning"; kind: DiagnosticKind; message: string }
export type RoaResult = "valid" | "invalid" | "unknown";
export interface FilterContext { protoName: string; roaCheck(table: string, net: Prefix, asn: number): RoaResult; log(message: string): void; maxSteps: number }
/** `error` is set when the step cap or a runtime error rejected the route. */
export interface FilterResult { action: "accept" | "reject"; route: RouteAttrs; steps: number; error?: string }
/** A closure produced by a dialect; the engine only calls `run`. */
export interface Filter { name: string; run(route: RouteAttrs, ctx: FilterContext): FilterResult }
export type FilterRef = { kind: "all" } | { kind: "none" } | { kind: "filter"; filter: Filter };
export interface Channel { af: Af; table: string | null; import: FilterRef; export: FilterRef; nextHopSelf: boolean; importLimit: number | null }
export interface OspfIface { patterns: string[]; cost: number; type: "ptp" | "broadcast"; stub: boolean; hello: number; dead: number }
export type Protocol =
  | { kind: "device"; name: string }
  | { kind: "direct"; name: string; channels: Channel[]; interfaces: string[] }
  | { kind: "static"; name: string; channel: Channel; routes: { net: Prefix; via: IpAddr | null; blackhole: boolean }[] }
  | { kind: "ospf"; name: string; version: 2 | 3; channel: Channel; areas: { id: number; interfaces: OspfIface[] }[] }
  | { kind: "bgp"; name: string; localAs: number; neighbor: { addr: IpAddr; asn: number }; sourceAddress: IpAddr | null; multihop: number | null; rrClient: boolean; rrClusterId: number | null; defaultLocalPref: number; password: string | null; channels: Channel[] }
  | { kind: "rpki"; name: string; roaTables: string[] };
export interface CompiledConfig { routerId: number; protocols: Protocol[]; roaTables: { name: string; af: Af }[] }
/** `config` is null when any diagnostic is an error. */
export interface CompileResult { config: CompiledConfig | null; diagnostics: Diagnostic[] }
/** `true` = feature locked; using it yields "locked" diagnostics. */
export interface CompileOptions { locked: { rpki: boolean; communities: boolean } }
export interface Dialect { id: "bird2"; files: string[]; compile(files: Record<string, string>, opts: CompileOptions): CompileResult }
