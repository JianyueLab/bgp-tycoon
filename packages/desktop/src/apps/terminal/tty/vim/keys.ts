/**
 * A key vim reads: a printable character (one code point), a named key in vim's notation (`<Esc>`, `<CR>`, `<C-r>`,
 * `<Up>`, ...), or text pasted with bracketed paste.
 */
export type Key = string | { paste: string };

const CSI_KEYS: Record<string, string> = {
  A: "<Up>",
  B: "<Down>",
  C: "<Right>",
  D: "<Left>",
  H: "<Home>",
  F: "<End>",
  "1~": "<Home>",
  "7~": "<Home>",
  "4~": "<End>",
  "8~": "<End>",
  "2~": "<Insert>",
  "3~": "<Del>",
  "5~": "<PageUp>",
  "6~": "<PageDown>",
};

const PASTE_START = "\x1b[200~";
const PASTE_END = "\x1b[201~";

/**
 * Splits xterm `onData` input into keys. A lone ESC, or one not starting a known sequence, is the Escape key.
 * With `literalEsc` (register text typed by the player) every ESC is the Escape key.
 */
export function parseKeys(data: string, literalEsc = false): Key[] {
  const keys: Key[] = [];
  let i = 0;
  while (i < data.length) {
    if (data.startsWith(PASTE_START, i)) {
      const end = data.indexOf(PASTE_END, i + PASTE_START.length);
      const stop = end < 0 ? data.length : end;
      keys.push({ paste: data.slice(i + PASTE_START.length, stop).replace(/\r\n?/g, "\n") });
      i = end < 0 ? data.length : end + PASTE_END.length;
      continue;
    }
    const c = data[i]!;
    if (c === "\x1b") {
      const next = data[i + 1];
      if (!literalEsc && (next === "[" || next === "O")) {
        let j = i + 2;
        while (j < data.length && !/[A-Za-z~]/.test(data[j]!)) j++;
        if (j < data.length) {
          const body = data.slice(i + 2, j + 1);
          // Modified keys (`1;5C`, Ctrl-Right) map to the plain key; unknown ones (F-keys) are dropped.
          const plain = body.replace(/^1;\d+(?=[A-Z])/, "").replace(/;\d+(?=~)/, "");
          const named = CSI_KEYS[plain];
          if (named) keys.push(named);
          i = j + 1;
          continue;
        }
      }
      keys.push("<Esc>");
      i++;
      continue;
    }
    if (c === "\r") keys.push("<CR>");
    else if (c === "\n") keys.push("<NL>");
    else if (c === "\t") keys.push("<Tab>");
    else if (c === "\x7f" || c === "\b") keys.push("<BS>");
    else if (c < " ") keys.push(`<C-${String.fromCharCode(c.charCodeAt(0) + 96)}>`);
    else {
      const ch = String.fromCodePoint(data.codePointAt(i)!);
      keys.push(ch);
      i += ch.length;
      continue;
    }
    i++;
  }
  return keys;
}

/** A printable key: one code point, not a `<...>` name or a paste. */
export const isChar = (k: Key): k is string => typeof k === "string" && (k.length === 1 ? true : k.length === 2 && !k.startsWith("<"));

const NAMED_BYTES: Record<string, string> = { "<Esc>": "\x1b", "<CR>": "\r", "<NL>": "\n", "<Tab>": "\t", "<BS>": "\x7f" };
const CSI_BYTES: Record<string, string> = Object.fromEntries(Object.entries(CSI_KEYS).map(([seq, name]) => [name, `\x1b[${seq}`]));

/** What xterm sends for a key: the inverse of `parseKeys`, for macros kept in registers as text. */
export function keyBytes(k: Key): string {
  if (typeof k !== "string") return `${PASTE_START}${k.paste}${PASTE_END}`;
  const named = NAMED_BYTES[k] ?? CSI_BYTES[k];
  if (named !== undefined) return named;
  const ctrl = /^<C-(.)>$/.exec(k);
  return ctrl ? String.fromCharCode(ctrl[1]!.charCodeAt(0) - 96) : k;
}
