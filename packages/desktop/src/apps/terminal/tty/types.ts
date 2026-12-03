/** Highlighting a file gets in vim; nano (as shipped) highlights nothing. */
export type Syntax = "bird" | "networkd" | "vx" | "sh" | "text";

/** A device file an editor opens; `path` is the name the editor shows, as the player typed it. */
export interface EditorFile {
  path: string;
  text: string;
  /** The file does not exist yet (`text` is empty); saving creates it. */
  isNew: boolean;
  readOnly: boolean;
  syntax: Syntax;
}

/** What a terminal editor asks of the Terminal tab it runs in. */
export interface EditorHost {
  /** Writes the file; resolves to null when written, else an OS-style error string such as `Permission denied`. */
  save(text: string): Promise<string | null>;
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
}

export type EditorFactory = (file: EditorFile, host: EditorHost, cols: number, rows: number) => TtyEditor;
