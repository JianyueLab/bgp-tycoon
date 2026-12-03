/**
 * vendor-x configuration trees: set commands walked through the schema, the hierarchical (brace) and set
 * displays, and `show | compare`. A configuration is stored as its set display (M4 plan decision 2).
 */
import { ROOT, type Kid, type SNode, type Val } from "./schema.ts";

/** One statement of a configuration tree. */
export interface TNode {
  /** Identity among its siblings: `protocols`, `group upstream-a`, `peer-as`, `xe-0/0/0`, `route-filter 10.0.0.0/8`. */
  key: string;
  kind: "box" | "named" | "leaf" | "list" | "flag";
  /** Keyword; empty for a bare value (interface names, prefix-list entries). */
  kw: string;
  /** Value of a named statement or leaf; for a named leaf its name. */
  value: string;
  /** List values; for a named leaf its one value. */
  values: string[];
  kids: TNode[];
  /** Position of its keyword in the parent's schema, so siblings print in schema order. */
  rank: number;
  choice: string | null;
  /** Printed on one line with its only child (`route 0.0.0.0/0 next-hop 192.0.2.1;`). */
  inline: boolean;
}

export const emptyTree = (): TNode => ({ key: "", kind: "box", kw: "", value: "", values: [], kids: [], rank: 0, choice: null, inline: false });

/** A CLI error: the hierarchy where it happened, the offending word and the message. */
export interface CliError {
  path: string[];
  word: string | null;
  message: string;
  /** Set when the line ended where this value was expected (for `?` help). */
  expect?: Val;
}

/** Junos-style error block: `[edit protocols bgp]`, the word, then the message. */
export function formatCliError(e: CliError): string[] {
  return [`[edit${e.path.length ? ` ${e.path.join(" ")}` : ""}]`, ...(e.word === null ? [] : [`  '${e.word}'`]), `    ${e.message}`];
}

/** Splits a CLI line into words: `"…"` is one word, `[` and `]` stand alone. A `|` and what follows is returned apart. */
export function tokenize(line: string): { words: string[]; pipes: string[][] } | string {
  const words: string[] = [];
  const pipes: string[][] = [];
  let cur = words;
  let word: string | null = null;
  const flush = (): void => {
    if (word !== null) cur.push(word);
    word = null;
  };
  for (let i = 0; i < line.length; i++) {
    const c = line[i]!;
    if (c === " " || c === "\t") flush();
    else if (c === '"') {
      const end = line.indexOf('"', i + 1);
      if (end === -1) return "syntax error: unterminated quoted string";
      word = (word ?? "") + line.slice(i + 1, end);
      i = end;
    } else if (c === "[" || c === "]") {
      flush();
      cur.push(c);
    } else if (c === "|") {
      flush();
      cur = [];
      pipes.push(cur);
    } else word = (word ?? "") + c;
  }
  flush();
  return { words, pipes };
}

/** One step of a walked path: the statement it names and the schema below it. */
export interface Step {
  key: string;
  kind: TNode["kind"];
  kw: string;
  value: string;
  values: string[];
  rank: number;
  choice: string | null;
  inline: boolean;
  /** Schema of the statement's children (boxes and named statements). */
  below: SNode | null;
  /** The value of a leaf or list was left out (allowed by `delete`). */
  bare: boolean;
  /** A flag or leaf inside a one-line box (`local-as 65001 private no-prepend-global-as`): the words after it are its siblings. */
  sibling?: true;
}

export const stepText = (s: Pick<Step, "kind" | "kw" | "value" | "values">): string => {
  switch (s.kind) {
    case "box":
    case "flag":
      return s.kw;
    case "named":
      return s.kw === "" ? s.value : `${s.kw} ${s.value}`;
    case "leaf":
      return s.values.length ? `${s.kw} ${s.value} ${s.values[0]}` : s.value === "" ? s.kw : s.kw === "" ? s.value : `${s.kw} ${s.value}`;
    case "list":
      return s.values.length === 0 ? s.kw : s.values.length === 1 ? `${s.kw} ${s.values[0]}` : `${s.kw} [ ${s.values.join(" ")} ]`;
  }
};

