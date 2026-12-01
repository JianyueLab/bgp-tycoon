import { Allocator, linkLocal, linkPair, maxLen, type IfaceAddr, type Interface, type IpAddr, type Prefix, type Router, type World } from "@bgp-tycoon/core";
import { hashString } from "../rng.ts";
import { infra4, infra6 } from "./ases.ts";

type Addressable = Pick<World, "seed" | "ases" | "ixes" | "routers" | "links" | "ixMembers">;

/**
 * Loopbacks (router order), then link /31 + /127 (link order) from the infrastructure range of the AS at
 * end `a` — the AS itself, the provider, or the lower tier-1 ASN — then IX LAN addresses (membership
 * order). Every non-`lo` interface also gets a link-local address.
 */
export function assignAddresses(w: Addressable): Router[] {
  const alloc = new Map<number, { v4: Allocator; v6: Allocator }>();
  for (const as of w.ases) alloc.set(as.asn, { v4: hostAllocator(infra4(as)), v6: hostAllocator(infra6(as)) });
  const allocOf = (asn: number) => alloc.get(asn) ?? fail(`no AS${asn}`);
  const routers = w.routers.map((r) => ({ ...r, interfaces: r.interfaces.map((i) => ({ ...i })) }));
  const iface = (router: number, name: string): Interface => routers[router]?.interfaces.find((i) => i.name === name) ?? fail(`no ${name} on router ${router}`);

  for (const r of routers) {
    const a = allocOf(r.asn);
    r.loopback4 = host(a.v4.next(32));
    r.loopback6 = host(a.v6.next(128));
    const lo = iface(r.id, "lo");
    lo.v4 = { addr: r.loopback4, len: 32 };
    lo.v6 = { addr: r.loopback6, len: 128 };
  }
  for (const l of w.links) {
    const a = allocOf((routers[l.a.router] ?? fail(`no router ${l.a.router}`)).asn);
    const [a4, b4] = linkPair(a.v4.next(31));
    const [a6, b6] = linkPair(a.v6.next(127));
    Object.assign(iface(l.a.router, l.a.iface), { v4: { addr: a4, len: 31 }, v6: { addr: a6, len: 127 } });
    Object.assign(iface(l.b.router, l.b.iface), { v4: { addr: b4, len: 31 }, v6: { addr: b6, len: 127 } });
  }
  const lans = w.ixes.map((x) => {
    const v4 = hostAllocator(x.lan4);
    const v6 = hostAllocator(x.lan6);
    if (x.routeServer) {
      v4.reserve({ ...x.routeServer.addr4, len: 32 } as Prefix);
      v6.reserve({ ...x.routeServer.addr6, len: 128 } as Prefix);
    }
    return { v4, v6, len4: x.lan4.len, len6: x.lan6.len };
  });
  for (const m of w.ixMembers) {
    const lan = lans[m.ix] ?? fail(`no IX ${m.ix}`);
    const v4: IfaceAddr = { addr: host(lan.v4.next(32)), len: lan.len4 };
    const v6: IfaceAddr = { addr: host(lan.v6.next(128)), len: lan.len6 };
    Object.assign(iface(m.router, m.iface), { v4, v6 });
  }
  for (const r of routers) {
    for (const i of r.interfaces) if (i.name !== "lo") i.ll6 = linkLocal(hashString(`${w.seed}/${r.hostname}/${i.name}`));
  }
  return routers;
}

/** An allocator whose all-zeros host address is never handed out. */
function hostAllocator(block: Prefix): Allocator {
  const a = new Allocator(block);
  a.reserve({ ...block, len: maxLen(block.af) } as Prefix);
  return a;
}

function host(p: Prefix): IpAddr {
  return p.af === 4 ? { af: 4, v: p.v } : { af: 6, v: p.v };
}

function fail(message: string): never {
  throw new Error(message);
}
