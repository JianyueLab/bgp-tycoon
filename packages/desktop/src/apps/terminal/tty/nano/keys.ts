/**
 * Turns raw xterm `onData` input into nano keystrokes. A key is either typed text (`{ text }`) or a named
 * keystroke (`{ key }`) spelled the way nano spells it in its help text: `^X`, `M-U`, `F6`, `Up`, `^Left`,
 * `M-Home`, `Bsp`, `Del`, `Enter`, `Tab`.
 */
/** A mouse report (SGR 1006): button, 1-based column and row, press or release. */
export interface Mouse {
  button: number;
  col: number;
  row: number;
  press: boolean;
}

/** Typed text or a named key. */
export type Press = { text: string } | { key: string };
export type Key = Press | { mouse: Mouse };

const CSI_TILDE: Record<string, string> = {
  "1": "Home",
  "2": "Ins",
  "3": "Del",
  "4": "End",
  "5": "PgUp",
  "6": "PgDn",
  "7": "Home",
  "8": "End",
  "11": "F1",
  "12": "F2",
  "13": "F3",
  "14": "F4",
  "15": "F5",
  "17": "F6",
  "18": "F7",
  "19": "F8",
  "20": "F9",
  "21": "F10",
  "23": "F11",
  "24": "F12",
  "25": "F13",
  "26": "F14",
  "28": "F15",
  "29": "F16",
  "31": "F17",
  "32": "F18",
  "33": "F19",
  "34": "F20",
};
const LETTER: Record<string, string> = { A: "Up", B: "Down", C: "Right", D: "Left", H: "Home", F: "End", P: "F1", Q: "F2", R: "F3", S: "F4" };

/** xterm's modifier parameter: 2 Shift, 3 Alt, 5 Ctrl, 6 Shift-Ctrl, 7 Alt-Ctrl. */
function modified(name: string, mod: number): string {
  if (mod !== 1 && /^F\d+$/.test(name)) return "Unknown";
  if (mod === 3 || mod === 7) return `M-${name}`;
  if (mod === 5) return `^${name}`;
  if (mod === 6 && name === "Del") return "Sh-^Del";
  if (mod === 2 && name === "Del") return "Sh-Del";
  if (mod === 2 && name === "Tab") return "Sh-Tab";
  return name;
}

/** The nano name of a control character, or null for a plain character. */
function control(ch: string): string | null {
  const code = ch.charCodeAt(0);
  // Enter sends CR; LF is Ctrl+J, which nano binds to Justify.
  if (ch === "\r") return "Enter";
  if (ch === "\t") return "Tab";
  if (ch === "\x7f") return "Bsp";
  if (code === 0) return "^Space";
  if (code < 0x20) return `^${String.fromCharCode(code + 0x40)}`;
  return null;
}

export class KeyReader {
  /** An escape sequence cut off at the end of the last chunk. */
  private pending = "";
  /** Inside a bracketed paste, everything is text. */
  private pasting = false;

  read(data: string): Key[] {
    const s = this.pending + data;
    this.pending = "";
    const keys: Key[] = [];
    let i = 0;
    let text = "";
    const flush = () => {
      if (text) keys.push({ text });
      text = "";
    };
    const named = (key: string) => {
      flush();
      keys.push({ key });
    };
    while (i < s.length) {
      if (this.pasting) {
        const end = s.indexOf("\x1b[201~", i);
        const chunk = end < 0 ? s.slice(i) : s.slice(i, end);
        for (const ch of chunk.replace(/\r\n?/g, "\n")) {
          if (ch === "\n") named("Enter");
          else if (ch === "\t") named("Tab");
          else if (ch >= " ") text += ch;
        }
        if (end < 0) break;
        this.pasting = false;
        i = end + 6;
        continue;
      }
      const ch = s[i]!;
      if (ch !== "\x1b") {
        const name = control(ch);
        if (name) named(name);
        else {
          const cp = s.codePointAt(i)!;
          text += String.fromCodePoint(cp);
          i += cp > 0xffff ? 2 : 1;
          continue;
        }
        i++;
        continue;
      }
      // An escape: a CSI or SS3 sequence, a Meta key, or Esc Esc meaning Ctrl.
      if (i + 1 >= s.length) {
        this.pending = s.slice(i);
        break;
      }
      const next = s[i + 1]!;
      if (next === "[") {
        const mouse = /^\x1b\[<(\d+);(\d+);(\d+)([Mm])/.exec(s.slice(i));
        if (mouse) {
          flush();
          keys.push({ mouse: { button: Number(mouse[1]), col: Number(mouse[2]), row: Number(mouse[3]), press: mouse[4] === "M" } });
          i += mouse[0].length;
          continue;
        }
        if (/^\x1b\[<[\d;]*$/.test(s.slice(i))) {
          this.pending = s.slice(i);
          break;
        }
        const m = /^\x1b\[([0-9;]*)([~A-Za-z])/.exec(s.slice(i));
        if (!m) {
          if (/^\x1b\[[0-9;]*$/.test(s.slice(i))) {
            this.pending = s.slice(i);
            break;
          }
          named("Unknown");
          i += 2;
          continue;
        }
        i += m[0].length;
        const params = m[1]!.split(";");
        const mod = Number(params[1] ?? "1");
        if (m[2] === "~") {
          if (params[0] === "200") {
            flush();
            this.pasting = true;
            continue;
          }
          const name = CSI_TILDE[params[0]!];
          named(name ? modified(name, mod) : "Unknown");
        } else if (m[2] === "Z") named("Sh-Tab");
        else {
          const name = LETTER[m[2]!];
          named(name ? modified(name, mod) : "Unknown");
        }
        continue;
      }
      if (next === "O") {
        if (i + 2 >= s.length) {
          this.pending = s.slice(i);
          break;
        }
        const name = LETTER[s[i + 2]!];
        named(name ?? "Unknown");
        i += 3;
        continue;
      }
      if (next === "\x1b") {
        // Esc Esc and a key: the Control version of that key.
        if (i + 2 >= s.length) {
          this.pending = s.slice(i);
          break;
        }
        const k = s[i + 2]!;
        const c = control(k);
        if (c) named(c);
        else if (/[a-zA-Z@[\\\]^_]/.test(k)) named(`^${k.toUpperCase()}`);
        else if (k === " ") named("^Space");
        else named("Unknown");
        i += 3;
        continue;
      }
      // Meta: Esc plus a key.
      i += 2;
      if (next === "\x7f") named("M-Bsp");
      else if (next === " ") named("M-Space");
      else if (next < " ") named(`M-^${String.fromCharCode(next.charCodeAt(0) + 0x40)}`);
      else named(`M-${next.toUpperCase()}`);
    }
    flush();
    return keys;
  }
}
