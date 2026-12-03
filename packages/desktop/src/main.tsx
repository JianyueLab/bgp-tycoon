import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App, Fatal, NEW_GAME_LAYOUT, randomSeed } from "./App.tsx";
import { createClient, type Port } from "./rpc.ts";
import { boot, openSaveStore } from "./save.ts";
import { loadLocale, loadSettings, storeLocale, storeSettings, type Settings } from "./settings.ts";
import { tx, type Locale } from "@bgp-tycoon/i18n";
import "@xterm/xterm/css/xterm.css";
import "./theme.css";

const rootEl = document.getElementById("root");
if (!rootEl) throw new Error("missing #root");
const root = createRoot(rootEl);
try {
  const worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
  const client = createClient(worker as unknown as Port);
  // `indexedDB` is missing in some private modes and embedded browsers.
  const { store, persistent } = openSaveStore(globalThis.indexedDB as IDBFactory | undefined);
  const persistSettings = (s: Settings) => storeSettings(localStorage, s);
  const { layout, notice } = await boot(client, store, randomSeed());
  const persistLocale = (l: Locale) => storeLocale(localStorage, l);
  const missing = tx("notice.noIndexedDb");
  const startNotice = persistent ? notice : notice ? tx("notice.joined", { a: notice, b: missing }) : missing;
  root.render(
    <StrictMode>
      <App
        client={client}
        store={store}
        initialLayout={layout ?? NEW_GAME_LAYOUT}
        initialSettings={loadSettings(localStorage)}
        initialNotice={startNotice}
        onSettingsChange={persistSettings}
        initialLocale={loadLocale(localStorage, navigator.languages.length > 0 ? navigator.languages : [navigator.language])}
        onLocaleChange={persistLocale}
        boot
      />
    </StrictMode>,
  );
} catch (e) {
  console.error("start failed", e);
  root.render(<Fatal error={e} />);
}
