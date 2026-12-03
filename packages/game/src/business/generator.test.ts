import { describe, expect, test } from "bun:test";
import { english, tx } from "@bgp-tycoon/i18n";
import { addWorkingDays } from "../calendar.ts";
import { encodeState } from "../codec.ts";
import { newState } from "../engine.ts";
import { signContract, startBilling, type Quote } from "../finance/contracts.ts";
import type { GameState } from "../state.ts";
import { deviceIdOf, firstHost, generateCustomerDevice, newCustomer } from "./customers.ts";
import { FAULTS, faultText, openFault, ticketAction } from "./faults.ts";
import { RENEWAL_NOTICE, renew, YEAR_DAYS } from "./generator.ts";
import { businessMorning, customerFlows } from "./index.ts";
import { openTicket } from "./tickets.ts";

const Q: Quote = { portMbps: 1000, commitMbps: 200, commitRate: 5, burstRate: 7, termMonths: 2, deliveryDays: 10 };

/** Open play on (story 3) with one live customer on the network. */
function live(seed = 3, termMonths = Q.termMonths) {
  const s = newState(seed);
  s.business.story = 3;
  const c = newCustomer(s, "hosting", 200, 0);
  const k = signContract(s, { party: "customer", counterparty: c.name, device: deviceIdOf(c), quote: { ...Q, termMonths }, penaltyPerDay: 25 });
  c.contract = k.id;
  generateCustomerDevice(s, c);
  Object.assign(c, { state: "live", stage: "live", filtered: true });
  startBilling(s, k.id);
  return { s, c, k };
}

/** The next morning's business events only (no network). */
function morning(s: GameState, days = 1): void {
  for (let i = 0; i < days; i++) {
    s.day += 1;
    businessMorning(s);
  }
}

const subjectsSince = (s: GameState, from: number) => s.mail.slice(from).map((m) => english(m.subject));

describe("business generator", () => {
  test("deterministic cadence: same seed, same events; nothing before open play", () => {
    const run = (seed: number) => {
      const s = newState(seed);
      s.business.story = 3;
      morning(s, 120);
      return s;
    };
    expect(encodeState(run(9))).toBe(encodeState(run(9)));
    expect(subjectsSince(run(9), 2)).not.toEqual(subjectsSince(run(10), 2));
    const off = newState(9);
    morning(off, 120);
    expect(off.mail).toHaveLength(2);

    const s = run(9);
    const subjects = subjectsSince(s, 2);
    // ~1 enquiry a week at reputation 0.5 (at most three waiting at once), supplier maintenance and IX invitations ~monthly.
    const enquiries = subjects.filter((x) => x.startsWith("Enquiry:")).length;
    expect(enquiries).toBeGreaterThanOrEqual(5);
    expect(enquiries).toBeLessThanOrEqual(30);
    expect(subjects.filter((x) => x.startsWith("Planned maintenance on your transit port")).length).toBeGreaterThanOrEqual(1);
    expect(subjects.filter((x) => x.startsWith("Peering request from")).length).toBeGreaterThanOrEqual(1);
    expect(s.business.enquiries.every((e) => e.demandMbps % 50 === 0 && e.demandMbps >= 50 && e.demandMbps <= 500)).toBe(true);
  });

  test("enquiries scale with reputation", () => {
    const count = (reputation: number) => {
      const s = newState(4);
      s.business.story = 3;
      s.business.reputation = reputation;
      let n = 0;
      for (let i = 0; i < 300; i++) {
        morning(s);
        for (const e of s.business.enquiries) if (e.state === "open") e.state = "declined";
        n = s.business.enquiries.length;
      }
      return n;
    };
    expect(count(1)).toBeGreaterThan(count(0) * 1.5);
  });

  test("supplier maintenance takes the upstream's port down for its day only", () => {
    const { s } = live();
    const day = addWorkingDays(s.day, 2);
    s.business.supplierMaintenance.push({ upstream: s.names.upstreams[1]!.id, day });
    const port = () => s.world.ai.find((d) => d.id === s.names.upstreams[1]!.id)!.config.interfaces.find((i) => i.name === "eth1")!.up;
    while (s.day < day - 1) morning(s);
    expect(port()).toBe(true);
    morning(s);
    expect(port()).toBe(false);
    morning(s);
    expect(port()).toBe(true);
    expect(s.business.supplierMaintenance).toEqual([]);
  });

  test("renewal mail 30 days before the end; renew extends the term; no renewal means churn", () => {
    const { s, k } = live();
    expect(() => renew(s, k.id)).toThrow("not up for renewal");
    while (s.day < k.end - RENEWAL_NOTICE) morning(s);
    expect(english(s.mail.at(-1)!.subject)).toBe(`Renewal of ${k.id}`);
    expect(s.mail.at(-1)).toMatchObject({ action: { kind: "renew", contract: k.id } });
    const end = k.end;
    expect(renew(s, k.id).end).toBe(end + 56);
    expect(() => renew(s, k.id)).toThrow("not up for renewal");

    const other = live(5);
    while (other.s.day <= other.k.end) morning(other.s);
    expect(other.c.state).toBe("churned");
    expect(other.s.world.ai.find((d) => d.id === other.c.device)!.config.interfaces.find((i) => i.name === "eth1")!.up).toBe(false);
    expect(other.s.mail.some((m) => english(m.subject) === `Goodbye: ${other.k.id} has ended`)).toBe(true);
    expect(() => renew(other.s, other.k.id)).toThrow("has ended");
  });

  test("RIR reminder and annual fee once a year", () => {
    const s = newState(2);
    s.business.story = 3;
    s.day = YEAR_DAYS - 1;
    const cash = s.cash;
    morning(s);
    expect(s.mail.some((m) => english(m.subject) === "Annual membership fee and registry check")).toBe(true);
    expect(s.ledger.at(-1)).toMatchObject({ label: tx("ledger.rirFee"), amount: -500 });
    expect(s.cash).toBe(cash - 500);
  });

  test("live customers get monthly fault tickets by kind", () => {
    const { s } = live(7, 12);
    for (let i = 0; i < 26; i++) {
      morning(s, 7);
      for (const t of s.business.tickets) if (t.type === "fault" && t.state !== "resolved") ticketAction(s, t.id, FAULTS[t.template!]!.options.find((o) => o.correct)!.id);
    }
    const faults = s.business.tickets.filter((t) => t.type === "fault");
    // Six months at 0.5 a month.
    expect(faults.length).toBeGreaterThanOrEqual(1);
    expect(faults.length).toBeLessThanOrEqual(10);
    expect(faults.every((t) => FAULTS[t.template!]!.kinds.includes("hosting"))).toBe(true);
  });
});

