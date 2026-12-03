import type { EditorFactory } from "../types.ts";
import { Nano } from "./editor.ts";

/** GNU nano 8.4 as on Debian 13, in the terminal grid. */
export const nano: EditorFactory = (file, host, cols, rows) => new Nano(file, host, cols, rows);
