/** nano 8.4's shortcut lists and how its two bottom rows lay them out (`bottombars` in winio.c). */
import { Grid, Style, widthOf } from "./screen.ts";

export type Menu = "main" | "help" | "whereis" | "replace" | "replacewith" | "gotoline" | "writefile" | "insertfile" | "execute";

type Item = readonly [key: string, tag: string];

/** Every function of a menu that has a key, in nano's order, with the first key bound to it. */
const MENUS: Record<Menu, readonly Item[]> = {
  main: [
    ["^G", "Help"],
    ["^X", "Exit"],
    ["^O", "Write Out"],
    ["^R", "Read File"],
    ["^F", "Where Is"],
    ["^\\", "Replace"],
    ["^K", "Cut"],
    ["^U", "Paste"],
    ["^T", "Execute"],
    ["^J", "Justify"],
    ["^C", "Location"],
    ["^/", "Go To Line"],
    ["M-U", "Undo"],
    ["M-E", "Redo"],
    ["M-A", "Set Mark"],
    ["M-6", "Copy"],
    ["M-]", "To Bracket"],
    ["^B", "Where Was"],
    ["M-B", "Previous"],
    ["M-F", "Next"],
    ["◂", "Back"],
    ["▸", "Forward"],
    ["^◂", "Prev Word"],
    ["^▸", "Next Word"],
    ["^A", "Home"],
    ["^E", "End"],
    ["^P", "Prev Line"],
    ["^N", "Next Line"],
    ["M-▴", "Scroll Up"],
    ["M-▾", "Scroll Down"],
    ["^▴", "Prev Block"],
    ["^▾", "Next Block"],
    ["M-(", "Begin of Paragr."],
    ["M-)", "End of Paragraph"],
    ["M-Home", "Top Row"],
    ["M-End", "Bottom Row"],
    ["^Y", "Prev Page"],
    ["^V", "Next Page"],
    ["M-\\", "First Line"],
    ["M-/", "Last Line"],
    ["M-◂", "Prev File"],
    ["M-▸", "Next File"],
    ["^I", "Tab"],
    ["^M", "Enter"],
    ["^H", "Backspace"],
    ["^D", "Delete"],
    ["M-Bsp", "Chop Left"],
    ["^Del", "Chop Right"],
    ["M-T", "Cut Till End"],
    ["M-J", "Full Justify"],
    ["M-D", "Word Count"],
    ["M-V", "Verbatim"],
    ["M-}", "Indent"],
    ["M-{", "Unindent"],
    ["M-3", "Comment Lines"],
    ["^]", "Complete"],
    ["M-:", "Record"],
    ["M-;", "Run Macro"],
    ["M-Del", "Zap"],
    ["M-Ins", "Anchor"],
    ["M-PgUp", "Up to anchor"],
    ["M-PgDn", "Down to anchor"],
    ["F12", "Spell Check"],
  ],
  help: [
    ["^L", "Refresh"],
    ["^X", "Close"],
    ["^F", "Where Is"],
    ["^B", "Where Was"],
    ["M-B", "Previous"],
    ["M-F", "Next"],
    ["^P", "Prev Line"],
    ["^N", "Next Line"],
    ["^Y", "Prev Page"],
    ["^V", "Next Page"],
    ["M-\\", "First Line"],
    ["M-/", "Last Line"],
  ],
  whereis: [
    ["^G", "Help"],
    ["^C", "Cancel"],
    ["M-C", "Case Sens"],
    ["M-R", "Reg.exp."],
    ["M-B", "Backwards"],
    ["^R", "Replace"],
    ["^P", "Older"],
    ["^N", "Newer"],
    ["^T", "Go To Line"],
  ],
  replace: [
    ["^G", "Help"],
    ["^C", "Cancel"],
    ["M-C", "Case Sens"],
    ["M-R", "Reg.exp."],
    ["M-B", "Backwards"],
    ["^R", "No Replace"],
    ["^P", "Older"],
    ["^N", "Newer"],
  ],
  replacewith: [
    ["^G", "Help"],
    ["^C", "Cancel"],
    ["^P", "Older"],
    ["^N", "Newer"],
  ],
  gotoline: [
    ["^G", "Help"],
    ["^C", "Cancel"],
    ["^W", "Begin of Paragr."],
    ["^O", "End of Paragraph"],
    ["^Y", "First Line"],
    ["^V", "Last Line"],
    ["^T", "Go To Text"],
  ],
  // Without --saveonexit nano leaves "Discard buffer" off this bar.
  writefile: [
    ["^G", "Help"],
    ["^C", "Cancel"],
    ["M-D", "DOS Format"],
    ["M-M", "Mac Format"],
    ["M-A", "Append"],
    ["M-P", "Prepend"],
    ["M-B", "Backup File"],
    ["^T", "Browse"],
  ],
  insertfile: [
    ["^G", "Help"],
    ["^C", "Cancel"],
    ["M-F", "New Buffer"],
    ["M-N", "No Conversion"],
    ["^X", "Execute Command"],
    ["^T", "Browse"],
  ],
  execute: [
    ["^G", "Help"],
    ["^C", "Cancel"],
    ["^P", "Older"],
    ["^N", "Newer"],
    ["M-F", "New Buffer"],
    ["M-\\", "Pipe Text"],
    ["^S", "Spell Check"],
    ["^Y", "Linter"],
    ["^J", "Full Justify"],
    ["^O", "Formatter"],
    ["^V", "Cut Till End"],
    ["^Z", "Suspend"],
  ],
};

