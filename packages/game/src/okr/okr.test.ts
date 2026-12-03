import { describe, expect, test } from "bun:test";
import { english, tx } from "@bgp-tycoon/i18n";
import type { NetState } from "@bgp-tycoon/net";
import { decodeState, encodeState } from "../codec.ts";
import { createGame, newState } from "../engine.ts";
import { signContract } from "../finance/contracts.ts";
import type { GameState } from "../state.ts";
import { emptyOkr, GRADE_EFFECTS, gradeOf, okrMorning, okrView, quarterOf, quarterStart, QUARTER_DAYS, recordLevel3Hint } from "./index.ts";
import { MILESTONES, progressText, snapshot, TEMPLATE_BY_ID, TEMPLATES } from "./templates.ts";
import type { ServiceTicket } from "../business/types.ts";
import { DEFAULT_COMPANY, newNames } from "../world/names.ts";

/** World names of `newState(1)`. */
const N1 = newNames(1, DEFAULT_COMPANY);
const [R1, R2] = N1.routers as [string, string];

const NO_NET = { sessions: [] } as unknown as NetState;
const Q = { start: quarterStart(2), end: quarterStart(3) - 1 };
const tpl = (id: string) => TEMPLATE_BY_ID.get(id)!;

/** Progress of template `id` after `change`, measured from a snapshot taken before it. */
function measure(s: GameState, id: string, change: (s: GameState) => void, net: NetState = NO_NET) {
  const t = tpl(id);
  const params = t.target(s);
  const snap = snapshot(s);
  const before = t.progress({ s, net }, snap, params, Q);
  change(s);
  return { params, before, after: t.progress({ s, net }, snap, params, Q) };
}

const quote = { portMbps: 1000, commitMbps: 100, commitRate: 5, burstRate: 6, termMonths: 12, deliveryDays: 10 };
const sign = (s: GameState, live: boolean) => {
  const c = signContract(s, { party: "customer", counterparty: "Acme", device: null, quote });
  if (live) c.live = s.day;
  return c;
};
const ticket = (over: Partial<ServiceTicket>): ServiceTicket => ({
  id: `T-${Math.random()}`, type: "fault", priority: "normal", subject: tx("ticket.log.opened"), body: tx("ticket.log.opened"), customer: null, devices: [], opened: 1, dueDay: 5, state: "open",
  breached: false, resolvedDay: null, template: null, options: [], waitUntil: null, log: [], ...over,
});
const openPlay = (s: GameState) => {
  s.business.story = 3;
  return s;
};

