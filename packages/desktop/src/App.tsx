import { useEffect, useReducer, useState, type CSSProperties } from "react";
import { Editor } from "./apps/Editor.tsx";
import { Mail } from "./apps/Mail.tsx";
import { Saves } from "./apps/Saves.tsx";
import { Settings } from "./apps/Settings.tsx";
import { Terminal } from "./apps/Terminal.tsx";
import type { Client, Effect, View } from "./rpc.ts";
import { AUTOSAVE, loadSlot, saveSlot, type SaveStore } from "./save.ts";
import { DEFAULT_SETTINGS, normalizeSettings, settingsStyle, type Settings as S } from "./settings.ts";
import { MenuBar, type MenuItem } from "./wm/MenuBar.tsx";
import { initialWm, wmReducer, type Win, type WmAction, type WmState } from "./wm/state.ts";
import { Taskbar } from "./wm/Taskbar.tsx";
import { Window } from "./wm/Window.tsx";

/** Most days one Skip days ends; it stops earlier on new mail. */
export const SKIP_DAYS = 30;

/** Windows of a new game: the inbox with the welcome mail. */
export const NEW_GAME_LAYOUT: WmState = wmReducer(initialWm, { type: "open", app: "mail", title: "Mail", rect: { w: 620, h: 480 } });

export const randomSeed = (): number => Math.floor(Math.random() * 2 ** 31);

/** Shown instead of the desktop when the game cannot start (worker failed, saves unreadable). */
export function Fatal({ error, onReload = () => location.reload() }: { error: unknown; onReload?: () => void }) {
  return (
    <div className="desktop">
      <div className="fatal bevel" role="alert">
        <p>BGP Tycoon could not start.</p>
        <pre>{error instanceof Error ? error.message : String(error)}</pre>
        <button type="button" onClick={onReload}>
          Reload
        </button>
      </div>
    </div>
  );
}

