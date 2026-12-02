import { useEffect, useReducer, useState, type CSSProperties } from "react";
import { Console } from "./apps/Console.tsx";
import { Settings } from "./apps/Settings.tsx";
import type { Client, Effect, View } from "./rpc.ts";
import { DEFAULT_SETTINGS, normalizeSettings, settingsStyle, type Settings as S } from "./settings.ts";
import { MenuBar } from "./wm/MenuBar.tsx";
import { initialWm, wmReducer, type Win, type WmState } from "./wm/state.ts";
import { Taskbar } from "./wm/Taskbar.tsx";
import { Window } from "./wm/Window.tsx";

export function App({ client, initialLayout = initialWm, initialSettings = DEFAULT_SETTINGS }: { client: Client; initialLayout?: WmState; initialSettings?: S }) {
  const [wm, dispatch] = useReducer(wmReducer, initialLayout);
  const [view, setView] = useState<View | null>(null);
  const [settings, setSettings] = useState(initialSettings);

  useEffect(() => {
    const off = client.onView(setView);
    void client.view().then(setView);
    return off;
  }, [client]);

  const onEffect = (e: Effect) => {
    if (e.kind === "openEditor") dispatch({ type: "open", app: "editor", title: `${e.path} — ${e.devId}`, props: { devId: e.devId, path: e.path } });
  };
  const openConsole = () => {
    const dev = view?.devices[0];
    if (dev) dispatch({ type: "open", app: "console", title: `Console — ${dev.hostname}`, props: { devId: dev.id } });
  };
  const menu = [
    { label: "Console", onSelect: openConsole },
    { label: "Settings", onSelect: () => dispatch({ type: "open", app: "settings", title: "Settings", rect: { w: 320, h: 200 } }) },
  ];

  const body = (w: Win) => {
    switch (w.app) {
      case "console":
        return <Console client={client} devId={w.props.devId ?? ""} sessionId={`s${w.id}`} onEffect={onEffect} />;
      case "settings":
        return <Settings settings={settings} onChange={(s) => setSettings(normalizeSettings(s))} />;
      default:
        return <p>{w.app}: not available yet</p>;
    }
  };

  return (
    <div className="desktop" style={settingsStyle(settings) as CSSProperties}>
      <MenuBar view={view} menu={menu} onEndDay={() => void client.endDay()} />
      <main className="workspace">
        {wm.windows.map((w, i) => (
          <Window key={w.id} win={w} z={i + 1} focused={w.id === wm.focused} dispatch={dispatch} scale={settings.scale}>
            {body(w)}
          </Window>
        ))}
      </main>
      <Taskbar windows={wm.windows} focused={wm.focused} onClick={(id) => dispatch({ type: "taskbar", id })} />
    </div>
  );
}
