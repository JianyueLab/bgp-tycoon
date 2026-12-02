// Compile-only guard: one literal of every exported type. `bun run check` fails if a type changes shape.
import { expect, test } from "bun:test";
import { parseIp, parsePrefix } from "./ip.ts";
import type {
  As, AsKind, AsRelation, BgpAttrs, BgpOrigin, Channel, City, CompileOptions, CompileResult, CompiledConfig, Datacenter, Diagnostic, DiagnosticKind, Dialect,
  Filter, FilterContext, FilterRef, FilterResult, IfaceAddr, Interface, Ix, IxMember, Link, LinkEnd, LinkKind, OspfIface, PeeringPolicy, Protocol, Relation,
  RoaResult, RouteAttrs, RouteSource, Router, RouterModel, RouterModelId, World,
} from "./index.ts";

const a4 = parseIp("192.0.2.1");
const a6 = parseIp("2001:db8::1");
const p4 = parsePrefix("192.0.2.0/24");
const p6 = parsePrefix("2001:db8::/32");

const asKind: AsKind = "tier1";
const policy: PeeringPolicy = "open";
const city: City = { id: 0, name: "Tokyo", x: 1, y: 2, population: 50 };
const dc: Datacenter = { id: 0, city: 0, name: "TY1" };
const ix: Ix = { id: 0, name: "JPIX", city: 0, datacenter: 0, lan4: p4, lan6: p6, routeServer: { asn: 64500, addr4: a4, addr6: a6 } };
const as: As = { asn: 64512, name: "Player", kind: asKind, policy, blocks4: [p4], blocks6: [p6] };
const modelId: RouterModelId = "small";
const model: RouterModel = { id: modelId, ports10g: 4, ports100g: 0, fastPortMbps: 100_000, maxRoutes: 1000, powerW: 200, priceCents: 100 };
const ifaceAddr: IfaceAddr = { addr: a4, len: 31 };
const iface: Interface = { name: "eth0", speedMbps: 10000, link: 0, ix: null, v4: ifaceAddr, v6: null, ll6: null };
const router: Router = { id: 0, hostname: "r1", asn: 64512, datacenter: 0, model: modelId, loopback4: a4, loopback6: a6, interfaces: [iface], configs: { "bird.conf": "" } };
const linkKind: LinkKind = "xconnect";
const end: LinkEnd = { router: 0, iface: "eth0" };
const link: Link = { id: 0, kind: linkKind, a: end, b: end, capacityMbps: 10000, latencyUs: 100, up: true };
const rel: Relation = "p2c";
const asRel: AsRelation = { a: 1, b: 2, rel };
const member: IxMember = { ix: 0, router: 0, iface: "eth1" };
const world: World = { seed: "s", cities: [city], datacenters: [dc], ixes: [ix], ases: [as], relations: [asRel], routers: [router], links: [link], ixMembers: [member], playerAsn: 64512 };

const src: RouteSource = "bgp";
const origin: BgpOrigin = 0;
const bgp: BgpAttrs = { path: [1, 2], localPref: 100, med: null, origin, nextHop: a4, communities: [[1, 2]], largeCommunities: [[1, 2, 3]], fromAsn: 1, fromAddr: a4, ibgp: false, originatorId: null, clusterList: [] };
const route: RouteAttrs = { net: p4, source: src, proto: "up1", nextHop: a4, iface: "eth0", igpMetric: 0, blackhole: false, bgp };

const dkind: DiagnosticKind = "syntax";
const diag: Diagnostic = { file: "bird.conf", line: 1, col: 1, severity: "error", kind: dkind, message: "x" };
const roa: RoaResult = "unknown";
const ctx: FilterContext = { protoName: "up1", roaCheck: () => roa, log: () => {}, maxSteps: 1000 };
const fres: FilterResult = { action: "accept", route, steps: 1 };
const filter: Filter = { name: "f", run: () => fres };
const fref: FilterRef = { kind: "filter", filter };
const chan: Channel = { af: 4, table: null, import: { kind: "all" }, export: fref, nextHopSelf: false, importLimit: null };
const ospfIface: OspfIface = { patterns: ["eth*"], cost: 10, type: "ptp", stub: false, hello: 10, dead: 40 };
const protocols: Protocol[] = [
  { kind: "device", name: "device1" },
  { kind: "direct", name: "direct1", channels: [chan], interfaces: ["lo"] },
  { kind: "static", name: "static1", channel: chan, routes: [{ net: p4, via: null, blackhole: true }] },
  { kind: "ospf", name: "ospf1", version: 2, channel: chan, areas: [{ id: 0, interfaces: [ospfIface] }] },
  { kind: "bgp", name: "up1", localAs: 64512, neighbor: { addr: a4, asn: 64500 }, sourceAddress: null, multihop: null, rrClient: false, rrClusterId: null, defaultLocalPref: 100, password: null, channels: [chan] },
  { kind: "rpki", name: "rpki1", roaTables: ["r4"] },
];
const compiled: CompiledConfig = { routerId: 1, protocols, roaTables: [{ name: "r4", af: 4 }] };
const cres: CompileResult = { config: compiled, diagnostics: [diag] };
const opts: CompileOptions = { locked: { rpki: true, communities: false } };
const dialect: Dialect = { id: "bird2", files: ["bird.conf"], compile: () => cres };

test("type literals", () => {
  expect(world.routers[0]!.configs["bird.conf"]).toBe("");
  expect(filter.run(route, ctx).action).toBe("accept");
  expect(dialect.compile({}, opts).config?.protocols).toHaveLength(6);
  expect(model.id).toBe("small");
});
