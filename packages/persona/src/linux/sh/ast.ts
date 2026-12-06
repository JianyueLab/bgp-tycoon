/** The shell's syntax tree: plain data, so a pending `-i` prompt can carry the rest of its line (Task 13). */

export type WordPart =
  /** Literal text; `quoted` text came from '…', "…" or a backslash and is neither split nor globbed. */
  | { kind: "lit"; text: string; quoted: boolean }
  /** `$NAME`, `${NAME}` and the special parameters `$? $$ $0 $# $1…$9 $@ $*`. */
  | { kind: "param"; name: string; quoted: boolean }
  /** `$(…)` or backquotes; `list` is null for an empty substitution. */
  | { kind: "subst"; list: List | null; quoted: boolean }
  /** `~` at the start of a word, alone or before `/`. */
  | { kind: "tilde" };

export interface Word {
  parts: WordPart[];
  /** The word as typed, for messages (`bash: $f: ambiguous redirect`). */
  src: string;
}

export type RedirectOp = ">" | ">>" | "<" | "2>" | "2>>" | "&>";
export type Redirect = { op: RedirectOp; target: Word } | { op: "2>&1" };

export interface SimpleCommand {
  /** Leading `NAME=value` words. */
  assigns: { name: string; value: Word }[];
  words: Word[];
  redirects: Redirect[];
}

export interface Pipeline {
  commands: SimpleCommand[];
}

export type ListOp = ";" | "&&" | "||";

export interface ListItem {
  op: ListOp;
  pipeline: Pipeline;
}

/** Pipelines joined by `;`, `&&` and `||`, which bind equally, left to right. */
export interface List {
  first: Pipeline;
  rest: ListItem[];
}

export interface ParseError {
  error: string;
}

const part = (p: WordPart): string => {
  if (p.kind === "tilde") return "~";
  if (p.kind === "lit") return p.quoted ? `'${p.text}'` : p.text;
  const body = p.kind === "param" ? `\${${p.name}}` : `$(${p.list ? formatList(p.list) : ""})`;
  return p.quoted ? `"${body}"` : body;
};
const word = (w: Word): string => w.parts.map(part).join("");
const redirect = (r: Redirect): string => (r.op === "2>&1" ? "2>&1" : `${r.op}${word(r.target)}`);
const command = (c: SimpleCommand): string =>
  [...c.assigns.map((a) => `${a.name}=${word(a.value)}`), ...c.words.map(word), ...c.redirects.map(redirect)].join(" ");
const pipeline = (p: Pipeline): string => p.commands.map(command).join(" | ");

/** Canonical text of a list, for tests and debugging: quoted text in '…', parameters as ${NAME}, substitutions as $(…). */
export function formatList(l: List): string {
  return [pipeline(l.first), ...l.rest.map((i) => `${i.op} ${pipeline(i.pipeline)}`)].join(" ");
}
