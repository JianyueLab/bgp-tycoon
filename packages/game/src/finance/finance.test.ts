import { describe, expect, test } from "bun:test";
import { english, tx } from "@bgp-tycoon/i18n";
import { addWorkingDays, MONTH_DAYS } from "../calendar.ts";
import { decodeState, encodeState } from "../codec.ts";
import { COSTS } from "../day.ts";
import { newState } from "../engine.ts";
import type { Sample } from "../monitor/monitor.ts";
import type { GameState } from "../state.ts";
import {
  addSlaCredit,
  BANKRUPTCY_DAYS,
  billFor,
  contractStatus,
  financeMorning,
  forecast,
  p95,
  profitAndLoss,
  signContract,
  startBilling,
  TRANSIT,
  type Quote,
} from "./index.ts";
import { DEFAULT_COMPANY, newNames } from "../world/names.ts";

/** World names of `newState(1)`. */
const N1 = newNames(1, DEFAULT_COMPANY);
const [R1, R2] = N1.routers as [string, string];

const QUOTE: Quote = { portMbps: 1000, commitMbps: 100, commitRate: 10, burstRate: 15, termMonths: 12, deliveryDays: 10 };

/** A state with no supplier contracts, so only the contract under test bills. */
function bare(): GameState {
  const s = newState(1);
  s.finance.contracts = [];
  return s;
}

/** A link between r1 and `dev` in the topology, up or down. */
function wire(s: GameState, dev: string, up = true): void {
  s.world.topology.devices.push({ id: dev, asn: 65001, ifaces: ["eth1"] });
  s.world.topology.links.push({ a: { dev: R1, iface: "eth5" }, b: { dev, iface: "eth1" }, mbps: 1000, latencyUs: 100, up });
}

/** Daily samples for `days` on the r1–`dev` link: `ab` towards the customer, `ba` from it. */
function traffic(s: GameState, dev: string, days: number[], load: (day: number) => { ab: number; ba: number }): void {
  for (const day of days) {
    const sample: Sample = { day, links: { [`${R1}:eth5|${dev}:eth1`]: { ...load(day), capacity: 1000 } }, sessions: {}, feeds: {}, rx: {} };
    s.monitor.samples.push(sample);
  }
}

/** Runs the morning of `day`. */
function morningOf(s: GameState, day: number): void {
  s.day = day;
  financeMorning(s);
}

const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

describe("contracts", () => {
  test("signing a quote: ids, term, delivery due in working days, billing starts later", () => {
    const s = bare();
    s.day = 3;
    const c = signContract(s, { party: "customer", counterparty: "Hostco", device: "cust-1", quote: QUOTE, penaltyPerDay: 200 });
    expect(c).toMatchObject({ id: "C-1", party: "customer", counterparty: "Hostco", device: "cust-1", portMbps: 1000, commitMbps: 100, commitRate: 10, burstRate: 15, termMonths: 12 });
    expect(c).toMatchObject({ start: 3, end: 3 + 12 * MONTH_DAYS - 1, deliveryDue: addWorkingDays(3, 10), penaltyPerDay: 200, live: null, credits: [], outageDays: [], lateDays: 0 });
    expect(contractStatus(c, 3)).toBe("pending");
    startBilling(s, "C-1");
    expect(c.live).toBe(3);
    startBilling(s, "C-1", 9);
    expect(c.live).toBe(3);
    expect(contractStatus(c, 3 + 12 * MONTH_DAYS)).toBe("ended");
    expect(signContract(s, { party: "supplier", counterparty: "X", device: null, quote: QUOTE }).id).toBe("C-2");
  });

  test("malformed quotes are refused", () => {
    const s = bare();
    for (const bad of [{ commitMbps: 2000 }, { termMonths: 0 }, { commitRate: -1 }, { deliveryDays: 1.5 }, { portMbps: 0 }]) {
      expect(() => signContract(s, { party: "customer", counterparty: "X", device: null, quote: { ...QUOTE, ...bad } })).toThrow();
    }
    expect(s.finance.contracts).toEqual([]);
    expect(() => startBilling(s, "C-9")).toThrow("no contract C-9");
  });

  test("a new game has upstream A as a live supplier contract", () => {
    const s = newState(1);
    expect(s.finance.contracts).toEqual([
      expect.objectContaining({ id: "C-1", party: "supplier", counterparty: N1.upstreams[0]!.name, device: N1.upstreams[0]!.id, live: 1, commitMbps: TRANSIT.A.commitMbps, commitRate: TRANSIT.A.commitRate }),
    ]);
  });
});