describe("fault tickets", () => {
  test("templates: at least 8, each with 2–4 options, exactly one right, wrong ones cost SLA days, every option hinted", () => {
    const all = Object.values(FAULTS);
    expect(all.length).toBeGreaterThanOrEqual(8);
    const { s, c } = live();
    for (const f of all) {
      expect(f.options.length).toBeGreaterThanOrEqual(2);
      expect(f.options.length).toBeLessThanOrEqual(4);
      expect(f.options.filter((o) => o.correct)).toHaveLength(1);
      expect(f.options.filter((o) => !o.correct).every((o) => o.cost >= 1)).toBe(true);
      expect(f.options.every((o) => english(faultText(s, f, c, `${o.id}.hint`)).length > 20)).toBe(true);
      // Every text of the template is in the catalogue: a missing key would render its placeholder braces.
      for (const part of ["subject", "symptom", "fixed", ...f.options.flatMap((o) => [`${o.id}.label`, `${o.id}.hint`])]) expect(english(faultText(s, f, c, part))).not.toMatch(/[{}]/);
    }
  });

  test("a wrong option costs a wait; the right one resolves; options never say which is right", () => {
    const { s, c } = live();
    const t = openFault(s, c, "flapping");
    expect(english(s.mail.at(-1)!.subject)).toBe(`[${t.id}] BGP session keeps flapping`);
    expect(s.mail.at(-1)).toMatchObject({ action: { kind: "ticket", ticket: t.id } });
    expect(t).toMatchObject({ type: "fault", priority: "high", state: "open", customer: c.id, devices: [c.device], dueDay: addWorkingDays(s.day, 2) });
    expect(t.options.map((o) => Object.keys(o).sort())).toEqual(t.options.map(() => ["hint", "id", "label", "tried"]));

    expect(ticketAction(s, t.id, "reset")).toMatchObject({ correct: false });
    expect(t).toMatchObject({ state: "waiting", waitUntil: addWorkingDays(s.day, 1) });
    expect(() => ticketAction(s, t.id, "optic")).toThrow("waiting for the customer");
    morning(s, t.waitUntil! - s.day);
    expect(t.state).toBe("open");
    expect(english(s.mail.at(-1)!.subject)).toBe(`Re: [${t.id}] BGP session keeps flapping — still broken`);
    expect(() => ticketAction(s, t.id, "reset")).toThrow("already tried");
    const rep = s.business.reputation;
    expect(ticketAction(s, t.id, "optic")).toEqual({ correct: true, text: faultText(s, FAULTS.flapping!, c, "fixed") });
    expect(t).toMatchObject({ state: "resolved", breached: false, resolvedDay: s.day });
    expect(s.business.reputation).toBeCloseTo(rep + 0.02);
    expect(() => ticketAction(s, t.id, "timers")).toThrow("is resolved");
  });

  test("SLA breach: credit on the customer's next invoice and a reputation hit", () => {
    const { s, c, k } = live();
    const t = openFault(s, c, "mtu");
    const rep = s.business.reputation;
    while (s.day <= t.dueDay) morning(s);
    while (!t.breached) morning(s);
    expect(k.credits).toEqual([{ day: s.day, amount: 50, reason: tx("credit.ticketBreach", { ticket: t.id }) }]);
    expect(s.business.reputation).toBeCloseTo(rep - 0.05);
    ticketAction(s, t.id, "mtu");
    expect(s.business.reputation).toBeCloseTo(rep - 0.05);
  });
});