/** Keyword matching by exact name or unambiguous prefix, as the Junos CLI does. */
function findKid(kids: readonly Kid[], word: string): { kid: Kid; rank: number } | null {
  const exact = kids.findIndex((k) => k.name === word);
  if (exact !== -1) return { kid: kids[exact]!, rank: exact };
  const hits = kids.map((k, rank) => ({ kid: k, rank })).filter((x) => x.kid.name.startsWith(word));
  return hits.length === 1 ? hits[0]! : null;
}

export type WalkMode = "set" | "delete" | "edit" | "show";

/**
 * Walks `words` from the top of the hierarchy. `set` needs every value; `delete` and `show` may leave out the value
 * of the last leaf or list; `edit` must end on a container.
 */
export function walk(words: readonly string[], mode: WalkMode): { steps: Step[]; next: SNode } | CliError {
  const steps: Step[] = [];
  const path = (): string[] => steps.map(stepText);
  let cur: SNode = ROOT;
  let i = 0;
  while (i < words.length) {
    const w = words[i]!;
    if (cur.k !== "box") return { path: path(), word: w, message: "syntax error, expecting <statement>" };
    const hit = findKid(cur.kids, w);
    if (!hit) {
      if (cur.pos) {
        const v = cur.pos.v.take(words, i);
        if (!v) return { path: path(), word: w, message: `syntax error, expecting <statement> or ${cur.pos.v.label}` };
        // Ranked before the keyword statements: Junos prints it right after the container's keyword.
        steps.push({ key: cur.pos.key, kind: "leaf", kw: "", value: v.text, values: [], rank: -1, choice: null, inline: false, below: null, bare: false });
        i += v.n;
        continue;
      }
      if (cur.any) {
        const v = cur.any.v.take(words, i);
        if (!v) return { path: path(), word: w, message: `syntax error, expecting <statement> or ${cur.any.v.label}` };
        steps.push({ key: v.text, kind: "named", kw: "", value: v.text, values: [], rank: cur.kids.length, choice: null, inline: false, below: cur.any.body, bare: false });
        cur = cur.any.body;
        i += v.n;
        continue;
      }
      return { path: path(), word: w, message: "syntax error, expecting <statement>" };
    }
    const { kid, rank } = hit;
    const node = kid.node;
    const base = { kw: kid.name, rank, choice: kid.choice ?? null, inline: false, bare: false };
    // In a one-line box, flags and leaves are followed by their siblings.
    const flat = cur.flat === true;
    i++;
    const value = (v: Val): { text: string } | CliError | null => {
      if (i >= words.length) return null;
      if (v.unsupported?.(words[i]!)) return { path: path(), word: `${kid.name} ${words[i]}`, message: "not supported by the game" };
      const got = v.take(words, i);
      if (!got) return { path: path(), word: words[i]!, message: `syntax error, expecting ${v.label}` };
      i += got.n;
      return { text: got.text };
    };
    const missing = (v: Val): CliError => ({ path: path(), word: kid.name, message: `syntax error, expecting ${v.label}`, expect: v });
    switch (node.k) {
      case "unsupported":
        return { path: path(), word: kid.name, message: "not supported by the game" };
      case "box":
        steps.push({ ...base, inline: node.flat ?? false, key: kid.name, kind: "box", value: "", values: [], below: node });
        cur = node;
        break;
      case "flag":
        steps.push({ ...base, key: kid.name, kind: "flag", value: "", values: [], below: null, ...(flat && { sibling: true as const }) });
        if (!flat) cur = { k: "flag" };
        break;
      case "named": {
        const v = value(node.v);
        if (v === null) {
          if (mode === "delete" || mode === "show") {
            steps.push({ ...base, key: kid.name, kind: "named", value: "", values: [], below: null, bare: true });
            return { steps, next: { k: "flag" } };
          }
          return missing(node.v);
        }
        if ("message" in v) return v;
        const below = typeof node.body === "function" ? node.body(v.text) : node.body;
        steps.push({ ...base, inline: node.inline ?? false, key: `${kid.name} ${v.text}`, kind: "named", value: v.text, values: [], below });
        cur = below;
        break;
      }
      case "leaf": {
        const v = value(node.v);
        if (v === null) {
          if (mode === "set" || mode === "edit") return missing(node.v);
          steps.push({ ...base, key: kid.name, kind: "leaf", value: "", values: [], below: null, bare: true });
          break;
        }
        if ("message" in v) return v;
        steps.push({ ...base, key: kid.name, kind: "leaf", value: v.text, values: [], below: null, ...(flat && { sibling: true as const }) });
        if (!flat) cur = { k: "flag" };
        break;
      }
      case "namedLeaf": {
        const n = value(node.v);
        if (n === null) return missing(node.v);
        if ("message" in n) return n;
        const v = value(node.val);
        if (v === null) {
          if (mode === "set" || mode === "edit") return missing(node.val);
          steps.push({ ...base, key: `${kid.name} ${n.text}`, kind: "leaf", value: n.text, values: [], below: null, bare: true });
          break;
        }
        if ("message" in v) return v;
        steps.push({ ...base, key: `${kid.name} ${n.text}`, kind: "leaf", value: n.text, values: [v.text], below: null });
        cur = { k: "flag" };
        break;
      }
      case "list": {
        const vals: string[] = [];
        if (words[i] === "[") {
          i++;
          while (i < words.length && words[i] !== "]") {
            const v = value(node.v);
            if (v === null) break;
            if ("message" in v) return v;
            vals.push(v.text);
          }
          if (words[i] !== "]") return { path: path(), word: kid.name, message: "syntax error, expecting ']'" };
          i++;
          if (vals.length === 0) return missing(node.v);
        } else {
          const v = value(node.v);
          if (v === null) {
            if (mode === "set" || mode === "edit") return missing(node.v);
          } else if ("message" in v) return v;
          else vals.push(v.text);
        }
        steps.push({ ...base, key: kid.name, kind: "list", value: "", values: vals, below: null, bare: vals.length === 0 });
        cur = { k: "flag" };
        break;
      }
    }
  }
  if (mode === "edit" && steps.length > 0 && !(steps.at(-1)!.below?.k === "box")) {
    return { path: path().slice(0, -1), word: stepText(steps.at(-1)!), message: "syntax error, expecting <statement> with children" };
  }
  return { steps, next: cur };
}

