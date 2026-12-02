/** Game calendar: day 1 is a Monday; Saturdays and Sundays are not working days. */
export const isWorkingDay = (day: number): boolean => (day - 1) % 7 < 5;

/** The day `n` working days after `day`. */
export function addWorkingDays(day: number, n: number): number {
  let d = day;
  for (let left = n; left > 0; ) if (isWorkingDay(++d)) left--;
  return d;
}

/** Mulberry32 step over a persisted 32-bit state: same seed, same sequence across saves. */
export function streamRand(stream: { state: number }): () => number {
  return () => {
    stream.state = (stream.state + 0x6d2b79f5) >>> 0;
    let t = stream.state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
