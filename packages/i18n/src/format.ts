/**
 * A small ICU-style message formatter (spec §10). Placeholders:
 *
 *   {name}                       the param as is (a number without grouping: ASNs, days, ports)
 *   {name, number}               a grouped number in the locale
 *   {name, money}                dollars in the locale
 *   {name, list}                 an array as a conjunction ("a, b and c")
 *   {name, lines}                an array, one item per line
 *   {name, plural, =0 {…} one {…} other {…}}   `#` in a branch is the number
 *   {name, select, a {…} other {…}}
 *
 * There is no escaping: templates never contain literal braces (configuration goes in params).
 */

export type Node = string | Hash | Arg;
interface Hash {
  hash: true;
}
interface Arg {
  name: string;
  type: string | null;
  branches: Record<string, Node[]> | null;
}

const cache = new Map<string, Node[]>();

export function parse(src: string): Node[] {
  let nodes = cache.get(src);
  if (!nodes) {
    const p = { src, i: 0 };
    nodes = parseNodes(p, false);
    if (p.i < src.length) throw new Error(`unbalanced "}" at ${p.i} in: ${src}`);
    cache.set(src, nodes);
  }
  return nodes;
}

interface Cursor {
  src: string;
  i: number;
}

function parseNodes(p: Cursor, inPlural: boolean): Node[] {
  const out: Node[] = [];
  let text = "";
  while (p.i < p.src.length) {
    const ch = p.src[p.i]!;
    if (ch === "}") break;
    if (ch === "{") {
      if (text) out.push(text);
      text = "";
      out.push(parseArg(p));
      continue;
    }
    if (ch === "#" && inPlural) {
      if (text) out.push(text);
      text = "";
      out.push({ hash: true });
      p.i++;
      continue;
    }
    text += ch;
    p.i++;
  }
  if (text) out.push(text);
  return out;
}

function parseArg(p: Cursor): Arg {
  const { src } = p;
  p.i++; // {
  const word = (): string => {
    const start = p.i;
    while (p.i < src.length && !",{}".includes(src[p.i]!)) p.i++;
    return src.slice(start, p.i).trim();
  };
  const name = word();
  if (!name) throw new Error(`empty placeholder at ${p.i} in: ${src}`);
  if (src[p.i] === "}") {
    p.i++;
    return { name, type: null, branches: null };
  }
  if (src[p.i] !== ",") throw new Error(`bad placeholder "${name}" in: ${src}`);
  p.i++;
  const type = word();
  if (src[p.i] === "}") {
    p.i++;
    if (type === "plural" || type === "select") throw new Error(`${type} "${name}" has no branches in: ${src}`);
    return { name, type, branches: null };
  }
  if (src[p.i] !== "," || (type !== "plural" && type !== "select")) throw new Error(`bad placeholder "${name}" in: ${src}`);
  p.i++;
  const branches: Record<string, Node[]> = {};
  for (;;) {
    while (p.i < src.length && /\s/.test(src[p.i]!)) p.i++;
    if (src[p.i] === "}") {
      p.i++;
      break;
    }
    const start = p.i;
    while (p.i < src.length && !/[\s{}]/.test(src[p.i]!)) p.i++;
    const sel = src.slice(start, p.i);
    while (p.i < src.length && /\s/.test(src[p.i]!)) p.i++;
    if (!sel || src[p.i] !== "{") throw new Error(`bad branch in "${name}" in: ${src}`);
    p.i++;
    branches[sel] = parseNodes(p, type === "plural");
    if (src[p.i] !== "}") throw new Error(`unclosed branch "${sel}" in: ${src}`);
    p.i++;
  }
  if (!("other" in branches)) throw new Error(`${type} "${name}" has no "other" branch in: ${src}`);
  return { name, type, branches };
}

/** Placeholder names a template uses, for checking catalogues against `en`. */
export function placeholders(src: string): Set<string> {
  const names = new Set<string>();
  const walk = (nodes: Node[]) => {
    for (const n of nodes) {
      if (typeof n === "string" || "hash" in n) continue;
      names.add(n.name);
      if (n.branches) for (const b of Object.values(n.branches)) walk(b);
    }
  };
  walk(parse(src));
  return names;
}

export interface Formatters<P> {
  locale: string;
  /** Renders one param value with no explicit type. */
  value(v: P): string;
  number(n: number): string;
  money(n: number): string;
  list(items: string[]): string;
}

export function formatNodes<P>(nodes: Node[], params: Readonly<Record<string, P>>, f: Formatters<P>, hash: number | null = null): string {
  let out = "";
  for (const n of nodes) {
    if (typeof n === "string") out += n;
    else if ("hash" in n) out += hash === null ? "#" : f.number(hash);
    else if (!(n.name in params)) out += `{${n.name}}`;
    else out += arg(n, params[n.name]!, params, f);
  }
  return out;
}

function arg<P>(n: Arg, v: P, params: Readonly<Record<string, P>>, f: Formatters<P>): string {
  switch (n.type) {
    case null:
      return f.value(v);
    case "number":
      return f.number(Number(v));
    case "money":
      return f.money(Number(v));
    case "list":
    case "lines": {
      const items = Array.isArray(v) ? (v as P[]).map((x) => f.value(x)) : [f.value(v)];
      return n.type === "list" ? f.list(items) : items.join("\n");
    }
    case "plural": {
      const num = Number(v);
      const b = n.branches!;
      const branch = b[`=${num}`] ?? b[new Intl.PluralRules(f.locale).select(num)] ?? b.other!;
      return formatNodes(branch, params, f, num);
    }
    case "select": {
      const b = n.branches!;
      return formatNodes(b[String(v)] ?? b.other!, params, f);
    }
    default:
      return f.value(v);
  }
}