describe("templates", () => {
  test("there are at least 12 with unique ids", () => {
    expect(TEMPLATES.length).toBeGreaterThanOrEqual(12);
    expect(TEMPLATE_BY_ID.size).toBe(TEMPLATES.length);
  });

  test("sign-customers counts contracts signed since the snapshot", () => {
    const s = newState(1);
    expect(tpl("sign-customers").applies(s)).toBe(false);
    openPlay(s);
    const r = measure(s, "sign-customers", (x) => sign(x, false));
    expect(r.params.n).toBe(1);
    expect(r.before).toEqual({ value: 0, goal: 1, done: false });
    expect(r.after.done).toBe(true);
    expect(english(tpl("sign-customers").title(r.params))).toBe("Sign 1 new customer");
  });

  test("sign-customers scales with live customers", () => {
    const s = openPlay(newState(1));
    for (let i = 0; i < 6; i++) sign(s, true);
    expect(tpl("sign-customers").target(s).n).toBe(3);
  });

  test("live-customers counts deliveries", () => {
    const s = newState(1);
    expect(tpl("live-customers").applies(s)).toBe(false);
    const c = sign(s, false);
    expect(tpl("live-customers").applies(s)).toBe(true);
    const r = measure(s, "live-customers", () => (c.live = s.day));
    expect(r.before.done).toBe(false);
    expect(r.after).toEqual({ value: 1, goal: 1, done: true });
  });

  test("both-upstreams needs both cabled and traffic on both in the latest sample", () => {
    const s = newState(1);
    expect(tpl("both-upstreams").applies(s)).toBe(false);
    s.world.topology.links.push({ a: { dev: R1, iface: "eth2" }, b: { dev: N1.upstreams[1]!.id, iface: "eth1" }, mbps: 10_000, latencyUs: 100, up: true });
    s.world.topology.links.push({ a: { dev: R1, iface: "eth1" }, b: { dev: N1.upstreams[0]!.id, iface: "eth1" }, mbps: 10_000, latencyUs: 100, up: true });
    expect(tpl("both-upstreams").applies(s)).toBe(true);
    const sample = (bMbps: number) => ({
      day: s.day, sessions: {}, feeds: {}, rx: {},
      links: { [`${R1}:eth1|${N1.upstreams[0]!.id}:eth1`]: { ab: 100, ba: 50, capacity: 10_000 }, [`${R1}:eth2|${N1.upstreams[1]!.id}:eth1`]: { ab: bMbps, ba: 0, capacity: 10_000 } },
    });
    const r = measure(s, "both-upstreams", (x) => x.monitor.samples.push(sample(0)));
    expect(r.after).toEqual({ value: 1, goal: 2, done: false });
    s.monitor.samples.push(sample(10));
    expect(tpl("both-upstreams").progress({ s, net: NO_NET }, snapshot(s), r.params, Q).done).toBe(true);
  });

  test("sla-breaches allows one breach this quarter", () => {
    const s = newState(1);
    sign(s, true);
    s.business.tickets.push(ticket({ breached: true }));
    const snap = snapshot(s);
    const r = measure(s, "sla-breaches", (x) => x.business.tickets.push(ticket({ breached: true })));
    expect(r.before).toEqual({ value: 0, goal: 1, done: true });
    expect(r.after.done).toBe(true);
    s.business.tickets.push(ticket({ breached: true }));
    expect(tpl("sla-breaches").progress({ s, net: NO_NET }, snap, r.params, Q)).toEqual({ value: 2, goal: 1, done: false });
  });

  test("gross-margin uses billed months of the quarter", () => {
    const s = newState(1);
    expect(tpl("gross-margin").applies(s)).toBe(false);
    sign(s, true);
    s.day = Q.end + 1;
    s.ledger.push({ day: Q.start, label: tx("ledger.invoice", { bill: "B-1", name: "Hostco", month: 4 }), amount: 10_000 }, { day: Q.start + 30, label: tx("ledger.bill", { bill: "B-2", name: N1.upstreams[0]!.name, month: 5 }), amount: -8_000 });
    const r = measure(s, "gross-margin", () => {});
    expect(r.params.pct).toBe(15);
    expect(r.after).toEqual({ value: 20, goal: 15, done: true });
    s.ledger.push({ day: Q.start + 60, label: tx("ledger.rackRent", { rack: "Rack 1" }), amount: -1_000 });
    expect(tpl("gross-margin").progress({ s, net: NO_NET }, snapshot(s), r.params, Q).done).toBe(false);
  });

  test("routing-hygiene applies once an allocation lacks a ROA or route object", () => {
    const s = newState(1);
    expect(tpl("routing-hygiene").applies(s)).toBe(false);
    s.registry.allocations.push({ prefix: "172.20.0.0/24", day: 10 });
    expect(tpl("routing-hygiene").applies(s)).toBe(true);
    const r = measure(s, "routing-hygiene", (x) => x.registry.roas.push({ prefix: "172.20.0.0/24", maxLen: 24, asn: x.registry.asn, holder: "self" }));
    expect(r.before).toEqual({ value: 2, goal: 3, done: false });
    expect(r.after.done).toBe(false);
    s.registry.routes.push({ prefix: "172.20.0.0/24", origin: s.registry.asn, holder: "self" });
    expect(tpl("routing-hygiene").progress({ s, net: NO_NET }, snapshot(s), {}, Q)).toEqual({ value: 3, goal: 3, done: true });
  });

  test("no-security fails on a security mark or ticket", () => {
    const s = openPlay(newState(1));
    const r = measure(s, "no-security", (x) => (x.business.securityMarks += 1));
    expect(r.before.done).toBe(true);
    expect(r.after).toEqual({ value: 1, goal: 0, done: false });
    const t = newState(1);
    expect(measure(t, "no-security", (x) => x.business.tickets.push(ticket({ type: "security" }))).after.done).toBe(false);
  });

  test("dual-fed counts racked player devices on both feeds", () => {
    const s = newState(1);
    const r1 = s.dc.devices.find((d) => d.id === R1)!;
    r1.psus = ["A", null];
    const r = measure(s, "dual-fed", () => (r1.psus = ["A", "B"]));
    expect(r.before.done).toBe(false);
    expect(r.after).toEqual({ value: 1, goal: 1, done: true });
    expect(english(tpl("dual-fed").title(r.params))).toBe("Add a dual-fed device");
  });

  test("ix-peering applies with an IX port and needs an established session to a route server", () => {
    const s = newState(1);
    expect(tpl("ix-peering").applies(s)).toBe(false);
    s.ix.port = { speed: "10G", dev: R1, iface: "eth4", host: 40, xc: "XC", contract: "C-2", applied: 1, live: null };
    expect(tpl("ix-peering").applies(s)).toBe(true);
    const rs = s.world.ai.find((d) => d.role === "routeserver")!.id;
    const up = { sessions: [{ dev: R1, state: "Established", peerDev: rs }] } as unknown as NetState;
    const down = { sessions: [{ dev: R1, state: "Active", peerDev: rs }] } as unknown as NetState;
    const p = tpl("ix-peering").target(s);
    expect(tpl("ix-peering").progress({ s, net: down }, snapshot(s), p, Q).done).toBe(false);
    expect(tpl("ix-peering").progress({ s, net: up }, snapshot(s), p, Q)).toEqual({ value: 1, goal: 1, done: true });
  });

  test("reputation targets five points above the start", () => {
    const s = openPlay(newState(1));
    const r = measure(s, "reputation", (x) => (x.business.reputation = 0.56));
    expect(r.params.pct).toBe(55);
    expect(r.before.done).toBe(false);
    expect(r.after.done).toBe(true);
    s.business.reputation = 0.97;
    expect(tpl("reputation").applies(s)).toBe(false);
  });

  test("resolve-tickets counts tickets resolved within SLA", () => {
    const s = openPlay(newState(1));
    const r = measure(s, "resolve-tickets", (x) => x.business.tickets.push(ticket({ state: "resolved" }), ticket({ state: "resolved", breached: true }), ticket({ state: "resolved" })));
    expect(r.params.n).toBe(2);
    expect(r.before.value).toBe(0);
    expect(r.after).toEqual({ value: 2, goal: 2, done: true });
  });

  test("cash-growth measures cash gained", () => {
    const s = newState(1);
    expect(tpl("cash-growth").applies(s)).toBe(false);
    sign(s, true);
    const r = measure(s, "cash-growth", (x) => (x.cash += 5000));
    expect(r.after).toEqual({ value: 5000, goal: 5000, done: true });
    expect(english(tpl("cash-growth").title(r.params))).toBe("Grow cash by $5,000");
  });

  test("cash-floor wants today's cash kept, rounded down to $10k", () => {
    const s = newState(1);
    s.cash = 87_000;
    const r = measure(s, "cash-floor", (x) => (x.cash = 79_999));
    expect(r.params.usd).toBe(80_000);
    expect(r.before.done).toBe(true);
    expect(r.after.done).toBe(false);
  });

  test("more-routers applies after M2 and wants one more router", () => {
    const s = newState(1);
    expect(tpl("more-routers").applies(s)).toBe(false);
    s.scenario.step = 10;
    s.world.devices.push({ ...s.world.devices[0]!, id: R2 });
    const r = measure(s, "more-routers", (x) => x.world.devices.push({ ...x.world.devices[0]!, id: "r3" }));
    expect(r.params.n).toBe(3);
    expect(r.before.done).toBe(false);
    expect(r.after.done).toBe(true);
  });

  test("no-outage fails on a customer outage day", () => {
    const s = newState(1);
    const c = sign(s, true);
    const r = measure(s, "no-outage", () => c.outageDays.push(s.day));
    expect(r.before.done).toBe(true);
    expect(r.after).toEqual({ value: 1, goal: 0, done: false });
  });

  test("story-progress wants two milestones and stops applying once the stories are done", () => {
    const s = newState(1);
    const r = measure(s, "story-progress", (x) => (x.scenario.step = 4));
    expect(r.after).toEqual({ value: 2, goal: 2, done: true });
    s.scenario.step = 10;
    s.business.story = 4;
    expect(tpl("story-progress").target(s).n).toBe(1);
    s.business.story = 5;
    expect(s.scenario.step - 2 + s.business.story).toBe(MILESTONES);
    expect(tpl("story-progress").applies(s)).toBe(false);
  });
});

