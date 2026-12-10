/**
 * bash history expansion, before parsing: `!!`, `!n`, `!-n`, `!prefix`, `!$`. Not inside single quotes, not after a
 * backslash, not before a blank, `=`, `(` or the end of the line, and not `!"` inside double quotes.
 */
export function expandHistory(line: string, history: readonly string[]): { line: string; changed: boolean } | { error: string } {
  let out = "";
  let changed = false;
  let single = false;
  let double = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i]!;
    if (c === "\\" && !single && i + 1 < line.length) {
      out += c + line[i + 1]!;
      i++;
      continue;
    }
    if (c === "'" && !double) single = !single;
    else if (c === '"' && !single) double = !double;
    if (c !== "!" || single) {
      out += c;
      continue;
    }
    const next = line[i + 1];
    const m = /^(!|\$|-?\d+|[^\s;&|<>()'"`]+)/.exec(line.slice(i + 1));
    if (next === undefined || " \t=(".includes(next) || (double && next === '"') || !m) {
      out += c;
      continue;
    }
    const ev = m[1]!;
    const entry = event(ev, history);
    if (entry === null) return { error: `bash: !${ev}: event not found` };
    out += entry;
    changed = true;
    i += ev.length;
  }
  return { line: out, changed };
}

function event(ev: string, history: readonly string[]): string | null {
  const last = history.at(-1);
  if (ev === "!") return last ?? null;
  if (ev === "$") return last === undefined ? null : (last.trim().split(/\s+/).at(-1) ?? null);
  if (/^-?\d+$/.test(ev)) {
    const n = Number(ev);
    return history[n < 0 ? history.length + n : n - 1] ?? null;
  }
  for (let k = history.length - 1; k >= 0; k--) if (history[k]!.startsWith(ev)) return history[k]!;
  return null;
}
