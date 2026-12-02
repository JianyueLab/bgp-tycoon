import { indentLess, indentMore, indentWithTab } from "@codemirror/commands";
import { getIndentUnit, indentUnit } from "@codemirror/language";
import { unifiedMergeView } from "@codemirror/merge";
import { Compartment, countColumn, EditorSelection, EditorState, Prec, Text } from "@codemirror/state";
import { type Command, keymap } from "@codemirror/view";
import { Vim, vim } from "@replit/codemirror-vim";
import { basicSetup, EditorView } from "codemirror";
import { useEffect, useRef, useState } from "react";
import { useT } from "../i18n.tsx";
import type { Client } from "../rpc.ts";
import { languageFor } from "./editor/languages.ts";

interface Actions {
  save(): Promise<void>;
  quit(force: boolean): void;
}

/** Vim ex commands find their editor here; registered once for every editor. */
const actions = new WeakMap<EditorView, Actions>();
const of = (cm: { cm6: EditorView }) => actions.get(cm.cm6);
Vim.defineEx("write", "w", (cm) => void of(cm)?.save());
Vim.defineEx("wq", "wq", (cm) => void of(cm)?.save().then(() => of(cm)?.quit(true)));
Vim.defineEx("xit", "x", (cm) => void of(cm)?.save().then(() => of(cm)?.quit(true)));
Vim.defineEx("quit", "q", (cm, params) => of(cm)?.quit(params.argString?.trim() === "!"));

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
  onClose: () => void;
}

type Status = { kind: "loading" } | { kind: "ready"; message: string } | { kind: "error"; message: string };

/** Editor app: CodeMirror on one device file, saved back through `writeFile`. */
export function Editor({ client, devId, path, readOnly, fontSize, onClose }: Props) {
  const t = useT();
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const saved = useRef(Text.empty);
  const [compartments] = useState(() => ({ vim: new Compartment(), diff: new Compartment() }));
  const [status, setStatus] = useState<Status>({ kind: "loading" });
  const [dirty, setDirty] = useState(false);
  const [vimOn, setVimOn] = useState(false);
  const [diffOn, setDiffOn] = useState(false);
  const lang = languageFor(path);

  const diffExtension = () => unifiedMergeView({ original: saved.current, mergeControls: false, gutter: true });

  const save = async () => {
    const v = view.current;
    if (!v) return;
    if (readOnly) {
      setStatus({ kind: "error", message: `"${path}" is read-only` });
      return;
    }
    const doc = v.state.doc;
    try {
      await client.writeFile(devId, path, doc.toString());
    } catch (e) {
      setStatus({ kind: "error", message: `"${path}" not written: ${e instanceof Error ? e.message : String(e)}` });
      return;
    }
    saved.current = doc;
    setDirty(!v.state.doc.eq(doc));
    setStatus({ kind: "ready", message: `"${path}" ${doc.lines}L, ${doc.length}B written` });
    if (diffOn) v.dispatch({ effects: compartments.diff.reconfigure(diffExtension()) });
  };
  const quit = (force: boolean) => {
    const v = view.current;
    if (!force && v && !v.state.doc.eq(saved.current)) {
      setStatus({ kind: "error", message: "E37: No write since last change (add ! to override)" });
      return;
    }
    onClose();
  };
  const latest = useRef<Actions>({ save, quit });
  latest.current = { save, quit };

  useEffect(() => {
    let cancelled = false;
    void client.readFile(devId, path).then(
      (content) => {
        if (cancelled) return;
        saved.current = Text.of((content ?? "").split("\n"));
        const v = new EditorView({
          parent: host.current!,
          state: EditorState.create({
            doc: saved.current,
            extensions: [
              compartments.vim.of([]),
              Prec.highest(
                keymap.of([
                  { key: "Ctrl-s", run: () => (void latest.current.save(), true), preventDefault: true },
                  { key: "Meta-s", run: () => (void latest.current.save(), true), preventDefault: true },
                ]),
              ),
              basicSetup,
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
        actions.set(v, { save: () => latest.current.save(), quit: (f) => latest.current.quit(f) });
        view.current = v;
        setStatus({ kind: "ready", message: content === null ? `"${path}" [New]` : `"${path}" ${saved.current.lines}L, ${saved.current.length}B` });
        v.focus();
      },
      (e: unknown) => !cancelled && setStatus({ kind: "error", message: `cannot read ${path}: ${e instanceof Error ? e.message : String(e)}` }),
    );
    return () => {
      cancelled = true;
      view.current?.destroy();
      view.current = null;
    };
    // One editor per file; the window is reopened for another file.
  }, [client, devId, path, readOnly, compartments]);

  const toggleVim = () => {
    const on = !vimOn;
    setVimOn(on);
    view.current?.dispatch({ effects: compartments.vim.reconfigure(on ? vim() : []) });
    view.current?.focus();
  };
  const toggleDiff = () => {
    const on = !diffOn;
    setDiffOn(on);
    view.current?.dispatch({ effects: compartments.diff.reconfigure(on ? diffExtension() : []) });
  };

  const flags = [lang?.name ?? t("editor.text"), readOnly ? t("editor.readOnly") : dirty ? t("editor.modified") : null, vimOn ? "VIM" : null].filter(Boolean).join(" · ");
  return (
    <div className="editor">
      <div className="editor-toolbar">
        <button type="button" onClick={() => void save()} disabled={readOnly || status.kind === "loading"}>
          {t("editor.save")}
        </button>
        <label>
          <input type="checkbox" checked={vimOn} onChange={toggleVim} /> {t("editor.vim")}
        </label>
        <label>
          <input type="checkbox" checked={diffOn} onChange={toggleDiff} /> {t("editor.diff")}
        </label>
        <span className="editor-flags">{flags}</span>
      </div>
      <div className="editor-host" ref={host} style={{ fontSize }} />
      <div className={`editor-status${status.kind === "error" ? " error" : ""}`} role="status">
        {status.kind === "loading" ? t("editor.opening", { path }) : status.message}
      </div>
    </div>
  );
}

/** Test and integration helper: the CodeMirror view inside an editor element. */
export function editorView(root: Element): EditorView | null {
  const el = root.querySelector(".cm-editor");
  return el ? EditorView.findFromDOM(el as HTMLElement) : null;
}
