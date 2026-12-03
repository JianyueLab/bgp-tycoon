import { describe, expect, test } from "bun:test";
import { english, TextError } from "@bgp-tycoon/i18n";
import { decodeState, encodeState } from "../codec.ts";
import { createGame, newState, type GameEngine } from "../engine.ts";
import { worldNet } from "../faults/index.ts";
import { apply, kit } from "../playkit.ts";
import { loopback, playerAddrs } from "../world.ts";
import { customerLink } from "../business/customers.ts";
import type { Customer } from "../business/types.ts";
import { playerLan } from "../ix/model.ts";
import { ipamImport, ipamIssues, ipamProblem, type IpamIssue } from "./index.ts";

/** Step two of the story: loopback, the first upstream's link and both sessions on the first router. */
function configured() {
  const g = createGame();
  g.newGame(7);
  const k = kit(g);
  apply(g, k.r1, { "/etc/systemd/network/05-lo.network": k.LO_NETWORK, "/etc/systemd/network/10-eth1.network": k.ETH1_NETWORK, "/etc/bird/bird.conf": k.birdA() });
  return { g, k };
}

const kinds = (issues: IpamIssue[]) => issues.map((i) => [i.kind, i.prefix]);
const host = (g: GameEngine, dev: string) => decodeState(g.save()).world.devices.find((d) => d.id === dev)!.hostname;