test("the invoice complaint only comes after an invoice with a burst charge", () => {
  const { s, c, k } = live();
  const applies = () => FAULTS.invoice!.applies!(s, c);
  expect(applies()).toBe(false);
  const bill = { id: "B-9", contract: k.id, party: "customer" as const, counterparty: c.name, month: 1, from: 1, to: 28, day: 29, p95: 150, total: 1000, lines: [{ label: tx("bill.line.commit", { mbps: 200, rate: 5, partial: "no", days: 28, month: 28 }), amount: 1000 }] };
  s.finance.bills.push(bill);
  expect(applies()).toBe(false);
  s.finance.bills.push({ ...bill, id: "B-10", month: 2, lines: [...bill.lines, { label: tx("bill.line.burst", { over: 40, p95: 240, rate: 7, partial: "no", days: 28, month: 28 }), amount: 280 }] });
  expect(applies()).toBe(true);
});

test("transit contracts renew automatically even before open play starts", () => {
  const s = newState(3);
  expect(s.business.story).toBe(0);
  const a = s.finance.contracts.find((k) => k.counterparty === s.names.upstreams[0]!.name)!;
  const end = a.end;
  morning(s, end - RENEWAL_NOTICE - s.day);
  expect(a.end).toBe(end + 12 * 28);
  expect(english(s.mail.at(-1)!.subject)).toBe(`Contract ${a.id} renewed until day ${a.end}`);
});

test("a one-month customer contract is asked to renew once it is live", () => {
  const { s, k } = live(3, 1);
  expect(k.end - k.start).toBeLessThan(RENEWAL_NOTICE);
  morning(s);
  const asks = () => s.mail.filter((m) => m.action?.kind === "renew" && m.action.contract === k.id).length;
  expect(asks()).toBe(1);
  morning(s, 3);
  expect(asks()).toBe(1);
  expect(renew(s, k.id).end).toBe(k.start + 2 * 28 - 1);
});

test("a breached fault ticket credits the customer; a breached security ticket does not", () => {
  const { s, c, k } = live();
  const fault = openFault(s, c, "mtu");
  fault.dueDay = s.day;
  morning(s, 3);
  expect(k.credits.map((x) => english(x.reason))).toEqual([`ticket ${fault.id} past its SLA`]);
  const sec = openTicket(s, { type: "security", priority: "high", subject: tx("ticket.leak.subject", { asn: c.asn, prefix: "192.0.2.0/25" }), body: tx("ticket.log.opened"), customer: c, dueDay: s.day });
  morning(s, 3);
  expect(sec.breached).toBe(true);
  expect(k.credits.length).toBe(1);
});

test("customer outbound traffic alternates between the upstreams' networks", () => {
  const { s } = live();
  const c2 = newCustomer(s, "eyeball", 300, 0);
  generateCustomerDevice(s, c2);
  const out = customerFlows(s).filter((f) => f.src.startsWith("cust-")).map((f) => [f.src, f.dst]);
  expect(out).toEqual([
    ["cust-c1", firstHost(s.names.upstreams[0]!.specific4)],
    ["cust-c2", firstHost(s.names.upstreams[1]!.specific4)],
  ]);
});

test("fault hints say where to look, not what the network shows (templates do not change the network)", () => {
  const { s, c } = live();
  const claims = /replies stop|is close to|spikes|far from full|are tiny|near its capacity|Established for days|points at an upstream/;
  for (const f of Object.values(FAULTS)) for (const o of f.options) expect(`${f.id}/${o.id}: ${english(faultText(s, f, c, `${o.id}.hint`))}`).not.toMatch(claims);
});
