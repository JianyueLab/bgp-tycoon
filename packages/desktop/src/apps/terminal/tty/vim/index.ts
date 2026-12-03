import type { EditorFactory } from "../types.ts";
import { Vim } from "./vim.ts";

/** `vi`, `vim` and vendor-x `file edit`: vim 9.1 as Debian 13 ships it. */
export const vim: EditorFactory = (file, host, cols, rows) => new Vim(file, host, cols, rows);
