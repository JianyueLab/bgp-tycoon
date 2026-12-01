/** Lines of a text; a final newline does not start another line. */
function splitLines(text: string): string[] {
  if (text === "") return [];
  const lines = text.split("\n");
  if (lines[lines.length - 1] === "") lines.pop();
  return lines;
}

/** One line of an edit script: kept (` `), removed from `a` (`-`) or added from `b` (`+`). */
export interface DiffLine { op: " " | "-" | "+"; text: string }

/** Myers' O(ND) shortest edit script (deletions before insertions within a change). */
function editScript(a: string[], b: string[]): DiffLine[] {
  const n = a.length;
  const m = b.length;
  const max = n + m;
  const off = max + 1;
  const v = new Int32Array(2 * max + 3);
  const trace: Int32Array[] = [];
  let found = max === 0;
  for (let d = 0; d <= max && !found; d++) {
    trace.push(v.slice());
    for (let k = -d; k <= d; k += 2) {
      let x = k === -d || (k !== d && v[off + k - 1]! < v[off + k + 1]!) ? v[off + k + 1]! : v[off + k - 1]! + 1;
      let y = x - k;
      while (x < n && y < m && a[x] === b[y]) {
        x++;
        y++;
      }
      v[off + k] = x;
      if (x >= n && y >= m) {
        found = true;
        break;
      }
    }
  }
  // Backtrack from (n, m) through the saved V arrays.
  const ops: DiffLine[] = [];
  let x = n;
  let y = m;
  for (let d = trace.length - 1; d >= 0; d--) {
    const vd = trace[d]!;
    const k = x - y;
    const down = k === -d || (k !== d && vd[off + k - 1]! < vd[off + k + 1]!);
    const pk = down ? k + 1 : k - 1;
    const px = d === 0 ? 0 : vd[off + pk]!;
    const py = d === 0 ? 0 : px - pk;
    while (x > px && y > py) {
      y--;
      ops.push({ op: " ", text: a[--x]! });
    }
    if (d === 0) break;
    if (down) ops.push({ op: "+", text: b[--y]! });
    else ops.push({ op: "-", text: a[--x]! });
  }
  return ops.reverse();
}

const CONTEXT = 3;

function range(start: number, count: number): string {
  if (count === 1) return `${start}`;
  return `${count === 0 ? start - 1 : start},${count}`;
}

/** Every line of `a` and `b` as Myers' shortest edit script (a final newline does not start another line). */
export function diffLines(a: string, b: string): DiffLine[] {
  return editScript(splitLines(a), splitLines(b));
}

/** Unified diff text (`--- a` / `+++ b`, 3 lines of context) of an edit script; empty when nothing changed. */
export function formatUnified(ops: DiffLine[]): string {
  const changed = ops.flatMap((o, i) => (o.op === " " ? [] : [i]));
  if (changed.length === 0) return "";
  let out = "--- a\n+++ b\n";
  let i = 0;
  while (i < changed.length) {
    // Grow the hunk while the next change is within 2 × context lines.
    let j = i;
    while (j + 1 < changed.length && changed[j + 1]! - changed[j]! <= 2 * CONTEXT + 1) j++;
    const from = Math.max(0, changed[i]! - CONTEXT);
    const to = Math.min(ops.length, changed[j]! + CONTEXT + 1);
    let aLine = 1;
    let bLine = 1;
    for (let k = 0; k < from; k++) {
      if (ops[k]!.op !== "+") aLine++;
      if (ops[k]!.op !== "-") bLine++;
    }
    const hunk = ops.slice(from, to);
    const aCount = hunk.filter((o) => o.op !== "+").length;
    const bCount = hunk.filter((o) => o.op !== "-").length;
    out += `@@ -${range(aLine, aCount)} +${range(bLine, bCount)} @@\n`;
    for (const o of hunk) out += `${o.op}${o.text}\n`;
    i = j + 1;
  }
  return out;
}
