import { FitAddon } from "@xterm/addon-fit";
import { Terminal as XTerm } from "@xterm/xterm";
import { useEffect, useRef, useState } from "react";
import { useT } from "../i18n.tsx";
import type { Client, DeviceView } from "../rpc.ts";
import { Confirm } from "../wm/Confirm.tsx";
import { LOCAL_TITLE, TermSession, type EditRequest } from "./terminal/session.ts";
import { nano } from "./terminal/tty/nano/index.ts";
import type { EditorFactory, TtyEditor } from "./terminal/tty/types.ts";
import { vim } from "./terminal/tty/vim/index.ts";
import { syntaxFor } from "./terminal/tty/vim/syntax.ts";
import { openEditors } from "./terminal/unsaved.ts";

/** Same stack as `--font-pixel` in theme.css; xterm needs it as a string. */
export const TERM_FONT = 'Monaco, Menlo, "DejaVu Sans Mono", "Liberation Mono", ui-monospace, monospace';
const THEME = { background: "#000000", foreground: "#33ff33", cursor: "#33ff33", selectionBackground: "#336633" };

const EDITORS: Record<EditRequest["editor"], EditorFactory> = { vim, nano };
/** The alternate screen with bracketed paste while an editor runs, as vim and nano switch to it; and back. */
const ENTER_EDITOR = "\x1b[?1049h\x1b[?2004h";
const LEAVE_EDITOR = "\x1b[?2004l\x1b[?1049l";

let sessionPrefixes = 0;

interface Tab {
  id: number;
  title: string;
}

/** Shell RPCs, plus the file RPCs of the editors `vi` and `nano` run in a tab. */
type TermClient = Pick<Client, "shell" | "shellContinue" | "complete" | "readFile" | "writeFile">;

/** The editor running in a pane, as the Exit editor button sees it. */
interface PaneEditor {
  /** The file as the player typed it. */
  name: string;
  /** Unsaved changes worth asking about; never for a read-only file. */
  dirty(): boolean;
  /** Ends the editor, saving first when `save`; resolves to the error when the save failed (the editor stays open). */
  exit(save: boolean): Promise<string | null>;
  focus(): void;
}

interface Props {
  client: TermClient;
  devices: readonly DeviceView[];
  fontSize: number;
  /** The last tab was closed. */
  onClose: () => void;
  /** Host to log in to in the first tab when the window opens (the Map's ssh action). */
  ssh?: string | undefined;
  /** The `ssh` login was started: the caller drops the request so a reloaded layout does not log in again. */
  onSshUsed?: (() => void) | undefined;
}

/**
 * Terminal app: tabs, each a workstation shell that can `ssh` into devices and edit their files with vim or nano,
 * drawn in the terminal itself. While an editor runs, one button outside the terminal grid ends it, for the keys a
 * browser keeps for itself (Ctrl+W, Ctrl+T, Ctrl+N).
 */
