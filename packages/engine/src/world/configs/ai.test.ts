import { expect, test } from "bun:test";
import { containsPrefix, formatIp, formatPrefix, parsePrefix, type Router, type World } from "@bgp-tycoon/core";
import { infra4, infra6 } from "../ases.ts";
import { throughAddressing } from "../../../test/pipeline.ts";
import { BOGONS4, BOGONS6, ospfCost, withConfigs } from "./ai.ts";

const SEEDS = ["cfg-0", "cfg-1", "cfg-2"];
const worlds = SEEDS.map((s) => {
  const { world } = throughAddressing(s);
  return { ...world, routers: withConfigs(world) };
});
const conf = (r: Router) => r.configs["bird.conf"] as string;
const count = (text: string, re: RegExp) => (text.match(re) ?? []).length;
const ai = (w: World) => w.routers.filter((r) => r.asn !== w.playerAsn);

function expectedEbgp(w: World, r: Router): number {
  let n = 0;
  for (const l of w.links) {
    const other = l.a.router === r.id ? l.b.router : l.b.router === r.id ? l.a.router : null;
    if (other !== null && w.routers[other]!.asn !== r.asn) n++;
  }
  for (const m of w.ixMembers.filter((x) => x.router === r.id)) {
    if (w.ixes[m.ix]!.routeServer) n++;
    for (const o of w.ixMembers) {
      if (o.ix !== m.ix || o.router === r.id) continue;
      const peer = w.routers[o.router]!.asn;
      if (w.relations.some((x) => x.rel === "p2p" && ((x.a === r.asn && x.b === peer) || (x.a === peer && x.b === r.asn)))) n++;
    }
  }
  return n;
}

test("output is byte-identical for the same world", () => {
  const { world } = throughAddressing("cfg-0");
  expect(withConfigs(world).map(conf)).toEqual(worlds[0]!.routers.map(conf));
});

test("player config is empty; AI configs start with the router id", () => {
  for (const w of worlds) {
    expect(conf(w.routers.find((r) => r.asn === w.playerAsn)!)).toBe("");
    for (const r of ai(w)) expect(conf(r)).toContain(`\nrouter id ${formatIp(r.loopback4)};\n`);
  }
});

