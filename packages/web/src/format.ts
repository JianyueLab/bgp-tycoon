/** Cents to whole dollars, truncated toward zero: `$1,234,567`, `-$500`. */
export function money(cents: number): string {
  const dollars = Math.trunc(cents / 100);
  const digits = String(Math.abs(dollars)).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${dollars < 0 ? "-" : ""}$${digits}`;
}

/** `800 Mbps`, `1.5 Gbps`. */
export function mbps(n: number): string {
  if (Math.abs(n) < 1000) return `${n} Mbps`;
  return `${Number((n / 1000).toFixed(2))} Gbps`;
}

/** Permille to `87.5%`. */
export function percent(permille: number): string {
  return `${(permille / 10).toFixed(1)}%`;
}

/** A per-Mbps rate in cents to dollars and cents: `$0.75`. */
export function rate(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}
