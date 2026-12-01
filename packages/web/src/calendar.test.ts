import { expect, test } from "bun:test";
import { calendar, dateLabel } from "./calendar.ts";

test("dateLabel follows 30-day months with month 12 absorbing the rest of the year", () => {
  const cases: [number, string][] = [
    [0, "Y1 M01 D01"],
    [29, "Y1 M01 D30"],
    [30, "Y1 M02 D01"],
    [359, "Y1 M12 D30"],
    [364, "Y1 M12 D35"],
    [365, "Y2 M01 D01"],
    [3649, "Y10 M12 D35"],
  ];
  for (const [tick, label] of cases) expect(dateLabel(tick)).toBe(label);
  expect(calendar(30)).toEqual({ year: 1, month: 2, day: 1 });
});