export function App({
  client,
  store,
  initialLayout = initialWm,
  initialSettings = DEFAULT_SETTINGS,
  initialNotice = null,
  onSettingsChange,
  autosaveDelayMs = 1000,
  confirm = (message) => window.confirm(message),
  newSeed = randomSeed,
}: {
  client: Client;
  store: SaveStore;
  initialLayout?: WmState;
  initialSettings?: S;
  /** Shown in a banner until dismissed, e.g. that the autosave could not be restored. */
  initialNotice?: string | null;
  onSettingsChange?: (s: S) => void;
  /** Quiet time after a change before the autosave slot is written. */
  autosaveDelayMs?: number;
  confirm?: (message: string) => boolean;
  newSeed?: () => number;
}) {
  const [wm, dispatch] = useReducer(wmReducer, initialLayout);
  const [view, setView] = useState<View | null>(null);
  const [settings, setSettings] = useState(initialSettings);
  const [notice, setNotice] = useState(initialNotice);
  /** Bumped by every load: windows remount, so no editor keeps a buffer or terminal a session from the old game. */
  const [loads, setLoads] = useState(0);
  /** Replaces the windows after the worker switched games. */
  const switchTo = (layout: WmState) => {
    dispatch({ type: "replace", state: layout });
    setLoads((n) => n + 1);
  };
  const newGame = async () => {
    if (!confirm("Start a new game? The current game is lost unless it is in a save slot; save slots are kept.")) return;
    try {
      await store.delete(AUTOSAVE);
      await client.newGame(newSeed());
      switchTo(NEW_GAME_LAYOUT);
    } catch (e) {
      setNotice(`New game failed: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  useEffect(() => onSettingsChange?.(settings), [settings, onSettingsChange]);

  useEffect(() => {
    const off = client.onView(setView);
    void client.view().then(setView);
    return off;
  }, [client]);

  // Autosave shortly after the game, the layout or the settings change.
  useEffect(() => {
    if (!view) return;
    const t = setTimeout(() => void saveSlot(client, store, AUTOSAVE, wm, settings).catch((e: unknown) => console.error("autosave failed", e)), autosaveDelayMs);
    return () => clearTimeout(t);
  }, [view, wm, settings, client, store, autosaveDelayMs]);

  /** Focuses the first window matching `match`, or opens a new one. */
  const focusOrOpen = (match: (w: Win) => boolean, open: Extract<WmAction, { type: "open" }>) => {
    const existing = wm.windows.find(match);
    dispatch(existing ? { type: "focus", id: existing.id } : open);
  };
  const onEffect = (e: Effect) => {
    if (e.kind !== "openEditor") return;
    const host = view?.devices.find((d) => d.id === e.devId)?.hostname ?? e.devId;
    focusOrOpen((w) => w.app === "editor" && w.props.devId === e.devId && w.props.path === e.path, {
      type: "open",
      app: "editor",
      title: `${e.path} — ${host}`,
      props: { devId: e.devId, path: e.path, readOnly: e.readOnly ? "1" : "" },
      rect: { w: 640, h: 460 },
    });
  };
  const openSaves = () => focusOrOpen((w) => w.app === "saves", { type: "open", app: "saves", title: "Saves", rect: { w: 440, h: 280 } });
  const menu: MenuItem[] = [
    { label: "New game", onSelect: () => void newGame() },
    { label: "Save", onSelect: openSaves },
    { label: "Load", onSelect: openSaves },
    { label: "Terminal", onSelect: () => dispatch({ type: "open", app: "terminal", title: "Terminal", rect: { w: 680, h: 420 } }) },
    {
      label: "Mail",
      badge: view?.unreadMail ?? 0,
      onSelect: () => focusOrOpen((w) => w.app === "mail", { type: "open", app: "mail", title: "Mail", rect: { w: 620, h: 480 } }),
    },
    { label: "Settings", onSelect: () => dispatch({ type: "open", app: "settings", title: "Settings", rect: { w: 320, h: 200 } }) },
  ];

  const body = (w: Win) => {
    const close = () => dispatch({ type: "close", id: w.id });
    switch (w.app) {
      case "terminal":
        return <Terminal client={client} devices={view?.devices ?? []} fontSize={settings.fontSize} onEffect={onEffect} onClose={close} />;
      case "editor":
        return <Editor client={client} devId={w.props.devId ?? ""} path={w.props.path ?? ""} readOnly={w.props.readOnly === "1"} fontSize={settings.fontSize} onClose={close} />;
      case "mail":
        return <Mail mail={view?.mail ?? []} onRead={(id) => void client.readMail(id)} />;
      case "settings":
        return <Settings settings={settings} onChange={(s) => setSettings(normalizeSettings(s))} />;
      case "saves":
        return (
          <Saves
            store={store}
            onSave={(slot) => saveSlot(client, store, slot, wm, settings)}
            onLoad={async (slot) => {
              const { layout, settings: restored } = await loadSlot(client, store, slot);
              switchTo(layout);
              setSettings(restored);
            }}
          />
        );
      default:
        return <p>{w.app}: not available yet</p>;
    }
  };

  return (
    <div className="desktop" style={settingsStyle(settings) as CSSProperties}>
      <MenuBar view={view} menu={menu} onEndDay={() => void client.endDay()} onSkipDays={() => void client.skipDays(SKIP_DAYS)} />
      {notice && (
        <div className="notice" role="alert">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice(null)}>
            OK
          </button>
        </div>
      )}
      <main className="workspace">
        {wm.windows.map((w, i) => (
          <Window key={`${loads}:${w.id}`} win={w} z={i + 1} focused={w.id === wm.focused} dispatch={dispatch} scale={settings.scale}>
            {body(w)}
          </Window>
        ))}
      </main>
      <Taskbar windows={wm.windows} focused={wm.focused} onClick={(id) => dispatch({ type: "taskbar", id })} />
    </div>
  );
}