export function Terminal({ client, devices, fontSize, onClose, ssh, onSshUsed }: Props) {
  const tr = useT();
  const [tabs, setTabs] = useState<Tab[]>([{ id: 1, title: LOCAL_TITLE }]);
  const [active, setActive] = useState(1);
  const [editors, setEditors] = useState<Partial<Record<number, PaneEditor>>>({});
  const [asking, setAsking] = useState<{ editor: PaneEditor; error?: string } | null>(null);
  const nextId = useRef(2);
  const devicesRef = useRef(devices);
  devicesRef.current = devices;

  const addTab = () => {
    const id = nextId.current++;
    setTabs((ts) => [...ts, { id, title: LOCAL_TITLE }]);
    setActive(id);
  };
  const closeTab = (id: number) => {
    const idx = tabs.findIndex((t) => t.id === id);
    const rest = tabs.filter((t) => t.id !== id);
    if (rest.length === 0) return onClose();
    setTabs(rest);
    setEditors(({ [id]: _, ...others }) => others);
    if (id === active) setActive(rest[Math.min(idx, rest.length - 1)]!.id);
  };
  const setTitle = (id: number, title: string) => setTabs((ts) => ts.map((t) => (t.id === id ? { ...t, title } : t)));

  const editor = editors[active];
  const exitEditor = () => {
    if (!editor) return;
    if (editor.dirty()) setAsking({ editor });
    else void editor.exit(false);
  };
  const answer = async (save: boolean | null) => {
    const ask = asking!;
    if (save === null) {
      setAsking(null);
      ask.editor.focus();
      return;
    }
    const error = await ask.editor.exit(save);
    setAsking(error === null ? null : { editor: ask.editor, error });
  };

  return (
    <div className="term">
      <div className="term-tabs" role="tablist">
        {tabs.map((t) => (
          <div key={t.id} className={`term-tab${t.id === active ? " active" : ""}`}>
            <button type="button" role="tab" aria-selected={t.id === active} onClick={() => setActive(t.id)}>
              {t.title}
            </button>
            <button type="button" className="term-tab-close" aria-label={tr("terminal.closeTab", { title: t.title })} onClick={() => closeTab(t.id)}>
              ×
            </button>
          </div>
        ))}
        <button type="button" className="term-tab-new" aria-label={tr("terminal.newTab")} onClick={addTab}>
          +
        </button>
        {editor && (
          // Mouse down keeps the keyboard in the terminal.
          <button type="button" className="term-exit-editor" onMouseDown={(e) => e.preventDefault()} onClick={exitEditor}>
            {tr("editor.exit")}
          </button>
        )}
      </div>
      <div className="term-panes">
        {tabs.map((t) => (
          <TermPane
            key={t.id}
            visible={t.id === active}
            client={client}
            devices={() => devicesRef.current}
            fontSize={fontSize}
            onTitle={(title) => setTitle(t.id, title)}
            onExit={() => closeTab(t.id)}
            onEditor={(e) => setEditors((all) => ({ ...all, [t.id]: e ?? undefined }))}
            ssh={t.id === 1 ? ssh : undefined}
            onSshUsed={onSshUsed}
          />
        ))}
      </div>
      {asking && (
        <Confirm
          title={tr("editor.exit")}
          okLabel={tr("editor.saveAndExit")}
          other={{ label: tr("editor.discard"), onClick: () => void answer(false) }}
          onOk={() => void answer(true)}
          onCancel={() => void answer(null)}
        >
          <p>{tr("editor.exitQuestion", { file: asking.editor.name })}</p>
          {asking.error !== undefined && <p role="alert">{tr("editor.notSaved", { file: asking.editor.name, error: asking.error })}</p>}
        </Confirm>
      )}
    </div>
  );
}

interface PaneProps {
  visible: boolean;
  client: TermClient;
  devices: () => readonly DeviceView[];
  fontSize: number;
  onTitle: (title: string) => void;
  onExit: () => void;
  /** An editor started (or, with null, ended) in the pane. */
  onEditor: (editor: PaneEditor | null) => void;
  ssh?: string | undefined;
  onSshUsed?: (() => void) | undefined;
}

const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));

