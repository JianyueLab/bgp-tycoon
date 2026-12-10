/** Terminal line editing: decoding xterm input into keys, editing a line, applying completions. */

export type Key =
  | { kind: "text"; text: string }
  | {
      kind:
        | "enter" | "backspace" | "delete" | "tab" | "left" | "right" | "up" | "down" | "home" | "end" | "wordLeft" | "wordRight"
        | "pageUp" | "pageDown" | "escape" | "lastArg" | "deleteWordLeft" | "deleteWordRight";
    }
  /** Ctrl + letter that is not plain editing: c, d, l, u, k, w, r, y, g. */
  | { kind: "ctrl"; char: string };

type Named = Exclude<Key, { kind: "text" } | { kind: "ctrl" }>["kind"];

const CONTROL: Record<string, Key> = {
  "\r": { kind: "enter" },
  "\n": { kind: "enter" },
  "\x7f": { kind: "backspace" },
  "\b": { kind: "backspace" },
  "\t": { kind: "tab" },
  "\x01": { kind: "home" },
  "\x05": { kind: "end" },
  "\x02": { kind: "left" },
  "\x06": { kind: "right" },
  "\x10": { kind: "up" },
  "\x0e": { kind: "down" },
  "\x03": { kind: "ctrl", char: "c" },
  "\x04": { kind: "ctrl", char: "d" },
  "\x0c": { kind: "ctrl", char: "l" },
  "\x15": { kind: "ctrl", char: "u" },
  "\x0b": { kind: "ctrl", char: "k" },
  "\x17": { kind: "ctrl", char: "w" },
  "\x12": { kind: "ctrl", char: "r" },
  "\x19": { kind: "ctrl", char: "y" },
  "\x07": { kind: "ctrl", char: "g" },
};

const FINAL: Record<string, Named> = { A: "up", B: "down", C: "right", D: "left", H: "home", F: "end" };
const TILDE: Record<string, Named> = { "1": "home", "7": "home", "4": "end", "8": "end", "3": "delete", "5": "pageUp", "6": "pageDown" };

