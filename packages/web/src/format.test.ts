import { expect, test } from "bun:test";
import { mbps, money, percent, rate } from "./format.ts";

test("money truncates cents to grouped dollars", () => {
  expect(money(123456789)).toBe("$1,234,567");
  expect(money(-50000)).toBe("-$500");
  expect(money(0)).toBe("$0");
  expect(money(99)).toBe("$0");
});

test("mbps switches to Gbps from 1000", () => {
  expect(mbps(1500)).toBe("1.5 Gbps");
  expect(mbps(800)).toBe("800 Mbps");
  expect(mbps(1000)).toBe("1 Gbps");
});

test("percent formats permille", () => {
  expect(percent(875)).toBe("87.5%");
  expect(percent(0)).toBe("0.0%");
});

test("rate shows dollars and cents", () => {
  expect(rate(75)).toBe("$0.75");
  expect(rate(125)).toBe("$1.25");
});