const child = (n: TNode, key: string): TNode | undefined => n.kids.find((k) => k.key === key);

/** Inserts `node` among `parent`'s children after those of the same or lower rank. */
function insert(parent: TNode, node: TNode): void {
  let at = parent.kids.length;
  while (at > 0 && parent.kids[at - 1]!.rank > node.rank) at--;
  parent.kids.splice(at, 0, node);
}

const nodeOf = (s: Step): TNode => ({ key: s.key, kind: s.kind, kw: s.kw, value: s.value, values: [...s.values], kids: [], rank: s.rank, choice: s.choice, inline: s.inline });

/** A leaf written without its keyword (`teardown 80 …`), or a statement of a one-line box: the words after it are its siblings, not its children. */
const positional = (s: Step): boolean => (s.kind === "leaf" && s.kw === "") || s.sibling === true;

/** `set`: creates the path; a leaf takes the new value, a list gains values, a choice replaces its group. */
export function setPath(root: TNode, steps: readonly Step[]): void {
  let cur = root;
  for (const s of steps) {
    let n = child(cur, s.key);
    if (s.choice !== null) cur.kids = cur.kids.filter((k) => k.choice !== s.choice || k.key === s.key);
    if (!n) {
      n = nodeOf(s);
      insert(cur, n);
    } else if (s.kind === "leaf") {
      n.value = s.value;
      n.values = [...s.values];
    } else if (s.kind === "list") {
      for (const v of s.values) if (!n.values.includes(v)) n.values.push(v);
    }
    if (!positional(s)) cur = n;
  }
}

/** `delete`: removes the statement (or the given list values); false when it does not exist. */
export function deletePath(root: TNode, steps: readonly Step[]): boolean {
  let parent = root;
  for (const [i, s] of steps.entries()) {
    const n = s.bare && s.kind === "named" ? undefined : child(parent, s.key);
    if (s.bare && s.kind === "named") {
      // `delete interfaces` style: a keyword without its name removes every statement of that keyword.
      const before = parent.kids.length;
      parent.kids = parent.kids.filter((k) => k.kw !== s.kw);
      return parent.kids.length < before;
    }
    if (!n) return false;
    if (i === steps.length - 1) {
      if (s.kind === "list" && s.values.length > 0) {
        if (!s.values.every((v) => n.values.includes(v))) return false;
        n.values = n.values.filter((v) => !s.values.includes(v));
        if (n.values.length > 0) return true;
      } else if (s.kind === "leaf" && !s.bare && (n.value !== s.value || (s.values.length > 0 && n.values[0] !== s.values[0]))) return false;
      parent.kids = parent.kids.filter((k) => k !== n);
      return true;
    }
    if (!positional(s)) parent = n;
  }
  return false;
}