function escape(seq: string): Key | null {
  if (seq === "\x1b") return { kind: "escape" };
  if (seq === "\x1b.") return { kind: "lastArg" };
  if (seq === "\x1bd") return { kind: "deleteWordRight" };
  if (seq === "\x1b\x7f" || seq === "\x1b\b") return { kind: "deleteWordLeft" };
  const ss3 = /^\x1bO([A-DHF])$/.exec(seq);
  if (ss3) return { kind: FINAL[ss3[1]!]! };
  if (seq === "\x1bb") return { kind: "wordLeft" };
  if (seq === "\x1bf") return { kind: "wordRight" };
  const csi = /^\x1b\[([0-9;]*)([A-Za-z~])$/.exec(seq);
  if (!csi) return null;
  const [, params = "", final = ""] = csi;
  if (final === "~") {
    const named = TILDE[params.split(";")[0] ?? ""];
    return named ? { kind: named } : null;
  }
  const named = FINAL[final];
  if (!named) return null;
  // Ctrl or Alt with an arrow moves by word.
  if (params.endsWith(";5") || params.endsWith(";3")) {
    if (named === "left") return { kind: "wordLeft" };
    if (named === "right") return { kind: "wordRight" };
  }
  return { kind: named };
}

/** Splits xterm `onData` input (keystrokes or pasted text) into keys; unknown sequences are dropped. */
export function parseKeys(data: string): Key[] {
  const keys: Key[] = [];
  let text = "";
  const flush = () => {
    if (text) keys.push({ kind: "text", text });
    text = "";
  };
  const push = (key: Key | null | undefined) => {
    if (!key) return;
    flush();
    keys.push(key);
  };
  for (let i = 0; i < data.length; i++) {
    const c = data[i]!;
    if (c === "\x1b") {
      const m = /^\x1b(?:\[[0-9;]*[A-Za-z~]|O[A-Za-z]|[A-Za-z.\x7f\b])?/.exec(data.slice(i))!;
      push(escape(m[0]));
      i += m[0].length - 1;
    } else if (c < " " || c === "\x7f") {
      if (c === "\r" && data[i + 1] === "\n") i++;
      push(CONTROL[c]);
    } else {
      text += c;
    }
  }
  flush();
  return keys;
}

export interface Line {
  buf: string;
  /** Cursor offset into `buf`. */
  cur: number;
}

export const EMPTY_LINE: Line = { buf: "", cur: 0 };

const wordStart = (buf: string, cur: number) => {
  let i = cur;
  while (i > 0 && buf[i - 1] === " ") i--;
  while (i > 0 && buf[i - 1] !== " ") i--;
  return i;
};
const wordEnd = (buf: string, cur: number) => {
  let i = cur;
  while (i < buf.length && buf[i] === " ") i++;
  while (i < buf.length && buf[i] !== " ") i++;
  return i;
};
/** readline's words for Alt+Backspace and Alt+D: runs of letters and digits. */
const isWordChar = (c: string | undefined): boolean => c !== undefined && /[A-Za-z0-9]/.test(c);
const alnumStart = (buf: string, cur: number) => {
  let i = cur;
  while (i > 0 && !isWordChar(buf[i - 1])) i--;
  while (i > 0 && isWordChar(buf[i - 1])) i--;
  return i;
};
const alnumEnd = (buf: string, cur: number) => {
  let i = cur;
  while (i < buf.length && !isWordChar(buf[i])) i++;
  while (i < buf.length && isWordChar(buf[i])) i++;
  return i;
};

/** Applies a pure editing key; returns `null` for keys the session handles (enter, tab, history, ctrl-c/d/l). */
export function editLine({ buf, cur }: Line, key: Key): Line | null {
  switch (key.kind) {
    case "text":
      return { buf: buf.slice(0, cur) + key.text + buf.slice(cur), cur: cur + key.text.length };
    case "backspace":
      return cur === 0 ? { buf, cur } : { buf: buf.slice(0, cur - 1) + buf.slice(cur), cur: cur - 1 };
    case "delete":
      return { buf: buf.slice(0, cur) + buf.slice(cur + 1), cur };
    case "left":
      return { buf, cur: Math.max(0, cur - 1) };
    case "right":
      return { buf, cur: Math.min(buf.length, cur + 1) };
    case "home":
      return { buf, cur: 0 };
    case "end":
      return { buf, cur: buf.length };
    case "wordLeft":
      return { buf, cur: wordStart(buf, cur) };
    case "wordRight":
      return { buf, cur: wordEnd(buf, cur) };
    case "deleteWordLeft": {
      const start = alnumStart(buf, cur);
      return { buf: buf.slice(0, start) + buf.slice(cur), cur: start };
    }
    case "deleteWordRight":
      return { buf: buf.slice(0, cur) + buf.slice(alnumEnd(buf, cur)), cur };
    case "ctrl":
      if (key.char === "u") return { buf: buf.slice(cur), cur: 0 };
      if (key.char === "k") return { buf: buf.slice(0, cur), cur };
      if (key.char === "w") {
        const start = wordStart(buf, cur);
        return { buf: buf.slice(0, start) + buf.slice(cur), cur: start };
      }
      return null;
    default:
      return null;
  }
}

/** The text a key cuts into the kill buffer (Ctrl+U, Ctrl+K, Ctrl+W, Alt+Backspace, Alt+D); null when it cuts nothing. */
export function killed({ buf, cur }: Line, key: Key): string | null {
  let text = "";
  if (key.kind === "ctrl" && key.char === "u") text = buf.slice(0, cur);
  else if (key.kind === "ctrl" && key.char === "k") text = buf.slice(cur);
  else if (key.kind === "ctrl" && key.char === "w") text = buf.slice(wordStart(buf, cur), cur);
  else if (key.kind === "deleteWordLeft") text = buf.slice(alnumStart(buf, cur), cur);
  else if (key.kind === "deleteWordRight") text = buf.slice(cur, alnumEnd(buf, cur));
  return text === "" ? null : text;
}

/** The last word of a history entry, for Alt+. */
export const lastWord = (entry: string): string => entry.trim().split(/\s+/).at(-1) ?? "";

export function commonPrefix(words: readonly string[]): string {
  if (words.length === 0) return "";
  let prefix = words[0]!;
  for (const w of words) {
    while (!w.startsWith(prefix)) prefix = prefix.slice(0, -1);
  }
  return prefix;
}

/** The word left of the cursor, which completion replaces. */
export function completionWord({ buf, cur }: Line): { start: number; word: string } {
  const left = buf.slice(0, cur);
  const start = left.lastIndexOf(" ") + 1;
  return { start, word: left.slice(start) };
}

/**
 * Bash-style completion: one candidate replaces the word (plus a space unless it is a directory or ends in `@`);
 * several extend the word to their common prefix, or are listed when that adds nothing.
 */
export function applyCompletion(line: Line, candidates: readonly string[]): { line: Line; list: string[] | null } {
  if (candidates.length === 0) return { line, list: null };
  const { start, word } = completionWord(line);
  const right = line.buf.slice(line.cur);
  const replace = (text: string): Line => ({ buf: line.buf.slice(0, start) + text + right, cur: start + text.length });
  if (candidates.length === 1) {
    const only = candidates[0]!;
    return { line: replace(/[/@]$/.test(only) || right.startsWith(" ") ? only : `${only} `), list: null };
  }
  const prefix = commonPrefix(candidates);
  if (prefix.length > word.length) return { line: replace(prefix), list: null };
  return { line, list: [...candidates] };
}

/** Candidates as bash lists them: the last path segment (directories keep their `/`), in columns. */
export function formatCandidates(candidates: readonly string[], cols: number): string {
  const names = candidates.map((c) => {
    const body = c.endsWith("/") ? c.slice(0, -1) : c;
    return c.slice(body.lastIndexOf("/") + 1);
  });
  const width = Math.max(...names.map((n) => n.length)) + 2;
  const perRow = Math.max(1, Math.floor(cols / width));
  const rows: string[] = [];
  for (let i = 0; i < names.length; i += perRow) {
    rows.push(
      names
        .slice(i, i + perRow)
        .map((n) => n.padEnd(width))
        .join("")
        .trimEnd(),
    );
  }
  return rows.join("\n");
}