describe("billing", () => {
  test("p95 is nearest rank", () => {
    expect(p95([])).toBe(0);
    expect(p95(range(1, 20).reverse())).toBe(19);
    expect(p95(range(1, 28))).toBe(27);
    expect(p95([5])).toBe(5);
  });

  test("a customer bill on the first day of the month: commit pro-rated from billing start, burst over commit at the busier direction's p95", () => {
    const s = bare();
    wire(s, "cust-1");
    const c = signContract(s, { party: "customer", counterparty: "Hostco", device: "cust-1", quote: QUOTE });
    startBilling(s, c.id, 8);
    // Days 8–28: towards the customer 50 Mbps; from it 100 + day, so p95 of 108…128 (21 samples) is the 20th: 127.
    traffic(s, "cust-1", range(1, 28), (d) => ({ ab: 50, ba: d < 8 ? 900 : 100 + d }));
    const cash = s.cash;
    morningOf(s, MONTH_DAYS + 1);
    expect(s.finance.bills).toHaveLength(1);
    const bill = s.finance.bills[0]!;
    const share = 21 / MONTH_DAYS;
    const commit = Math.round(100 * 10 * share);
    const burst = Math.round(27 * 15 * share);
    expect(bill).toMatchObject({ id: "B-1", contract: "C-1", party: "customer", month: 1, from: 8, to: 28, day: 29, p95: 127, total: commit + burst });
    expect(bill.lines.map((l) => l.amount)).toEqual([commit, burst]);
    expect(s.cash).toBe(cash + commit + burst);
    expect(s.ledger.at(-1)).toEqual({ day: 29, label: tx("ledger.invoice", { bill: "B-1", name: "Hostco", month: 1 }), amount: commit + burst, bill: "B-1" });
  });

  test("supplier bills cost money; no burst line within commit; nothing billed before billing starts or after the end", () => {
    const s = bare();
    wire(s, "upx");
    const c = signContract(s, { party: "supplier", counterparty: "Transit X", device: "upx", quote: { ...QUOTE, termMonths: 1 } });
    traffic(s, "upx", range(1, 56), () => ({ ab: 80, ba: 90 }));
    morningOf(s, 29);
    expect(s.finance.bills).toEqual([]);
    startBilling(s, c.id, 1);
    expect(billFor(s, c, 1)).toMatchObject({ from: 1, to: 28, p95: 90, total: 1000, lines: [{ amount: 1000 }] });
    expect(billFor(s, c, 2)).toBeNull();
    const cash = s.cash;
    morningOf(s, 57);
    expect(s.finance.bills).toEqual([]);
    s.finance.contracts[0]!.end = 40;
    morningOf(s, 57);
    expect(s.finance.bills[0]).toMatchObject({ month: 2, from: 29, to: 40, total: Math.round((1000 * 12) / 28) });
    expect(s.cash).toBe(cash - Math.round((1000 * 12) / 28));
    expect(english(s.ledger.at(-1)!.label)).toBe("Bill B-1: Transit X, month 2");
  });

  test("no samples bills commit only", () => {
    const s = bare();
    const c = signContract(s, { party: "customer", counterparty: "Hostco", device: "cust-1", quote: QUOTE });
    startBilling(s, c.id, 1);
    expect(billFor(s, c, 1)).toMatchObject({ p95: 0, total: 1000 });
  });
});

describe("SLA credits", () => {
  test("days with the customer link down while live earn credits on the next invoice; queued credits too; never below zero", () => {
    const s = bare();
    wire(s, "cust-1", false);
    const c = signContract(s, { party: "customer", counterparty: "Hostco", device: "cust-1", quote: QUOTE });
    morningOf(s, 2);
    expect(c.outageDays).toEqual([]);
    startBilling(s, c.id, 2);
    morningOf(s, 3);
    morningOf(s, 4);
    s.world.topology.links.at(-1)!.up = true;
    morningOf(s, 5);
    expect(c.outageDays).toEqual([3, 4]);
    addSlaCredit(s, c.id, 50, tx("credit.ticketBreach", { ticket: "T-1" }));
    expect(c.credits).toEqual([{ day: 5, amount: 50, reason: tx("credit.ticketBreach", { ticket: "T-1" }) }]);
    morningOf(s, 29);
    const commit = Math.round(1000 * (27 / 28));
    const outage = Math.round(commit * 0.1 * 2);
    const bill = s.finance.bills[0]!;
    expect(bill.lines.map((l) => l.amount)).toEqual([commit, -outage, -50]);
    expect(bill.lines.map((l) => english(l.label))).toEqual([expect.stringContaining("Commit 100 Mbps"), "SLA credit: 2 outage days", "SLA credit: ticket T-1 past its SLA"]);
    expect(bill.total).toBe(commit - outage - 50);
    expect(c.credits).toEqual([]);
    addSlaCredit(s, c.id, 5000, tx("credit.outage", { n: 3 }));
    morningOf(s, 57);
    expect(s.finance.bills[1]!.total).toBe(0);
    expect(s.finance.bills[1]!.lines.at(-1)).toEqual({ label: tx("bill.line.credit", { reason: tx("credit.outage", { n: 3 }) }), amount: -1000 });
    expect(english(s.finance.bills[1]!.lines.at(-1)!.label)).toBe("SLA credit: 3 outage days");
    expect(() => addSlaCredit(s, c.id, 0, tx("credit.outage", { n: 1 }))).toThrow();
  });

  test("supplier links going down earn nothing", () => {
    const s = bare();
    wire(s, "upx", false);
    const c = signContract(s, { party: "supplier", counterparty: "Transit X", device: "upx", quote: QUOTE });
    startBilling(s, c.id, 1);
    morningOf(s, 2);
    expect(c.outageDays).toEqual([]);
  });
});