describe("IPAM", () => {
  test("a new game records nothing; the check finds both RIR allocations unrecorded; import records them", () => {
    const g = createGame();
    g.newGame(7);
    const s = decodeState(g.save());
    expect(g.ipamView().entries).toEqual([]);
    expect(kinds(g.ipamView().issues)).toEqual([
      ["unrecorded", s.names.prefix4],
      ["unrecorded", s.names.prefix6],
    ]);
    expect(g.ipamImport()).toBe(2);
    expect(g.ipamView()).toEqual({
      entries: [
        { id: "P-1", prefix: s.names.prefix4, purpose: "allocation", assignedTo: s.company, status: "allocated" },
        { id: "P-2", prefix: s.names.prefix6, purpose: "allocation", assignedTo: s.company, status: "allocated" },
      ],
      issues: [],
    });
    expect(g.ipamImport()).toBe(0);
  });

  test("import fills from the real interfaces with their BGP neighbours, and the check then passes", () => {
    const { g, k } = configured();
    const n = decodeState(g.save()).names;
    const lo = loopback(n, 1);
    const pa = playerAddrs(k.a);
    const h = host(g, k.r1);
    expect(g.ipamImport()).toBe(6);
    const rows = g.ipamView().entries.map((e) => [e.prefix, e.purpose, e.assignedTo, e.status]);
    expect(rows).toContainEqual([`${lo.v4}/32`, "loopback", `${h} lo`, "assigned"]);
    expect(rows).toContainEqual([`${lo.v6}/128`, "loopback", `${h} lo`, "assigned"]);
    expect(rows).toContainEqual([k.a.link4, "link", `${h} ${k.a.playerIface} ↔ AS${k.a.asn}`, "assigned"]);
    expect(rows).toContainEqual([k.a.link6, "link", `${h} ${k.a.playerIface} ↔ AS${k.a.asn}`, "assigned"]);
    expect(g.ipamView().issues).toEqual([]);
    expect(g.ipamImport()).toBe(0);
  });

  test("import keeps the player's own entries as they are", () => {
    const { g, k } = configured();
    g.ipamSave({ prefix: k.a.link4, purpose: "other", assignedTo: "my note", status: "reserved" });
    g.ipamImport();
    expect(g.ipamView().entries.filter((e) => e.prefix === k.a.link4)).toEqual([{ id: "P-1", prefix: k.a.link4, purpose: "other", assignedTo: "my note", status: "reserved" }]);
  });

  test("the check flags overlaps, double records, unused assignments, unrecorded use and space outside the allocations", () => {
    const { g, k } = configured();
    g.ipamImport();
    const view = () => g.ipamView();
    const link = view().entries.find((e) => e.prefix === k.a.link4)!;
    g.ipamRemove(link.id);
    expect(kinds(view().issues)).toEqual([["unrecorded", k.a.link4]]);
    expect(view().issues[0]!.where).toEqual([`${host(g, k.r1)} ${k.a.playerIface} ↔ AS${k.a.asn}`]);

    g.ipamSave({ prefix: k.a.link4, purpose: "link", assignedTo: "upstream A", status: "assigned" });
    g.ipamSave({ prefix: k.a.link4, purpose: "link", assignedTo: "again", status: "assigned" });
    expect(kinds(view().issues)).toEqual([["recordedTwice", k.a.link4]]);
    g.ipamRemove(view().entries.find((e) => e.assignedTo === "again")!.id);

    // A /30 around the link: an overlap; reserved, it may hold the link.
    const wide = k.a.link4.replace(/\.(\d+)\/31$/, (_, x: string) => `.${Number(x) & ~3}/30`);
    const w = g.ipamSave({ prefix: wide, purpose: "link", assignedTo: "", status: "assigned" });
    expect(view().issues.filter((i) => i.kind === "overlap").map((i) => [i.entries.includes(w.id), [i.prefix, ...i.where].sort()])).toEqual([[true, [k.a.link4, wide].sort()]]);
    g.ipamSave({ ...w, status: "reserved" });
    expect(view().issues.filter((i) => i.kind === "overlap")).toEqual([]);
    g.ipamRemove(w.id);

    // Assigned but not configured anywhere, and in public space nobody allocated to us.
    const x = g.ipamSave({ prefix: "198.51.100.0/28", purpose: "other", assignedTo: "lab", status: "assigned" });
    expect(view().issues.filter((i) => i.entries.includes(x.id))).toEqual([
      { kind: "unused", prefix: "198.51.100.0/28", entries: [x.id], where: ["lab"] },
      { kind: "outside", prefix: "198.51.100.0/28", entries: [x.id], where: [] },
    ]);
    // Private space is never "outside"; reserved and free entries are not "unused".
    g.ipamSave({ ...x, prefix: "10.9.0.0/24", status: "reserved" });
    expect(view().issues).toEqual([]);
  });

  test("the same address on two interfaces is flagged", () => {
    const { g, k } = configured();
    const pa = playerAddrs(k.a);
    apply(g, k.r1, { "/etc/systemd/network/05-lo.network": `${k.LO_NETWORK}Address=${pa.v4}/32\n` });
    const same = g.ipamView().issues.filter((i) => i.kind === "sameAddress");
    expect(same.map((i) => [i.prefix, [...i.where].sort()])).toEqual([[`${pa.v4}/32`, [`${host(g, k.r1)} ${k.a.playerIface}`, `${host(g, k.r1)} lo`].sort()]]);
  });

  test("import records customer assignments and the IX port", () => {
    const s = newState(3);
    const link = customerLink(1);
    const c: Customer = {
      id: "c1", name: "Acme Hosting", kind: "hosting", asn: 64999, prefix4: "203.0.113.0/24", prefix6: "2001:db8:1::/48", demandMbps: 100, device: "cust-c1", contract: null,
      state: "provisioning", stage: "loaSent", link4: link.link4, link6: link.link6, peer4: link.peer4, peer6: link.peer6, filtered: null, misannounce: null, reputationEffect: 0,
    };
    s.business.customers.push(c, { ...c, id: "c2", name: "Gone Ltd", state: "churned", prefix4: "192.0.2.0/24" });
    s.ix.port = { speed: "10G", dev: s.names.routers[0]!, iface: "eth4", host: 77, xc: "XC-1", contract: "K-1", applied: 1, live: null };
    expect(ipamImport(s, worldNet(s))).toBe(8);
    const rows = s.ipam.entries.map((e) => [e.prefix, e.purpose, e.assignedTo]);
    const lan = playerLan(s.names, 77);
    expect(rows).toEqual(
      expect.arrayContaining([
        ["203.0.113.0/24", "customer", "Acme Hosting"],
        ["2001:db8:1::/48", "customer", "Acme Hosting"],
        [link.link4, "link", "Acme Hosting"],
        [link.link6, "link", "Acme Hosting"],
        [lan.v4.replace(/\.\d+\/24$/, ".0/24"), "ix", s.names.ix.name],
      ]),
    );
    expect(rows.some((r) => r[2] === "Gone Ltd")).toBe(false);
    // Nothing is configured yet: the customer's and the IX's space is assigned but unused.
    expect(ipamIssues(s, worldNet(s)).filter((i) => i.kind === "unused").map((i) => i.prefix)).toContain("203.0.113.0/24");
  });

  test("entries are validated and normalised, and survive save and load", () => {
    const g = createGame();
    g.newGame(7);
    expect(g.ipamSave({ prefix: " 2A0F:C000:0::/48 ", purpose: "customer", assignedTo: "  a   b ", status: "assigned" })).toEqual({ id: "P-1", prefix: "2a0f:c000::/48", purpose: "customer", assignedTo: "a b", status: "assigned" });
    const err = (f: () => unknown) => {
      try {
        f();
      } catch (e) {
        return e instanceof TextError ? english(e.text) : String(e);
      }
      return null;
    };
    expect(err(() => g.ipamSave({ prefix: "10.0.0.1/24", purpose: "link", assignedTo: "", status: "assigned" }))).toBe("10.0.0.1/24 is not a network prefix (for example 45.140.0.0/24, with no host bits set)");
    expect(err(() => g.ipamSave({ id: "P-9", prefix: "10.0.0.0/24", purpose: "link", assignedTo: "", status: "assigned" }))).toBe("no IPAM entry P-9");
    expect(err(() => g.ipamSave({ prefix: "10.0.0.0/24", purpose: "bogus" as "link", assignedTo: "", status: "assigned" }))).toBe("unknown purpose or status");
    expect(err(() => g.ipamRemove("P-9"))).toBe("no IPAM entry P-9");
    const saved = g.save();
    const h = createGame();
    h.load(saved);
    expect(h.ipamView().entries).toEqual(g.ipamView().entries);
    expect(h.ipamSave({ prefix: "10.0.0.0/24", purpose: "link", assignedTo: "", status: "free" }).id).toBe("P-2");
  });

  test("the save check refuses malformed IPAM records", () => {
    expect(ipamProblem({ entries: [], nextId: 1 })).toBeNull();
    expect(ipamProblem(undefined)).toBe("the IPAM records are malformed");
    expect(ipamProblem({ entries: [{ id: "P-1", prefix: "10.0.0.1/8", purpose: "link", assignedTo: "", status: "assigned" }], nextId: 2 })).toBe("an IPAM entry is malformed");
    const s = newState(1);
    s.ipam.entries.push({ id: "P-1", prefix: "10.0.0.0/8", purpose: "link", assignedTo: "", status: "wrong" as "free" });
    expect(() => decodeState(encodeState(s))).toThrow("an IPAM entry is malformed");
    const entry = { id: "P-1", prefix: "10.0.0.0/8", purpose: "link" as const, assignedTo: "", status: "free" as const };
    expect(ipamProblem({ entries: [entry, { ...entry, prefix: "10.1.0.0/16" }], nextId: 3 })).toBe("an IPAM entry repeats");
    expect(ipamProblem({ entries: [entry], nextId: 1 })).toBe("an IPAM id is out of sequence");
    expect(ipamProblem({ entries: [entry], nextId: 2 })).toBeNull();
  });
});