describe("quarters", () => {
  test("a quarter is three billing months starting on a Monday", () => {
    expect(QUARTER_DAYS).toBe(84);
    expect([quarterOf(1), quarterOf(84), quarterOf(85)]).toEqual([1, 1, 2]);
    expect(quarterStart(2) % 7).toBe(1);
  });

  test("grade by objectives done", () => {
    expect([3, 2, 1, 0].map(gradeOf)).toEqual(["A", "B", "C", "D"]);
  });

  test("no objectives in the onboarding quarter", () => {
    const s = newState(1);
    s.day = 29;
    okrMorning(s, NO_NET);
    expect(s.okr.current).toBeNull();
  });

  test("the first morning of quarter 2 sets three applicable objectives and mails them", () => {
    const s = newState(1);
    s.day = quarterStart(2);
    okrMorning(s, NO_NET);
    const q = s.okr.current!;
    expect(q.quarter).toBe(2);
    expect([q.start, q.end]).toEqual([85, 168]);
    expect(q.objectives).toHaveLength(3);
    expect(new Set(q.objectives.map((o) => o.template)).size).toBe(3);
    for (const o of q.objectives) expect(TEMPLATE_BY_ID.get(o.template)!.applies(newState(1))).toBe(true);
    const mail = s.mail.at(-1)!;
    expect(english(mail.subject)).toBe("Q2 objectives");
    for (const o of q.objectives) expect(english(mail.body)).toContain(english(o.title));
  });

  test("selection is seeded", () => {
    const pick = (seed: number) => {
      const s = openPlay(newState(seed));
      s.day = quarterStart(2);
      okrMorning(s, NO_NET);
      return s.okr.current!.objectives.map((o) => o.template);
    };
    expect(pick(7)).toEqual(pick(7));
    const all = new Set([1, 2, 3, 4, 5, 6, 7, 8].flatMap(pick));
    expect(all.size).toBeGreaterThan(3);
  });

  /** Quarter 2 with objectives whose completion the test controls: dual-fed (r1 rewired), cash-floor $0, story-progress. */
  function gradeWith(done: number) {
    const s = newState(1);
    s.okr = emptyOkr(1);
    s.day = quarterStart(2);
    const r1 = s.dc.devices.find((d) => d.id === R1)!;
    r1.psus = ["A", null];
    s.okr.current = {
      quarter: 2, start: 85, end: 168, level3Hints: 0, snapshot: snapshot(s),
      objectives: ["dual-fed", "cash-floor", "story-progress"].map((id) => ({ template: id, title: tpl(id).title(tpl(id).target(s)), params: id === "cash-floor" ? { usd: 0 } : tpl(id).target(s) })),
    };
    recordLevel3Hint(s);
    if (done < 3) s.cash = -1;
    if (done >= 1) s.scenario.step = 4;
    if (done >= 2) r1.psus = ["A", "B"];
    if (done === 3) s.cash = 50_000;
    const cash = s.cash;
    const reputation = s.business.reputation;
    s.day = quarterStart(3);
    okrMorning(s, NO_NET);
    return { s, cash, reputation };
  }

  for (const [done, grade] of [[3, "A"], [2, "B"], [1, "C"], [0, "D"]] as const) {
    test(`${done}/3 done grades ${grade} with its cash and reputation effect`, () => {
      const { s, cash, reputation } = gradeWith(done);
      const fx = GRADE_EFFECTS[grade];
      const h = s.okr.history.at(-1)!;
      expect(h.grade).toBe(grade);
      expect(h.results.filter((r) => r.done)).toHaveLength(done);
      expect(h.level3Hints).toBe(1);
      expect(s.cash).toBe(cash + fx.cash);
      expect(s.business.reputation).toBeCloseTo(reputation + fx.reputation, 5);
      const entry = s.ledger.find((e) => english(e.label).includes("Q2 OKR"));
      if (fx.cash === 0) expect(entry).toBeUndefined();
      else expect(entry).toMatchObject({ amount: fx.cash, ...(fx.cash > 0 ? { capital: true } : {}) });
      expect(s.mail.map((m) => english(m.subject))).toContain(`Q2 OKR grade: ${grade}`);
      expect(s.okr.current!.quarter).toBe(3);
      expect(english(s.mail.at(-1)!.subject)).toBe("Q3 objectives");
    });
  }

  test("every quarter can be issued with three objectives, whatever the story state", () => {
    for (const step of [2, 3, 4, 5, 6, 7, 8, 9, 10] as const)
      for (const story of [0, 1, 2, 3, 4, 5] as const) {
        const s = newState(1);
        s.scenario.step = step;
        s.business.story = story;
        expect(TEMPLATES.filter((t) => t.applies(s)).length).toBeGreaterThanOrEqual(3);
      }
  });

  test("progress reads in the objective's unit, in the view and the grade mail", () => {
    const p = (r: Parameters<typeof progressText>[0]) => english(progressText(r));
    expect(p({ template: "cash-floor", value: 66_227, goal: 60_000 })).toBe("$66,227 / $60,000");
    expect(p({ template: "cash-growth", value: -1_500, goal: 5_000 })).toBe("-$1,500 / $5,000");
    expect(p({ template: "gross-margin", value: 12, goal: 20 })).toBe("12% / 20%");
    expect(p({ template: "sign-customers", value: 1, goal: 2 })).toBe("1 / 2");
    const { s } = gradeWith(2);
    const v = okrView(s, NO_NET);
    expect(v.current!.results.every((r) => english(r.progress) === p(r))).toBe(true);
    expect(v.history[0]!.results.every((r) => english(r.progress) === p(r))).toBe(true);
    expect(english(s.mail.find((m) => english(m.subject) === "Q2 OKR grade: B")!.body)).toContain(`(${p(s.okr.history[0]!.results[0]!)})`);
  });

  test("save and load keep OKR state; a damaged quarter is refused", () => {
    const { s } = gradeWith(2);
    const back = decodeState(encodeState(s));
    expect(back.okr).toEqual(s.okr);
    const bad = structuredClone(s);
    bad.okr.current!.objectives[0]!.template = "nope";
    expect(() => decodeState(encodeState(bad))).toThrow("the OKR quarter is malformed");
    const badHistory = structuredClone(s);
    (badHistory.okr.history[0] as { grade: string }).grade = "E";
    expect(() => decodeState(encodeState(badHistory))).toThrow("a graded OKR quarter is malformed");
    const short = structuredClone(s);
    short.okr.current!.objectives.pop();
    expect(() => decodeState(encodeState(short))).toThrow("the OKR quarter is malformed");
    const longHistory = structuredClone(s);
    longHistory.okr.history[0]!.results.push(longHistory.okr.history[0]!.results[0]!);
    expect(() => decodeState(encodeState(longHistory))).toThrow("a graded OKR quarter is malformed");
  });

  test("okrView shows live progress and history", () => {
    const { s } = gradeWith(3);
    const v = okrView(s, NO_NET);
    expect(v.current!.quarter).toBe(3);
    expect(v.current!.results).toHaveLength(3);
    expect(v.history.map((h) => h.grade)).toEqual(["A"]);
    expect(v.nextQuarterDay).toBe(quarterStart(4));
  });
});

test("the engine sets objectives on the first morning of quarter 2", () => {
  const g = createGame();
  g.newGame(3);
  expect(g.okrView().current).toBeNull();
  expect(g.okrView().nextQuarterDay).toBe(85);
  for (let i = 0; i < 84; i++) g.endDay();
  expect(g.view().day).toBe(85);
  expect(g.view().mail.map((m) => english(m.subject))).toContain("Q2 objectives");
  const v = g.okrView();
  expect(v.current!.results).toHaveLength(3);
  for (const r of v.current!.results) expect(typeof r.done).toBe("boolean");
  g.load(g.save());
  expect(g.okrView()).toEqual(v);
});
