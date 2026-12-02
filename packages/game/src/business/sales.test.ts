import { describe, expect, test } from "bun:test";
import type { Quote } from "../finance/contracts.ts";
import { counterOf, decide, marketRate, penaltyFor, quoteScore } from "./sales.ts";

const ENQ = { demandMbps: 200, requestedDays: 15, requestedTermMonths: 12 };
const q = (over: Partial<Quote> = {}): Quote => ({ portMbps: 1000, commitMbps: 200, commitRate: 6, burstRate: 8, termMonths: 12, deliveryDays: 15, ...over });

describe("quote decision", () => {
  test("market rate by commit band", () => {
    expect([50, 100, 101, 500, 800, 1000, 5000].map(marketRate)).toEqual([8, 8, 6, 6, 4.5, 4.5, 3.5]);
  });

  test("decision table: accept from 0.6, counter (once) from 0.4, else decline", () => {
    expect(decide(0.6, true)).toBe("accept");
    expect(decide(0.59, true)).toBe("counter");
    expect(decide(0.4, true)).toBe("counter");
    expect(decide(0.4, false)).toBe("decline");
    expect(decide(0.39, true)).toBe("decline");
  });

  test("score: price against market, reputation, delivery, term", () => {
    // At market price, average reputation, on time: 0.25 + 0.125 + 0.25.
    expect(quoteScore(ENQ, q(), 0.5)).toBeCloseTo(0.625);
    expect(decide(quoteScore(ENQ, q(), 0.5), true)).toBe("accept");
    // 10% over market: counter; its −10% counter-offer would be accepted.
    const high = q({ commitRate: 6.6 });
    expect(decide(quoteScore(ENQ, high, 0.5), true)).toBe("counter");
    expect(counterOf(high)).toMatchObject({ commitRate: 5.94, burstRate: 7.2 });
    expect(decide(quoteScore(ENQ, counterOf(high), 0.5), false)).toBe("accept");
    // 30% over market: decline.
    expect(decide(quoteScore(ENQ, q({ commitRate: 7.8 }), 0.5), true)).toBe("decline");
    // Reputation moves the same quote across the line.
    expect(decide(quoteScore(ENQ, q({ commitRate: 6.3 }), 1), true)).toBe("accept");
    expect(decide(quoteScore(ENQ, q({ commitRate: 6.3 }), 0), true)).toBe("counter");
    // Late delivery and a longer term cost points; a port too small scores nothing.
    expect(quoteScore(ENQ, q({ deliveryDays: 30 }), 0.5)).toBeCloseTo(0.375);
    expect(quoteScore(ENQ, q({ termMonths: 24 }), 0.5)).toBeCloseTo(0.525);
    // So does a shorter term: the customer would have to renegotiate soon.
    expect(quoteScore(ENQ, q({ termMonths: 1 }), 0.5)).toBeCloseTo(0.525);
    expect(quoteScore(ENQ, q({ portMbps: 100, commitMbps: 100 }), 1)).toBe(0);
    // A low commit is priced at its expected use: burst above commit counts.
    expect(quoteScore(ENQ, q({ commitMbps: 0, burstRate: 6 }), 0.5)).toBeCloseTo(0.625);
  });

  test("late penalty: a fortieth of the monthly commit, at least $25", () => {
    expect(penaltyFor(q())).toBe(30);
    expect(penaltyFor(q({ commitMbps: 50 }))).toBe(25);
  });
});
