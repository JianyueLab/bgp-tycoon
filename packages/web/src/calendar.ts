export interface CalendarDate {
  year: number;
  month: number;
  day: number;
}

/** Tick 0 is Y1 M01 D01. 365-day years, 30-day months; month 12 absorbs days 330..364. */
export function calendar(tick: number): CalendarDate {
  const year = Math.floor(tick / 365) + 1;
  const doy = tick - (year - 1) * 365;
  const month = Math.min(12, Math.floor(doy / 30) + 1);
  return { year, month, day: doy - (month - 1) * 30 + 1 };
}

const pad2 = (n: number) => String(n).padStart(2, "0");

export function dateLabel(tick: number): string {
  const { year, month, day } = calendar(tick);
  return `Y${year} M${pad2(month)} D${pad2(day)}`;
}
