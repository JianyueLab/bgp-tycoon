/** The text of nano 8.4's main help screen (help.c), wrapped to the screen width the way nano wraps it. */
import { Style, TABSIZE, charWidth } from "./screen.ts";

export const HELP_TITLE = "Main nano help text";

const INTRO =
  "Main nano help text\n\n " +
  "The nano editor is designed to emulate the functionality and ease-of-use of the UW Pico text editor.  " +
  "There are four main sections of the editor.  The top line shows the program version, the current filename " +
  "being edited, and whether or not the file has been modified.  Next is the main editor window showing the " +
  "file being edited.  The status line is the third line from the bottom and shows important messages.  " +
  "The bottom two lines show the most commonly used shortcuts in the editor.\n\n " +
  "Shortcuts are written as follows: Control-key sequences are notated with a '^' and can be entered either by " +
  "using the Ctrl key or pressing the Esc key twice.  Meta-key sequences are notated with 'M-' and can be " +
  "entered using either the Alt, Cmd, or Esc key, depending on your keyboard setup.  " +
  "Also, pressing Esc twice and then typing a three-digit decimal number from 000 to 255 will enter the " +
  "character with the corresponding value.  The following keystrokes are available in the main editor window.  " +
  "Alternative keys are shown in parentheses:\n\n";

/** [first key, second key, description, blank line after]; no key means the function is unbound. */
type Entry = readonly [string | null, string | null, string, boolean];

const T = false;
const B = true;
const ENTRIES: readonly Entry[] = [
  ["^G", "F1", "Display this help text", T],
  ["^X", "F2", "Close the current buffer / Exit from nano", T],
  ["^O", "F3", "Write the current buffer (or the marked region) to disk", T],
  ["^R", "Ins", "Insert another file into current buffer (or into new buffer)", B],
  ["^F", "F6", "Search forward for a string or a regular expression", T],
  ["^\\", "M-R", "Replace a string or a regular expression", T],
  ["^K", "F9", "Cut current line (or marked region) and store it in cutbuffer", T],
  ["^U", "F10", "Paste the contents of cutbuffer at current cursor position", B],
  ["^T", null, "Execute a function or an external command", T],
  ["^J", "F4", "Justify the current paragraph", B],
  ["^C", "F11", "Display the position of the cursor", T],
  ["^/", "M-G", "Go to line and column number", B],
  ["M-U", null, "Undo the last operation", T],
  ["M-E", null, "Redo the last undone operation", B],
  ["M-A", "^6", "Mark text starting from the cursor position", T],
  ["M-6", "M-^", "Copy current line (or marked region) and store it in cutbuffer", B],
  ["M-]", null, "Go to the matching bracket", B],
  ["^B", "^Q", "Search backward for a string or a regular expression", T],
  ["M-B", "M-Q", "Search next occurrence backward", T],
  ["M-F", "M-W", "Search next occurrence forward", B],
  ["◂", null, "Go back one character", T],
  ["▸", null, "Go forward one character", T],
  ["^◂", "M-Space", "Go back one word", T],
  ["^▸", "^Space", "Go forward one word", T],
  ["^A", "Home", "Go to beginning of current line", T],
  ["^E", "End", "Go to end of current line", B],
  ["^P", "▴", "Go to previous line", T],
  ["^N", "▾", "Go to next line", T],
  ["M-▴", "M--", "Scroll up one line without moving the cursor textually", T],
  ["M-▾", "M-+", "Scroll down one line without moving the cursor textually", B],
  ["^▴", "M-7", "Go to previous block of text", T],
  ["^▾", "M-8", "Go to next block of text", T],
  ["M-(", "M-9", "Go to beginning of paragraph; then of previous paragraph", T],
  ["M-)", "M-0", "Go just beyond end of paragraph; then of next paragraph", B],
  ["M-Home", null, "Go to first row in the viewport", T],
  ["M-End", null, "Go to last row in the viewport", B],
  ["^Y", "PgUp", "Go one screenful up", T],
  ["^V", "PgDn", "Go one screenful down", T],
  ["M-\\", "^Home", "Go to the first line of the file", T],
  ["M-/", "^End", "Go to the last line of the file", B],
  ["M-◂", "M-,", "Switch to the previous file buffer", T],
  ["M-▸", "M-.", "Switch to the next file buffer", B],
  ["^I", "Tab", "Insert a tab at the cursor position (or indent marked lines)", T],
  ["^M", "Enter", "Insert a newline at the cursor position", B],
  ["^H", "Bsp", "Delete the character to the left of the cursor", T],
  ["^D", "Del", "Delete the character under the cursor", B],
  ["M-Bsp", "Sh-^Del", "Delete backward from cursor to word start", T],
  ["^Del", null, "Delete forward from cursor to next word start", T],
  ["M-T", null, "Cut from the cursor position to the end of the file", B],
  ["M-J", null, "Justify the entire file", T],
  ["M-D", null, "Count the number of lines, words, and characters", T],
  ["M-V", null, "Insert the next keystroke verbatim", B],
  ["M-}", null, "Indent the current line (or marked lines)", T],
  ["M-{", "Sh-Tab", "Unindent the current line (or marked lines)", B],
  ["M-3", null, "Comment/uncomment the current line (or marked lines)", T],
  ["^]", null, "Try and complete the current word", B],
  ["M-:", null, "Start/stop recording a macro", T],
  ["M-;", null, "Run the last recorded macro", B],
  ["M-Del", null, "Throw away the current line (or marked region)", B],
  ["M-Ins", 'M-"', "Place or remove an anchor at the current line", T],
  ["M-PgUp", null, "Jump backward to the nearest anchor", T],
  ["M-PgDn", "M-'", "Jump forward to the nearest anchor", B],
  ["F12", null, "Invoke the spell checker, if available", T],
  [null, null, "Invoke the linter, if available", T],
  [null, null, "Invoke a program to format/arrange/manipulate the buffer", B],
  [null, null, "Suspend the editor (return to the shell)", T],
  ["^L", null, "Refresh (redraw) the current screen", B],
  [null, null, "Center the line where the cursor is", T],
  ["^L", null, "Push the cursor line to the center, then top, then bottom", B],
  ["^S", null, "Save file without prompting", B],
];

