import { FitAddon } from "@xterm/addon-fit";
import { Terminal as XTerm } from "@xterm/xterm";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { useT } from "../i18n.tsx";
import type { Client, DeviceView } from "../rpc.ts";
import { LOCAL_TITLE, TermSession, type EditRequest } from "./terminal/session.ts";

/** The editor, and CodeMirror with it, loads with the first `vi`. */
const Editor = lazy(() => import("./editor/Editor.tsx").then((m) => ({ default: m.Editor })));

/** Same stack as `--font-pixel` in theme.css; xterm needs it as a string. */
export const TERM_FONT = 'Monaco, Menlo, "DejaVu Sans Mono", "Liberation Mono", ui-monospace, monospace';
const THEME = { background: "#000000", foreground: "#33ff33", cursor: "#33ff33", selectionBackground: "#336633" };

let sessionPrefixes = 0;

interface Tab {
  id: number;
  title: string;
}

/** Shell RPCs, plus the file RPCs of the editor that `vi` opens in a tab. */
type TermClient = Pick<Client, "shell" | "complete" | "readFile" | "writeFile">;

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

/** Terminal app: tabs, each a workstation shell that can `ssh` into devices and edit their files with `vi`. */
export function Terminal({ client, devices, fontSize, onClose, ssh, onSshUsed }: Props) {
  const tr = useT();
  const [tabs, setTabs] = useState<Tab[]>([{ id: 1, title: LOCAL_TITLE }]);
  const [active, setActive] = useState(1);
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
    if (id === active) setActive(rest[Math.min(idx, rest.length - 1)]!.id);
  };
  const setTitle = (id: number, title: string) => setTabs((ts) => ts.map((t) => (t.id === id ? { ...t, title } : t)));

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
            ssh={t.id === 1 ? ssh : undefined}
            onSshUsed={onSshUsed}
          />
        ))}
      </div>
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
  ssh?: string | undefined;
  onSshUsed?: (() => void) | undefined;
}

/** A file open in the pane's editor; `done` lets the waiting shell show its prompt again. */
interface Editing {
  file: EditRequest;
  done: () => void;
}

function TermPane({ visible, client, devices, fontSize, onTitle, onExit, ssh, onSshUsed }: PaneProps) {
  const el = useRef<HTMLDivElement>(null);
  const term = useRef<{ xterm: XTerm; fit: () => void } | null>(null);
  const [prefix] = useState(() => `t${++sessionPrefixes}`);
  /** `vi` replaces the shell with the editor until the player quits it, as on a real terminal. */
  const [editing, setEditing] = useState<Editing | null>(null);
  // Latest callbacks for the long-lived session.
  const hooks = useRef({ onTitle, onExit, devices });
  hooks.current = { onTitle, onExit, devices };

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
    const session = new TermSession(
      client,
      () => hooks.current.devices(),
      prefix,
      { write: (d) => xterm.write(d), cols: () => xterm.cols, rows: () => xterm.rows },
      {
        onTitle: (t) => hooks.current.onTitle(t),
        onExit: () => hooks.current.onExit(),
        onEdit: (file) => {
          const { promise, resolve } = Promise.withResolvers<void>();
          setEditing({ file, done: resolve });
          return promise;
        },
      },
    );
    session.start();
    if (ssh) {
      void session.input(`ssh ${ssh}\r`);
      onSshUsed?.();
    }
    const data = xterm.onData((d) => void session.input(d));
    const observer = new ResizeObserver(fit);
    observer.observe(host);
    return () => {
      observer.disconnect();
      data.dispose();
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

  // The visible pane takes the keyboard: its editor while one is open (the editor takes it itself), else the shell,
  // refitted after a resize while it was hidden.
  useEffect(() => {
    if (!visible || !term.current || editing) return;
    term.current.fit();
    term.current.xterm.focus();
  }, [visible, editing]);

  const closeEditor = () => {
    editing?.done();
    setEditing(null);
  };
  return (
    <div className="term-pane" hidden={!visible}>
      <div className="term-screen" ref={el} hidden={editing !== null} />
      {editing && (
        <Suspense fallback={null}>
          <Editor
            client={client}
            devId={editing.file.devId}
            path={editing.file.path}
            readOnly={editing.file.readOnly}
            fontSize={fontSize}
            active={visible}
            onClose={closeEditor}
          />
        </Suspense>
      )}
    </div>
  );
}
