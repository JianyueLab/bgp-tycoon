import { indentLess, indentMore, indentWithTab } from "@codemirror/commands";
import { getIndentUnit, indentUnit } from "@codemirror/language";
import { unifiedMergeView } from "@codemirror/merge";
import { Compartment, countColumn, EditorSelection, EditorState, Prec, Text, type Extension } from "@codemirror/state";
import { type Command, keymap } from "@codemirror/view";
import { getCM, Vim, vim } from "@replit/codemirror-vim";
import { basicSetup, EditorView } from "codemirror";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { useT } from "../../i18n.tsx";
import type { Client } from "../../rpc.ts";
import { languageFor } from "./languages.ts";
import { viTheme } from "./theme.ts";
import { unsaved } from "./unsaved.ts";

interface Actions {
  /** Writes the buffer; false when it was not written (read-only, error). */
  save(): Promise<boolean>;
  /** Saves first when modified, then quits (`:x`, `ZZ`). */
  exit(): Promise<void>;
  quit(force: boolean): void;
  diff(): void;
}

/** Vim ex commands and actions find their editor here; registered once for every editor. */
const actions = new WeakMap<EditorView, Actions>();
const of = (cm: { cm6: EditorView }) => actions.get(cm.cm6);
Vim.defineEx("write", "w", (cm) => void of(cm)?.save());
Vim.defineEx("wq", "wq", (cm) => void of(cm)?.save().then((ok) => ok && of(cm)?.quit(true)));
Vim.defineEx("xit", "x", (cm) => void of(cm)?.exit());
Vim.defineEx("quit", "q", (cm, params) => of(cm)?.quit(params.argString?.trim() === "!"));
Vim.defineEx("diff", "diff", (cm) => of(cm)?.diff());
Vim.defineAction("viExit", (cm) => void of(cm)?.exit());
Vim.defineAction("viQuitForce", (cm) => of(cm)?.quit(true));
Vim.mapCommand("ZZ", "action", "viExit", {}, { context: "normal" });
Vim.mapCommand("ZQ", "action", "viQuitForce", {}, { context: "normal" });

/** Indent unit of every file: two spaces, as in the manual's BIRD, networkd and vendor-x examples. */
const INDENT = "  ";

/**
 * Tab with a bare cursor inserts spaces up to the next indent stop at the cursor; with a selection it indents every
 * selected line (`indentMore`). Shift-Tab dedents. Esc then Tab still moves focus (CodeMirror's tab focus mode).
 */
const insertIndent: Command = (view) => {
  const { state } = view;
  if (state.readOnly) return false;
  if (state.selection.ranges.some((r) => !r.empty)) return indentMore(view);
  const unit = getIndentUnit(state);
  const tr = state.changeByRange((range) => {
    const line = state.doc.lineAt(range.head);
    const col = countColumn(line.text.slice(0, range.head - line.from), state.tabSize);
    const insert = " ".repeat(unit - (col % unit));
    return { changes: { from: range.head, insert }, range: EditorSelection.cursor(range.head + insert.length) };
  });
  view.dispatch(state.update(tr, { scrollIntoView: true, userEvent: "input" }));
  return true;
};
const tabKey = keymap.of([{ ...indentWithTab, run: insertIndent, shift: indentLess }]);

interface Props {
  client: Pick<Client, "readFile" | "writeFile">;
  devId: string;
  path: string;
  readOnly: boolean;
  fontSize: number;
  /** Vim key bindings when the file opens; on by default, since the player typed `vi`. */
  vim?: boolean;
  /** The editor's terminal tab is the visible one: showing the tab again gives the editor the keyboard. */
  active?: boolean;
  /** The player quit: the terminal shows the shell again. */
  onClose: () => void;
}

type Message =
  | { kind: "loading" }
  | { kind: "info"; text: string }
  | { kind: "error"; text: string }
  /** Quit asked with unsaved changes: y saves and quits, n quits, Esc stays. */
  | { kind: "confirm" };

/** Vim's mode as its `vim-mode-change` event reports it, e.g. `visual line`. */
interface ModeChange {
  mode: string;
  subMode?: string;
}

/** The buffer vim shows for a file: its lines, without the empty one after the final newline. */
export const bufferOf = (content: string): Text => Text.of((content.endsWith("\n") ? content.slice(0, -1) : content).split("\n"));

/** vim's size message for file text: `6L, 120B` (bytes in UTF-8, a last line without a newline still counted). */
export function fileSize(text: string): string {
  const lines = text.split("\n").length - (text === "" || text.endsWith("\n") ? 1 : 0);
  return `${lines}L, ${new TextEncoder().encode(text).length}B`;
}