test("one eBGP session per family per inter-AS link end, route server and bilateral IX peer", () => {
  for (const w of worlds) {
    for (const r of ai(w)) {
      const text = conf(r);
      const n = expectedEbgp(w, r);
      expect(count(text, /^protocol bgp (cust|up|peer|rs)_\d+_eth\d+_4 \{$/gm)).toBe(n);
      expect(count(text, /^protocol bgp (cust|up|peer|rs)_\d+_eth\d+_6 \{$/gm)).toBe(n);
      expect(text.includes("protocol static originate4")).toBe(n > 0);
    }
  }
});

test("iBGP: full mesh up to 4 routers, two route reflectors beyond", () => {
  for (const w of worlds) {
    for (const a of w.ases.filter((x) => x.asn !== w.playerAsn)) {
      const own = w.routers.filter((r) => r.asn === a.asn);
      const n = own.length;
      const sessions = own.map((r) => count(conf(r), /^protocol bgp ibgp_\w+_4 from ibgp4 \{$/gm));
      const clients = own.map((r) => count(conf(r), /^ {2}rr client;$/gm));
      if (n <= 4) {
        expect(sessions).toEqual(own.map(() => n - 1));
        expect(clients.every((c) => c === 0)).toBe(true);
        continue;
      }
      const rrs = own.filter((_, i) => sessions[i] === n - 1);
      expect(rrs.length).toBe(2);
      for (const [i, r] of own.entries()) {
        if (rrs.includes(r)) {
          expect(clients[i]).toBe(2 * (n - 2));
          expect(count(conf(r), new RegExp(`^ {2}rr cluster id ${formatIp(r.loopback4).replaceAll(".", "\\.")};$`, "gm"))).toBe(2 * (n - 2));
        } else {
          expect(sessions[i]).toBe(2);
          expect(clients[i]).toBe(0);
          for (const rr of rrs) {
            expect(conf(r)).toContain(`neighbor ${formatIp(rr.loopback4)} as ${a.asn};`);
            expect(conf(r)).toContain(`neighbor ${formatIp(rr.loopback6)} as ${a.asn};`);
          }
        }
      }
    }
  }
});

test("OSPF and direct cover exactly the router's intra-AS interfaces", () => {
  for (const w of worlds) {
    for (const r of ai(w)) {
      const internal: { iface: string; cost: number }[] = [];
      for (const l of w.links) {
        const [mine, other] = l.a.router === r.id ? [l.a, l.b] : l.b.router === r.id ? [l.b, l.a] : [null, null];
        if (mine && w.routers[other.router]!.asn === r.asn) internal.push({ iface: mine.iface, cost: ospfCost(l.latencyUs) });
      }
      internal.sort((a, b) => Number(a.iface.slice(3)) - Number(b.iface.slice(3)));
      const text = conf(r);
      for (const v of ["v2 ospf4", "v3 ospf6"]) {
        const block = text.slice(text.indexOf(`protocol ospf ${v} {`)).split("\n}\n")[0]!;
        const ifaces = [...block.matchAll(/interface "(eth\d+)" \{ type ptp; cost (\d+); \};/g)].map((m) => ({ iface: m[1]!, cost: Number(m[2]) }));
        expect(ifaces).toEqual(internal);
        expect(block).toContain(`interface "lo" { stub yes; };`);
      }
      expect(text).toContain(`  interface ${["lo", ...internal.map((i) => i.iface)].map((i) => `"${i}"`).join(", ")};\n`);
    }
  }
});

test("customer prefix sets list the customer's blocks; every referenced filter and template is defined first", () => {
  for (const w of worlds) {
    for (const r of ai(w)) {
      const text = conf(r);
      for (const m of text.matchAll(/^protocol bgp cust_(\d+)_eth\d+_4 \{$/gm)) {
        const c = w.ases.find((a) => a.asn === Number(m[1]))!;
        const set4 = text.match(new RegExp(`^define CUSTOMER_${c.asn}_4 = \\[ (.*) \\];$`, "m"))?.[1] ?? "";
        const set6 = text.match(new RegExp(`^define CUSTOMER_${c.asn}_6 = \\[ (.*) \\];$`, "m"))?.[1] ?? "";
        for (const b of c.blocks4) expect(set4.split(", ")).toContain(`${formatPrefix(b)}{${b.len},24}`);
        for (const b of c.blocks6) expect(set6.split(", ")).toContain(`${formatPrefix(b)}{${b.len},48}`);
      }
      for (const m of text.matchAll(/filter (\w+);/g)) {
        const def = text.indexOf(`\nfilter ${m[1]} {\n`);
        expect(def).toBeGreaterThan(-1);
        expect(def).toBeLessThan(m.index);
      }
      for (const m of text.matchAll(/ from (ibgp[46]) \{/g)) expect(text.indexOf(`template bgp ${m[1]} {`)).toBeLessThan(m.index);
      expect(count(text, /\{/g)).toBe(count(text, /\}/g));
    }
  }
});

test("filters tag, prefer and strip relation communities per decision 9", () => {
  const r = ai(worlds[0]!).find((x) => conf(x).includes("filter import_from_customer_") && conf(x).includes("filter export_to_peer_4"))!;
  const text = conf(r);
  expect(text).toContain(`bgp_community.add((${r.asn}, 1));\n  bgp_local_pref = 200;`);
  expect(text).toContain(`define BOGONS4 = [ 0.0.0.0/8+, 127.0.0.0/8+, 169.254.0.0/16+, 224.0.0.0/3+ ];`);
  expect(text).toContain(`define BOGONS6 = [ ::/8+, fe80::/10+, ff00::/8+ ];`);
  expect(text).toContain(`if (${r.asn}, 1) ~ bgp_community then {\n    bgp_community.delete([(${r.asn}, *)]);\n    accept;\n  }`);
});

test("peer and provider imports reject prefixes longer than /24 and /48", () => {
  for (const w of worlds) {
    for (const r of ai(w)) {
      const text = conf(r);
      for (const name of ["import_from_peer", "import_from_provider"]) {
        for (const af of [4, 6]) {
          const start = text.indexOf(`\nfilter ${name}_${af} {\n`);
          if (start < 0) continue;
          expect(text.slice(start).split("\n}\n")[0]).toContain(`if net ~ TOO_LONG${af} then reject;`);
          expect(text).toContain(af === 4 ? `define TOO_LONG4 = [ 0.0.0.0/0{25,32} ];` : `define TOO_LONG6 = [ ::/0{49,128} ];`);
        }
      }
    }
  }
});

test("no AS block, infrastructure range or IX LAN is a bogon", () => {
  const bogons = [...BOGONS4, ...BOGONS6].map((b) => parsePrefix(b.replace(/\+$/, "")));
  for (const w of worlds) {
    const nets = [...w.ases.flatMap((a) => [...a.blocks4, ...a.blocks6, infra4(a), infra6(a)]), ...w.ixes.flatMap((x) => [x.lan4, x.lan6])];
    for (const p of nets) {
      for (const b of bogons) {
        if (p.af !== b.af) continue;
        expect(containsPrefix(b, p) || containsPrefix(p, b)).toBe(false);
      }
    }
  }
});

test("every relation is realised by a link or a configured IX session", () => {
  for (const w of worlds) {
    const asnOf = (id: number) => w.routers[id]!.asn;
    for (const rel of w.relations) {
      const link = w.links.some((l) => asnOf(l.a.router) === rel.a && asnOf(l.b.router) === rel.b);
      const session = w.routers.some((r) => r.asn === rel.a && new RegExp(`^protocol bgp peer_${rel.b}_eth\\d+_4 \\{$`, "m").test(conf(r)));
      expect(link || session).toBe(true);
    }
  }
});
