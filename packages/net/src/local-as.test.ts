import { describe, expect, test } from "bun:test";
import type { BgpSession } from "./config.ts";
import { computeNet, type NetState } from "./compute.ts";
import { formatPrefix } from "./ip.ts";
import { Lab } from "./scenarios/lab.ts";

/** r runs AS 64512 (G) and took over AS 64499 (X); customers c (64510) and d (64511) still peer with X; u (64600) is r's upstream. */
const G = 64512;
const X = 64499;
const C = 64510;
const D = 64511;
const U = 64600;

type LocalAs = BgpSession["localAs"];

function migration(la: LocalAs, opts: { dExpects?: number } = {}) {
  const lab = new Lab();
  lab.device("r", G, "10.0.0.1");
  lab.device("c", C, "10.0.0.2");
  lab.device("d", D, "10.0.0.3");
  lab.device("u", U, "10.0.0.4");
  lab.p2p("r:eth1", "c:eth1", "198.51.100.0/31");
  lab.p2p("r:eth2", "d:eth1", "198.51.100.2/31");
  lab.p2p("r:eth3", "u:eth1", "198.51.100.4/31");
  const rc = lab.session("r", "c", "198.51.100.1", C);
  const rd = lab.session("r", "d", "198.51.100.3", D);
  lab.session("r", "u", "198.51.100.5", U);
  if (la) rc.localAs = { ...la };
  if (la) rd.localAs = { ...la };
  lab.session("c", "r", "198.51.100.0", X);
  lab.session("d", "r", "198.51.100.2", opts.dExpects ?? X);
  lab.session("u", "r", "198.51.100.4", G);
  lab.announce("r", "192.0.2.0/24");
  lab.announce("c", "203.0.113.0/24");
  lab.announce("d", "198.18.0.0/24");
  lab.announce("u", "100.64.0.0/10");
  return computeNet(lab.topology, lab.configs);
}

/** The AS path `dev` holds for `prefix`, or null when it has no route. */
function path(net: NetState, dev: string, prefix: string): number[] | null {
  const r = (net.rib.get(dev) ?? []).find((x) => x.source === "bgp" && formatPrefix(x.prefix) === prefix);
  return r ? r.bgp!.asPath : null;
}

const state = (net: NetState, dev: string, name: string) => net.sessions.find((s) => s.dev === dev && s.name === name)!;

describe("per-session local AS (vendor-x local-as, BIRD local as)", () => {
  test("without local-as the customer refuses the router's AS in the OPEN", () => {
    const net = migration(undefined);
    expect(state(net, "r", "c")).toMatchObject({ state: "Active", info: { code: "badPeerAs", side: "remote", as: G }, localAs: G });
    expect(state(net, "c", "r")).toMatchObject({ info: { code: "badPeerAs", side: "local", as: G } });
  });

  test("local-as X: the customer sees X then G; others see X behind G", () => {
    const net = migration({ asn: X, private: false, alias: false, noPrependGlobal: false });
    expect(state(net, "r", "c")).toMatchObject({ state: "Established", localAs: X, ebgp: true });
    expect(path(net, "c", "100.64.0.0/10")).toEqual([X, G, U]);
    // Routes the router originates carry only the local AS.
    expect(path(net, "c", "192.0.2.0/24")).toEqual([X]);
    expect(path(net, "r", "203.0.113.0/24")).toEqual([X, C]);
    expect(path(net, "u", "203.0.113.0/24")).toEqual([G, X, C]);
    expect(path(net, "d", "203.0.113.0/24")).toEqual([X, G, X, C]);
  });

  test("private hides X from everyone but the customer", () => {
    const net = migration({ asn: X, private: true, alias: false, noPrependGlobal: false });
    expect(path(net, "c", "100.64.0.0/10")).toEqual([X, G, U]);
    expect(path(net, "u", "203.0.113.0/24")).toEqual([G, C]);
    expect(path(net, "d", "203.0.113.0/24")).toEqual([X, G, C]);
  });

  test("private no-prepend-global-as: the customer sees only X, as before the acquisition", () => {
    const net = migration({ asn: X, private: true, alias: false, noPrependGlobal: true });
    expect(path(net, "c", "100.64.0.0/10")).toEqual([X, U]);
    expect(path(net, "c", "198.18.0.0/24")).toEqual([X, D]);
    expect(path(net, "u", "203.0.113.0/24")).toEqual([G, C]);
  });

  test("alias: either AS brings the session up; only the AS it came up with is prepended", () => {
    const net = migration({ asn: X, private: false, alias: true, noPrependGlobal: false }, { dExpects: G });
    expect(state(net, "r", "c")).toMatchObject({ state: "Established", localAs: X });
    expect(state(net, "r", "d")).toMatchObject({ state: "Established", localAs: G });
    expect(path(net, "c", "100.64.0.0/10")).toEqual([X, U]);
    expect(path(net, "d", "100.64.0.0/10")).toEqual([G, U]);
    expect(path(net, "u", "203.0.113.0/24")).toEqual([G, C]);
  });

  test("loops are detected on the local AS too", () => {
    const lab = new Lab();
    lab.device("r", G, "10.0.0.1");
    lab.device("u", U, "10.0.0.4");
    lab.device("c", C, "10.0.0.2");
    lab.p2p("r:eth1", "c:eth1", "198.51.100.0/31");
    lab.p2p("r:eth3", "u:eth1", "198.51.100.4/31");
    lab.session("r", "c", "198.51.100.1", C).localAs = { asn: X, private: true, alias: false, noPrependGlobal: true };
    lab.session("r", "u", "198.51.100.5", U);
    lab.session("c", "r", "198.51.100.0", X);
    lab.session("u", "r", "198.51.100.4", G);
    // u passes on a route that already went through X.
    lab.announce("u", "100.64.0.0/10");
    for (const f of lab.cfg("u").bgp!.sessions[0]!.families) f.export = { kind: "rules", rules: [{ match: [], actions: [{ kind: "prepend", asn: X, count: 1 }], terminal: "accept" }], default: "reject" };
    const net = computeNet(lab.topology, lab.configs);
    expect(path(net, "r", "100.64.0.0/10")).toBeNull();
  });

  test("BIRD local as per protocol (separate speaker): only that AS, nothing added on import", () => {
    const net = migration({ asn: X, private: true, alias: false, noPrependGlobal: true, separate: true });
    expect(path(net, "c", "100.64.0.0/10")).toEqual([X, U]);
    expect(path(net, "r", "203.0.113.0/24")).toEqual([C]);
    expect(path(net, "u", "203.0.113.0/24")).toEqual([G, C]);
  });
});