/**
 * Full-screen editor on one device file inside a terminal tab, saved back through `writeFile`: CodeMirror with the
 * file's highlighting, a status line (file, mode, modified flag, key hints, buttons) and a message line below it.
 */
export function Editor({ client, devId, path, readOnly, fontSize, vim: vimAtStart = true, active = true, onClose }: Props) {
  const t = useT();
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const saved = useRef(Text.empty);
  const [compartments] = useState(() => ({ keys: new Compartment(), diff: new Compartment() }));
  const [message, setMessage] = useState<Message>({ kind: "loading" });
  const [dirty, setDirty] = useState(false);
  const [vimOn, setVimOn] = useState(vimAtStart);
  const [mode, setMode] = useState("normal");
  const [diffOn, setDiffOn] = useState(false);
  const lang = languageFor(path);

  const modified = () => !!view.current && !view.current.state.doc.eq(saved.current);
  useEffect(() => {
    const key = {};
    if (dirty) unsaved.set(key, `${devId}:${path}`);
    return () => void unsaved.delete(key);
  }, [dirty, devId, path]);
  const diffExtension = () => unifiedMergeView({ original: saved.current, mergeControls: false, gutter: true });

  const save = async (): Promise<boolean> => {
    const v = view.current;
    if (!v) return false;
    if (readOnly) {
      setMessage({ kind: "error", text: `"${path}" is read-only` });
      return false;
    }
    const doc = v.state.doc;
    // Like vim's 'fixeol': every line, the last included, ends in a newline.
    const text = doc.length === 0 && doc.lines === 1 ? "" : `${doc.toString()}\n`;
    try {
      await client.writeFile(devId, path, text);
    } catch (e) {
      setMessage({ kind: "error", text: `"${path}" not written: ${e instanceof Error ? e.message : String(e)}` });
      return false;
    }
    saved.current = doc;
    setDirty(!v.state.doc.eq(doc));
    setMessage({ kind: "info", text: `"${path}" ${fileSize(text)} written` });
    if (diffOn) v.dispatch({ effects: compartments.diff.reconfigure(diffExtension()) });
    return true;
  };
  const quit = (force: boolean) => {
    if (!force && modified()) {
      setMessage({ kind: "error", text: "E37: No write since last change (add ! to override)" });
      return;
    }
    onClose();
  };
  const exit = async () => {
    if (!modified() || (await save())) onClose();
  };
  /** Ctrl-Q and the Quit button: quits, or asks first when there are unsaved changes. */
  const askQuit = () => (modified() ? setMessage({ kind: "confirm" }) : onClose());
  const toggleDiff = () => {
    const on = !diffOn;
    setDiffOn(on);
    view.current?.dispatch({ effects: compartments.diff.reconfigure(on ? diffExtension() : []) });
  };
  const latest = useRef({ save, exit, quit, askQuit, toggleDiff });
  latest.current = { save, exit, quit, askQuit, toggleDiff };

  /** Vim bindings, or the plain editor's Ctrl-Q. */
  const keysFor = (on: boolean): Extension =>
    on ? vim() : Prec.highest(keymap.of([{ key: "Ctrl-q", run: () => (latest.current.askQuit(), true), preventDefault: true }]));
  /** Follows vim's mode for the status line; a fresh vim state starts in normal mode. */
  const watchMode = (v: EditorView) => {
    setMode("normal");
    getCM(v)?.on("vim-mode-change", (e: ModeChange) => setMode(e.subMode ? `${e.mode} ${e.subMode === "linewise" ? "line" : "block"}` : e.mode));
  };

  useEffect(() => {
    let cancelled = false;
    void client.readFile(devId, path).then(
      (content) => {
        if (cancelled) return;
        saved.current = bufferOf(content ?? "");
        const v = new EditorView({
          parent: host.current!,
          state: EditorState.create({
            doc: saved.current,
            extensions: [
              compartments.keys.of(keysFor(vimAtStart)),
              Prec.highest(
                keymap.of([
                  { key: "Ctrl-s", run: () => (void latest.current.save(), true), preventDefault: true },
                  { key: "Meta-s", run: () => (void latest.current.save(), true), preventDefault: true },
                ]),
              ),
              basicSetup,
              viTheme,
              tabKey,
              indentUnit.of(INDENT),
              // No auto-closed brackets: after Enter between `{}` the `}` sits on the next line, so typing the
              // closing brace by hand (as every config is written) would leave an extra one.
              Prec.highest(EditorState.languageData.of(() => [{ closeBrackets: { brackets: [] } }])),
              lang ? lang.language : [],
              EditorState.readOnly.of(readOnly),
              EditorView.updateListener.of((u) => {
                if (u.docChanged) setDirty(!u.state.doc.eq(saved.current));
              }),
              compartments.diff.of([]),
            ],
          }),
        });
        actions.set(v, {
          save: () => latest.current.save(),
          exit: () => latest.current.exit(),
          quit: (f) => latest.current.quit(f),
          diff: () => latest.current.toggleDiff(),
        });
        view.current = v;
        if (vimAtStart) watchMode(v);
        const size = content === null ? "[New]" : `${content !== "" && !content.endsWith("\n") ? "[noeol] " : ""}${fileSize(content)}`;
        setMessage({ kind: "info", text: `"${path}"${readOnly ? " [readonly]" : ""} ${size}` });
        v.focus();
      },
      (e: unknown) => !cancelled && setMessage({ kind: "error", text: `cannot read ${path}: ${e instanceof Error ? e.message : String(e)}` }),
    );
    return () => {
      cancelled = true;
      view.current?.destroy();
      view.current = null;
    };
    // One editor per file; `vi` mounts a new one for another file.
  }, [client, devId, path, readOnly, compartments]);

  // On mount the file is still loading; the load focuses the editor itself.
  useEffect(() => {
    if (active) view.current?.focus();
  }, [active]);

  const toggleVim = () => {
    const on = !vimOn;
    setVimOn(on);
    const v = view.current;
    if (!v) return;
    v.dispatch({ effects: compartments.keys.reconfigure(keysFor(on)) });
    if (on) watchMode(v);
    v.focus();
  };

  /** While the quit question is up, y, n and Esc answer it and no other key reaches the editor. */
  const onConfirmKey = (e: KeyboardEvent) => {
    if (message.kind !== "confirm" || e.altKey || e.ctrlKey || e.metaKey) return;
    e.preventDefault();
    e.stopPropagation();
    const key = e.key.toLowerCase();
    if (key === "y") void exit();
    else if (key === "n") onClose();
    else if (key === "escape" || key === "c") setMessage({ kind: "info", text: "" });
  };
  /** Status line buttons leave the keyboard focus in the editor. */
  const keepFocus = (e: { preventDefault(): void }) => e.preventDefault();

  const flags = [lang?.name ?? t("editor.text"), readOnly ? t("editor.readOnly") : dirty ? t("editor.modified") : null].filter(Boolean).join(" · ");
  const loading = message.kind === "loading";
  return (
    <div className="vi" style={{ fontSize }} onKeyDownCapture={onConfirmKey}>
      <div className="vi-host" ref={host} />
      <div className="vi-status">
        <span className="vi-file">"{path}"</span>
        <span className="vi-flags">{flags}</span>
        {vimOn && <span className="vi-mode">{mode.toUpperCase()}</span>}
        <span className="vi-hints">{vimOn ? t("editor.hintsVim") : t("editor.hintsPlain")}</span>
        <button type="button" onMouseDown={keepFocus} onClick={() => void save()} disabled={readOnly || loading}>
          {t("editor.save")}
        </button>
        <button type="button" onMouseDown={keepFocus} onClick={askQuit}>
          {t("editor.quit")}
        </button>
        <button type="button" onMouseDown={keepFocus} aria-pressed={diffOn} onClick={toggleDiff} disabled={loading}>
          {t("editor.diff")}
        </button>
        <button type="button" onMouseDown={keepFocus} aria-pressed={vimOn} onClick={toggleVim} disabled={loading}>
          {t("editor.vim")}
        </button>
      </div>
      <div className={`vi-message${message.kind === "error" ? " error" : ""}`} role="status">
        {message.kind === "loading" && t("editor.opening", { path })}
        {(message.kind === "info" || message.kind === "error") && message.text}
        {message.kind === "confirm" && (
          <>
            {t("editor.confirmQuit", { path })}{" "}
            <button type="button" onMouseDown={keepFocus} onClick={() => void exit()}>
              {t("editor.confirmSave")}
            </button>
            <button type="button" onMouseDown={keepFocus} onClick={onClose}>
              {t("editor.confirmDiscard")}
            </button>
            <button type="button" onMouseDown={keepFocus} onClick={() => setMessage({ kind: "info", text: "" })}>
              {t("editor.confirmCancel")}
            </button>
          </>
        )}
      </div>
    </div>
  );
}

/** Test and integration helper: the CodeMirror view inside an editor element. */
export function editorView(root: Element): EditorView | null {
  const el = root.querySelector(".cm-editor");
  return el ? EditorView.findFromDOM(el as HTMLElement) : null;
}
