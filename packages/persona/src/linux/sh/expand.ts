import type { Files } from "../fs.ts";
import type { List, Word } from "./ast.ts";
import { expandGlob } from "./glob.ts";

/** `$$`: the game's shell always has this process id. */
export const SHELL_PID = 2187;

export interface ExpandEnv {
  vars: Readonly<Record<string, string>>;
  lastStatus: number;
  fs: Files;
  cwd: string;
  /** Standard output of a command substitution, trailing newlines removed. */
  substitute(list: List | null): string;
}

const IFS = /[ \t\n]+/;

function param(name: string, env: ExpandEnv): string {
  if (name === "?") return String(env.lastStatus);
  if (name === "$") return String(SHELL_PID);
  if (name === "0") return "bash";
  if (name === "#") return "0";
  if (/^\d+$/.test(name) || name === "@" || name === "*") return "";
  return Object.hasOwn(env.vars, name) ? env.vars[name]! : "";
}

/** What `~` expands to: $HOME, or root's home when HOME is unset. */
const home = (env: ExpandEnv): string => (Object.hasOwn(env.vars, "HOME") ? env.vars.HOME! : "/root");

/** A field being built: its text, the same text as a glob pattern (quoted parts escaped), and whether it exists yet. */
interface Field {
  text: string;
  pattern: string;
  glob: boolean;
  touched: boolean;
}
const field = (): Field => ({ text: "", pattern: "", glob: false, touched: false });

/** Tilde, parameter and command substitution, word splitting of unquoted results, pathname expansion, quote removal. */
function expandFields(w: Word, env: ExpandEnv): string[] {
  const fields: Field[] = [];
  let cur = field();
  const quoted = (s: string): void => {
    cur.text += s;
    cur.pattern += s.replace(/[\\*?[\]]/g, "\\$&");
    cur.touched = true;
  };
  const unquoted = (s: string): void => {
    cur.text += s;
    cur.pattern += s.replace(/\\/g, "\\\\");
    if (/[*?[]/.test(s)) cur.glob = true;
    if (s !== "") cur.touched = true;
  };
  for (const p of w.parts) {
    if (p.kind === "tilde") quoted(home(env));
    else if (p.kind === "lit") (p.quoted ? quoted : unquoted)(p.text);
    else {
      const value = p.kind === "param" ? param(p.name, env) : env.substitute(p.list);
      if (p.quoted) quoted(value);
      else
        value.split(IFS).forEach((piece, k) => {
          if (k > 0) {
            fields.push(cur);
            cur = field();
          }
          unquoted(piece);
        });
    }
  }
  fields.push(cur);
  return fields
    .filter((f) => f.touched)
    .flatMap((f) => {
      if (!f.glob) return [f.text];
      const matches = expandGlob(env.fs, env.cwd, f.pattern);
      return matches.length > 0 ? matches : [f.text];
    });
}

export function expandWords(words: readonly Word[], env: ExpandEnv): string[] {
  return words.flatMap((w) => expandFields(w, env));
}

/** An assignment value: expanded but neither split nor globbed. */
export function expandWord(w: Word, env: ExpandEnv): string {
  return w.parts.map((p) => (p.kind === "tilde" ? home(env) : p.kind === "lit" ? p.text : p.kind === "param" ? param(p.name, env) : env.substitute(p.list))).join("");
}

/** A redirect target: exactly one field, else null (`ambiguous redirect`). */
export function expandRedirect(w: Word, env: ExpandEnv): string | null {
  const f = expandFields(w, env);
  return f.length === 1 ? f[0]! : null;
}
