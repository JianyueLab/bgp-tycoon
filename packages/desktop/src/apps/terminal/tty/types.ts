/** Highlighting a file gets in vim and nano. */
export type Syntax = "bird" | "networkd" | "vx" | "sh" | "text";

/** A device file an editor opens; `path` is the name the editor shows, as the player typed it (`""`: a new unnamed buffer). */
export interface EditorFile {
  path: string;
  text: string;
  /** The file does not exist yet (`text` is empty); saving creates it. */
  isNew: boolean;
  readOnly: boolean;
  syntax: Syntax;
  /** `+LINE[,COLUMN]`: where the cursor starts (1-based; a line past the end is the last one). */
  line?: number;
  col?: number;
  /** `nano -l`: start with line numbers. */
  lineNumbers?: boolean;
}

/** What a terminal editor asks of the Terminal tab it runs in. */
export interface EditorHost {
  /** Writes the file; resolves to null when written, else an OS-style error string such as `Permission denied`. */
  save(text: string): Promise<string | null>;
  /**
   * Writes `text` to `name` (as typed, relative to the shell's directory); with `adopt` the editor holds that file from
   * now on. Resolves as `save` does.
   */
  saveAs(name: string, text: string, adopt: boolean): Promise<string | null>;
  /** Reads `name` (as typed); null when there is no such file. */
  read(name: string): Promise<string | null>;
  /** The absolute path `name` (as typed) names. */
  resolve(name: string): string;
  /** The program ended; the host restores the shell screen. */
  exit(): void;
  bell(): void;
}

/** A full-screen editor drawn in the xterm character grid, as vim and nano draw on a real terminal. */
export interface TtyEditor {
  /** Raw xterm `onData` sequences (ESC sequences and control characters included). */
  key(data: string): void;
  resize(cols: number, rows: number): void;
  /** ANSI for a full frame; the host writes it to the alternate screen. */
  render(): string;
  /** The buffer differs from the file as last read or written. */
  dirty(): boolean;
  /** The buffer as a save would write it; the Terminal's "Exit editor" button saves this. */
  text(): string;
  /** Another editor wrote this editor's file: the next save asks first, as the real editors do. */
  changedOnDisk(): void;
  /** The host wrote `text` (from `text()`) to the editor's file outside the editor: it is the saved state now. */
  markSaved(text: string): void;
}

export type EditorFactory = (file: EditorFile, host: EditorHost, cols: number, rows: number) => TtyEditor;
