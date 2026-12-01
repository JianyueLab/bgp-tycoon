import { describe, expect, test } from "bun:test";
import { playedGame } from "./fixture.ts";
import { customerRows, lockText } from "./customers.ts";

describe("customerRows", () => {
  test("rows sorted by ASN with load, utilisation and commit from the link view", () => {
    const g = playedGame();
    for (let i = 0; i < 40 && g.view.customers.length < 2; i++) g.run(30);
    const view = g.view;
    expect(view.customers.length).toBeGreaterThanOrEqual(2);
    const c = view.customers[0]!;
    g.act({ type: "setCustomerFilter", link: c.link, enabled: true });

    const v = g.view;
    const rows = customerRows(g.world, { ...v, customers: v.customers.slice().reverse() });
    expect(rows.map((r) => r.asn)).toEqual(v.customers.map((x) => x.asn).sort((a, b) => a - b));
    for (const r of rows) {
      const cust = v.customers.find((x) => x.asn === r.asn)!;
      const lv = v.links[cust.link]!;
      const as = g.world.ases.find((a) => a.asn === r.asn)!;
      expect(r).toMatchObject({
        link: cust.link,
        name: as.name,
        city: g.world.links[cust.link]!.city,
        commit: lv.commit,
        load: lv.load,
        util: lv.util,
        satisfaction: cust.satisfaction,
        since: cust.since,
        blackholed: false,
      });
      expect(r.filtered).toBe(r.asn === c.asn);
    }
  });
});

describe("lockText", () => {
  test("names the unlock year and the event that unlocks early", () => {
    expect(lockText("rov")).toBe("Unlocks in year 3 or after the first hijack");
    expect(lockText("roa")).toBe("Unlocks in year 3 or after the first hijack");
    expect(lockText("blackhole")).toBe("Unlocks in year 4 or after the first DDoS");
  });
});