function TermPane({ visible, client, devices, fontSize, onTitle, onExit, onEditor, ssh, onSshUsed }: PaneProps) {
  const el = useRef<HTMLDivElement>(null);
  const term = useRef<{ xterm: XTerm; fit: () => void } | null>(null);
  const [prefix] = useState(() => `t${++sessionPrefixes}`);
  /** An editor runs in the pane; the shell waits for it as it waits for vi on a real terminal. */
  const [editing, setEditing] = useState(false);
  // Latest callbacks for the long-lived session.
  const hooks = useRef({ onTitle, onExit, onEditor, devices });
  hooks.current = { onTitle, onExit, onEditor, devices };

  useEffect(() => {
    const host = el.current!;
    const xterm = new XTerm({ fontSize, fontFamily: TERM_FONT, convertEol: true, cursorBlink: true, theme: THEME, scrollback: 2000 });
    const fitAddon = new FitAddon();
    xterm.loadAddon(fitAddon);
    xterm.open(host);
    const fit = () => {
      if (host.offsetParent !== null) fitAddon.fit();
    };
    fit();
    term.current = { xterm, fit };

    let running: { editor: TtyEditor; key: object; close: () => void } | null = null;
    const draw = () => {
      if (running) xterm.write(running.editor.render());
    };
    const runEditor = async (req: EditRequest): Promise<void> => {
      let content: string | null;
      try {
        content = await client.readFile(req.devId, req.path);
      } catch (e) {
        xterm.write(`${req.editor}: ${req.name}: ${message(e)}\n`);
        return;
      }
      const { promise, resolve } = Promise.withResolvers<void>();
      const save = async (text: string): Promise<string | null> => {
        if (req.readOnly) return "Permission denied";
        try {
          await client.writeFile(req.devId, req.path, text);
          return null;
        } catch (e) {
          return message(e);
        }
      };
      const key = {};
      const close = () => {
        if (running?.key !== key) return;
        running = null;
        openEditors.delete(key);
        xterm.write(LEAVE_EDITOR);
        hooks.current.onEditor(null);
        setEditing(false);
        resolve();
      };
      const editor = EDITORS[req.editor](
        { path: req.name, text: content ?? "", isNew: content === null, readOnly: req.readOnly, syntax: syntaxFor(req.path) },
        {
          save: (text) => {
            const written = save(text);
            // The editor reports the write in the promise's `then`: draw after it.
            void written.then(() => setTimeout(draw));
            return written;
          },
          exit: close,
          bell: () => {},
        },
        xterm.cols,
        xterm.rows,
      );
      running = { editor, key, close };
      openEditors.set(key, () => (!req.readOnly && editor.dirty() ? `${req.devId}:${req.path}` : null));
      xterm.write(ENTER_EDITOR);
      draw();
      setEditing(true);
      hooks.current.onEditor({
        name: req.name,
        dirty: () => !req.readOnly && editor.dirty(),
        exit: async (withSave) => {
          if (withSave) {
            const error = await save(editor.text());
            if (error !== null) return error;
          }
          close();
          return null;
        },
        focus: () => xterm.focus(),
      });
      return promise;
    };

    const session = new TermSession(
      client,
      () => hooks.current.devices(),
      prefix,
      { write: (d) => xterm.write(d), cols: () => xterm.cols, rows: () => xterm.rows },
      {
        onTitle: (t) => hooks.current.onTitle(t),
        onExit: () => hooks.current.onExit(),
        onEdit: runEditor,
      },
    );
    session.start();
    if (ssh) {
      void session.input(`ssh ${ssh}\r`);
      onSshUsed?.();
    }
    // A running editor takes the keyboard; the shell's input waits until it ends.
    const data = xterm.onData((d) => {
      if (!running) return void session.input(d);
      running.editor.key(d);
      draw();
    });
    const resized = xterm.onResize(({ cols, rows }) => {
      running?.editor.resize(cols, rows);
      draw();
    });
    const observer = new ResizeObserver(fit);
    observer.observe(host);
    return () => {
      observer.disconnect();
      data.dispose();
      resized.dispose();
      if (running) openEditors.delete(running.key);
      xterm.dispose();
      term.current = null;
    };
    // The terminal lives as long as the pane; font size and visibility are applied below.
  }, [client, prefix]);

  useEffect(() => {
    const t = term.current;
    if (!t) return;
    t.xterm.options.fontSize = fontSize;
    t.fit();
  }, [fontSize]);

  // The visible pane takes the keyboard, refitted after a resize while it was hidden.
  useEffect(() => {
    if (!visible || !term.current) return;
    term.current.fit();
    term.current.xterm.focus();
  }, [visible, editing]);

  return (
    <div className="term-pane" hidden={!visible}>
      <div className="term-screen" ref={el} />
    </div>
  );
}
