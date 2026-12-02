import type { IpAddr, Prefix } from "./ip.ts";

export type AsKind = "player" | "tier1" | "tier2" | "eyeball" | "content" | "hosting" | "bad";
export type PeeringPolicy = "open" | "selective" | "restrictive";
export interface City { id: number; name: string; x: number; y: number; population: number }
export interface Datacenter { id: number; city: number; name: string }
export interface Ix { id: number; name: string; city: number; datacenter: number; lan4: Prefix; lan6: Prefix; routeServer: { asn: number; addr4: IpAddr; addr6: IpAddr } | null }
export interface As { asn: number; name: string; kind: AsKind; policy: PeeringPolicy; blocks4: Prefix[]; blocks6: Prefix[] }
export type RouterModelId = "small" | "medium" | "large";
/**
 * Ports: `ports10g` run services up to 10G; `ports100g` (fast ports) run any service up to `fastPortMbps`. A port's
 * speed is what runs on it, not fixed: a 10G service may also take a free fast port.
 */
export interface RouterModel { id: RouterModelId; ports10g: number; ports100g: number; fastPortMbps: number; maxRoutes: number; powerW: number; priceCents: number }
export interface IfaceAddr { addr: IpAddr; len: number }
export interface Interface { name: string; speedMbps: number; link: number | null; ix: number | null; v4: IfaceAddr | null; v6: IfaceAddr | null; ll6: IpAddr | null }
/** `configs` is keyed by dialect file name; phase 1 uses `configs["bird.conf"]`. */
export interface Router { id: number; hostname: string; asn: number; datacenter: number; model: RouterModelId; loopback4: IpAddr; loopback6: IpAddr; interfaces: Interface[]; configs: Record<string, string> }
export type LinkKind = "xconnect" | "metro" | "longhaul";
export interface LinkEnd { router: number; iface: string }
export interface Link { id: number; kind: LinkKind; a: LinkEnd; b: LinkEnd; capacityMbps: number; latencyUs: number; up: boolean }
/** p2c: `a` is the provider of `b`. */
export type Relation = "p2c" | "p2p";
export interface AsRelation { a: number; b: number; rel: Relation }
export interface IxMember { ix: number; router: number; iface: string }
export interface World { seed: string; cities: City[]; datacenters: Datacenter[]; ixes: Ix[]; ases: As[]; relations: AsRelation[]; routers: Router[]; links: Link[]; ixMembers: IxMember[]; playerAsn: number }