describe("late delivery", () => {
  test("each working day past delivery due without billing costs the penalty", () => {
    const s = bare();
    const c = signContract(s, { party: "customer", counterparty: "Hostco", device: "cust-1", quote: { ...QUOTE, deliveryDays: 2 }, penaltyPerDay: 100 });
    expect(c.deliveryDue).toBe(3);
    const cash = s.cash;
    for (const d of range(2, 9)) morningOf(s, d);
    // Days 4, 5, 8, 9 are working days past day 3.
    expect(c.lateDays).toBe(4);
    expect(s.cash).toBe(cash - 400);
    expect(s.ledger.at(-1)).toEqual({ day: 9, label: tx("ledger.latePenalty", { name: "Hostco" }), amount: -100 });
    startBilling(s, c.id);
    morningOf(s, 10);
    expect(c.lateDays).toBe(4);
  });
});

describe("forecast and P&L", () => {
  test("three months: contracts (pending customers from delivery due), trailing p95 burst, daily costs", () => {
    const s = bare();
    wire(s, "upx");
    s.day = 15;
    const sup = signContract(s, { party: "supplier", counterparty: "Transit X", device: "upx", quote: { ...QUOTE, commitRate: 5, burstRate: 10 } });
    startBilling(s, sup.id, 1);
    traffic(s, "upx", range(1, 14), () => ({ ab: 10, ba: 150 }));
    const cust = signContract(s, { party: "customer", counterparty: "Hostco", device: "cust-1", quote: { ...QUOTE, deliveryDays: 10 } });
    expect(cust.deliveryDue).toBe(29);
    const f = forecast(s);
    expect(f.map((m) => [m.month, m.payDay])).toEqual([
      [1, 29],
      [2, 57],
      [3, 85],
    ]);
    const supplier = 100 * 5 + 50 * 10;
    const rack = COSTS.rack;
    expect(f[0]).toMatchObject({ revenue: 0, costs: supplier + rack * 14 });
    expect(f[1]).toMatchObject({ revenue: 1000, costs: supplier + rack * 28 });
    expect(f[2]!.cash).toBe(s.cash + f[0]!.net + f[1]!.net + f[2]!.net);
    expect(f[0]!.net).toBe(-(supplier + rack * 14));
  });

  test("monthly P&L: bills count in their service month; capital is not revenue", () => {
    const s = bare();
    const c = signContract(s, { party: "customer", counterparty: "Hostco", device: "cust-1", quote: QUOTE });
    startBilling(s, c.id, 1);
    s.ledger.push({ day: 10, label: tx("ledger.order", { order: "o9" }), amount: -300 });
    morningOf(s, 29);
    expect(profitAndLoss(s)).toEqual([
      { month: 1, revenue: 1000, costs: 300, net: 700 },
      { month: 2, revenue: 0, costs: 0, net: 0 },
    ]);
  });
});

describe("bankruptcy", () => {
  test(`game over after ${BANKRUPTCY_DAYS} consecutive mornings below zero; recovering resets the count`, () => {
    const s = bare();
    s.cash = -1;
    for (const d of range(2, 11)) morningOf(s, d);
    expect(s.finance.belowZeroDays).toBe(10);
    s.cash = 0;
    morningOf(s, 12);
    expect(s.finance.belowZeroDays).toBe(0);
    s.cash = -1;
    for (const d of range(13, 13 + BANKRUPTCY_DAYS - 2)) morningOf(s, d);
    expect(s.finance.gameOver).toBeNull();
    const mails = s.mail.length;
    morningOf(s, 13 + BANKRUPTCY_DAYS - 1);
    expect(s.finance.gameOver).toEqual({ day: 13 + BANKRUPTCY_DAYS - 1, reason: tx("gameOver.cash", { days: BANKRUPTCY_DAYS }) });
    expect(s.mail.length).toBe(mails + 1);
    expect(english(s.mail.at(-1)!.subject)).toBe("We are bankrupt");
  });
});

describe("saves", () => {
  test("finance round-trips and malformed finance is refused", () => {
    const s = newState(1);
    addSlaCredit(s, "C-1", 10, tx("credit.outage", { n: 1 }));
    expect(decodeState(encodeState(s)).finance).toEqual(s.finance);
    for (const bad of [
      { ...s.finance, contracts: [{ id: "C-1" }] },
      { ...s.finance, bills: [{ id: "B-1", lines: "x" }] },
      { ...s.finance, belowZeroDays: "1" },
      { ...s.finance, gameOver: { day: 1 } },
      undefined,
    ]) {
      expect(() => decodeState(encodeState({ ...s, finance: bad as never }))).toThrow(/finance|incomplete/);
    }
  });
});