/** [key, toggle name, blank line after]. */
const TOGGLES: readonly (readonly [string, string, boolean])[] = [
  ["M-Z", "Hidden interface", T],
  ["M-X", "Help mode", T],
  ["M-C", "Constant cursor position display", T],
  ["M-S", "Soft wrapping of overlong lines", T],
  ["M-N", "Line numbering", T],
  ["M-P", "Whitespace display", T],
  ["M-Y", "Color syntax highlighting", B],
  ["M-H", "Smart home key", T],
  ["M-I", "Auto indent", T],
  ["M-K", "Cut to end", T],
  ["M-L", "Hard wrapping of overlong lines", T],
  ["M-O", "Conversion of typed tabs to spaces", T],
  ["M-M", "Mouse support", T],
];

/** The whole help text as `help_init` composes it, and where its introduction ends. */
function composeHelp(): { text: string; endOfIntro: number } {
  let text = INTRO;
  const endOfIntro = text.length;
  for (const [k1, k2, gist, blank] of ENTRIES) {
    if (k1 === null) text += "\t\t ";
    else text += k1.padEnd(7) + (k2 === null ? "          " : `(${k2})`.padEnd(10));
    text += `${gist}\n`;
    if (blank) text += "\n";
  }
  for (const [key, name, blank] of TOGGLES) {
    text += `${key}\t\t ${name} enable/disable\n`;
    if (blank) text += "\n";
  }
  return { text, endOfIntro };
}

const isBlank = (ch: string | undefined): boolean => ch === " " || ch === "\t";
const advance = (ch: string, col: number): number => (ch === "\t" ? col + TABSIZE - (col % TABSIZE) : col + charWidth(ch));

/** nano's `break_line` for help text: how much of `s` from `start` fits in `goal` columns. */
function breakLine(s: string, start: number, goal: number): number {
  let p = start;
  let col = 0;
  let lastblank = -1;
  while (p < s.length && isBlank(s[p])) col = advance(s[p++]!, col);
  while (p < s.length && col <= goal) {
    if (isBlank(s[p]) && (col > 17 || goal < 40)) lastblank = p;
    else if (s[p] === "\n") {
      lastblank = p;
      break;
    }
    col = advance(s[p++]!, col);
  }
  if (col <= goal) return p - start;
  if (lastblank < 0) return p - 1 - start;
  p = lastblank + 1;
  while (p < s.length && isBlank(s[p])) lastblank = p++;
  return lastblank - start;
}

/** The help text as lines of the help buffer (`wrap_help_text_into_buffer`) for a screen `cols` wide. */
export function helpLines(cols: number, rows: number): string[] {
  const { text: s, endOfIntro } = composeHelp();
  let p = s.indexOf("\n");
  while (s[p] === "\n") p++;
  const out = rows > 6 ? [" ", ""] : [""];
  let wrapping = Math.min(Math.max(cols, 40), 74);
  while (p < s.length) {
    if (p === endOfIntro) wrapping = Math.max(cols, 40);
    let line: string;
    let length: number;
    if (p < endOfIntro || s[p - 1] === "\n") {
      length = breakLine(s, p, wrapping);
      const shim = s[p + length - 1] === " " ? 0 : 1;
      line = s.slice(p, p + length - 1 + shim);
    } else {
      length = breakLine(s, p, cols < 40 ? 22 : cols - 18);
      line = `\t\t  ${s.slice(p, p + length)}`;
    }
    out[out.length - 1] = line;
    p += length;
    if (s[p] !== "\n") p--;
    do out.push("");
    while (s[++p] === "\n");
  }
  if (out.length > 1 && out[out.length - 1] === "") out.pop();
  return out;
}

const W = "[\\p{L}\\p{N}_]";
/** The nanohelp syntax that Debian's nanorc includes: [regex, style], later rules painting over earlier ones. */
const NANOHELP: readonly (readonly [RegExp, Style])[] = [
  [/\^[\]/4-8@A-Z^_`◂▸▴▾-]/gu, Style.Cyan],
  [/[◂▸▴▾]/gu, Style.Cyan],
  [new RegExp(`(?<!${W})(M|S[Hh]-[Mm])-[^")”»“」]`, "gu"), Style.Cyan],
  [new RegExp(`(?<!${W})F(1[0-9]|2[0-4]|[1-9])`, "gu"), Style.Cyan],
  [new RegExp(`(?<!${W})((Sh-)?Tab|Enter|Ins|(Sh-\\^?)?Del|Space|Bsp|Up|Down|Left|Right|Home|End|PgUp|PgDn)(?!${W})`, "gu"), Style.Cyan],
  [/\(M-(\)|")\)/gu, Style.Cyan],
  [/ \(|\) /gu, Style.Normal],
  [/^M-(\)|")/gu, Style.Cyan],
  [/'(\^|M-)'/gu, Style.BrightRed],
];

/** The style of each UTF-16 unit of a help line. */
export function helpStyles(line: string): Style[] {
  const styles = Array<Style>(line.length).fill(Style.Normal);
  for (const [re, style] of NANOHELP) {
    for (const m of line.matchAll(re)) styles.fill(style, m.index, m.index + m[0].length);
  }
  return styles;
}