/** The first `width` cells of `s`. */
function clip(s: string, width: number): string {
  let out = "";
  let w = 0;
  for (const ch of s) {
    w += widthOf(ch);
    if (w > width) break;
    out += ch;
  }
  return out;
}

/** A key in reverse video plus a space and its tag, in at most `width` cells (`post_one_key`). */
export function postOneKey(grid: Grid, row: number, col: number, key: string, tag: string, width: number): void {
  const k = clip(key, width);
  grid.put(row, col, k, Style.Reverse);
  const rest = width - widthOf(key);
  if (rest < 2) return;
  grid.put(row, col + widthOf(k) + 1, clip(tag, rest - 1), Style.Normal);
}

/** Draws a menu's shortcuts on the two given rows. */
export function bottomBars(grid: Grid, rows: readonly [number, number], menu: Menu): void {
  const cols = grid.cols;
  const items = MENUS[menu];
  const maximum = Math.floor((cols + 40) / 20) * 2;
  const number = Math.min(items.length, maximum);
  const itemwidth = Math.floor(cols / Math.floor((number + 1) / 2));
  grid.fill(rows[0], Style.Normal);
  grid.fill(rows[1], Style.Normal);
  if (itemwidth === 0) return;
  for (let index = 0; index < number; index++) {
    let width = itemwidth;
    if (number % 2 === 1 && index + 2 === number) width += itemwidth;
    if (index + 2 >= number) width += cols % itemwidth;
    const [key, tag] = items[index]!;
    postOneKey(grid, rows[index % 2]!, Math.floor(index / 2) * itemwidth, key, tag, width);
  }
}

/** The Yes / No / (All) / Cancel rows under a yes-no question (`ask_user`). */
export function yesNoBars(grid: Grid, rows: readonly [number, number], withAll: boolean): void {
  const width = grid.cols < 32 ? Math.floor(grid.cols / 2) : 16;
  grid.fill(rows[0], Style.Normal);
  grid.fill(rows[1], Style.Normal);
  postOneKey(grid, rows[0], 0, " Y", "Yes", width);
  postOneKey(grid, rows[1], 0, " N", "No", width);
  if (withAll) postOneKey(grid, rows[0], width, " A", "All", width);
  postOneKey(grid, rows[1], width, "^C", "Cancel", width);
}