/** The statement at `steps`, or undefined. A bare named keyword gives a container of every statement with it. */
export function nodeAt(root: TNode, steps: readonly Step[]): TNode | undefined {
  let cur: TNode | undefined = root;
  for (const [i, s] of steps.entries()) {
    if (!cur) return undefined;
    if (s.bare && s.kind === "named") return { ...emptyTree(), kids: cur.kids.filter((k) => k.kw === s.kw) };
    if (positional(s) && i < steps.length - 1) continue;
    cur = child(cur, s.key);
  }
  return cur;
}

/** Brace display of `n`'s children at `depth` (4 spaces per level). */
export function renderKids(n: TNode, depth = 0): string[] {
  return n.kids.flatMap((k) => renderNode(k, depth));
}

function renderNode(n: TNode, depth: number): string[] {
  const pad = " ".repeat(depth * 4);
  const text = stepText(n);
  if (n.kids.length === 0) return [`${pad}${text};`];
  if (n.inline && (n.kind === "box" ? n.kids.every((k) => k.kids.length === 0) : n.kids.length === 1 && n.kids[0]!.kids.length === 0)) return [`${pad}${[text, ...n.kids.map(stepText)].join(" ")};`];
  return [`${pad}${text} {`, ...renderKids(n, depth + 1), `${pad}}`];
}

/** Set display: one `set` line per leaf statement, prefixed by `prefix`. */
export function setLines(n: TNode, prefix: string[] = []): string[] {
  return n.kids.flatMap((k) => {
    const path = [...prefix, stepText(k)];
    return k.kids.length === 0 ? [`set ${path.join(" ")}`] : setLines(k, path);
  });
}

/** The stored form of a tree. */
export const serialize = (t: TNode): string => setLines(t).map((l) => `${l}\n`).join("");

/** Parses a stored configuration (set lines); throws on a line the schema refuses (stored text is always valid). */
export function parseConfig(text: string): TNode {
  const root = emptyTree();
  for (const line of text.split("\n")) {
    if (line.trim() === "") continue;
    const t = tokenize(line);
    if (typeof t === "string" || t.words[0] !== "set") throw new Error(`bad stored line: ${line}`);
    const w = walk(t.words.slice(1), "set");
    if ("message" in w) throw new Error(`bad stored line: ${line}: ${w.message}`);
    setPath(root, w.steps);
  }
  return root;
}

/** `show | compare`: Junos-style diff of `next` against `prev`, with `[edit …]` headers. */
export function compare(prev: TNode, next: TNode): string[] {
  const out: string[] = [];
  const walkDiff = (a: TNode, b: TNode, path: string[]): void => {
    const lines: string[] = [];
    const nested: [TNode, TNode, string[]][] = [];
    const sign = (s: "+" | "-", n: TNode) => renderNode(n, 0).map((l) => `${s}   ${l}`);
    const keys = [...a.kids.map((k) => k.key), ...b.kids.map((k) => k.key).filter((k) => !a.kids.some((x) => x.key === k))];
    // Walk in the new tree's order, removed statements where they were.
    const order = [...b.kids.map((k) => k.key), ...keys.filter((k) => !b.kids.some((x) => x.key === k))];
    for (const key of order) {
      const x = child(a, key);
      const y = child(b, key);
      if (x && !y) lines.push(...sign("-", x));
      else if (!x && y) lines.push(...sign("+", y));
      else if (x && y) {
        const leafy = x.kids.length === 0 || y.kids.length === 0 || x.inline;
        if (leafy) {
          const rx = renderNode(x, 0).join("\n");
          const ry = renderNode(y, 0).join("\n");
          if (rx !== ry) lines.push(...sign("-", x), ...sign("+", y));
        } else nested.push([x, y, [...path, stepText(y)]]);
      }
    }
    if (lines.length) out.push(`[edit${path.length ? ` ${path.join(" ")}` : ""}]`, ...lines);
    for (const [x, y, p] of nested) walkDiff(x, y, p);
  };
  walkDiff(prev, next, []);
  return out;
}
