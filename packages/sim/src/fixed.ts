/** Fixed-point scale: 1.000 is stored as 1000. */
export const FIX = 1000;

/** Integer division truncated toward zero. The only place `/` is allowed in sim. */
export function idiv(a: number, b: number): number {
  if (b === 0) throw new RangeError("idiv: division by zero");
  return Math.trunc(a / b);
}

/** Multiply two fixed-point values. */
export function fmul(a: number, b: number): number {
  return idiv(a * b, FIX);
}

/** Throw unless `n` is a safe integer. */
export function assertInt(n: number, what: string): number {
  if (!Number.isSafeInteger(n)) throw new RangeError(`${what}: not a safe integer: ${n}`);
  return n;
}
