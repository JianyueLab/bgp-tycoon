import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import { createClient, type Port } from "./rpc.ts";
import { IdbSaveStore } from "./save.ts";
import { loadSettings, storeSettings, type Settings } from "./settings.ts";
import "@xterm/xterm/css/xterm.css";
import "./theme.css";

const root = document.getElementById("root");
if (!root) throw new Error("missing #root");
const worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
const client = createClient(worker as unknown as Port);
const store = new IdbSaveStore();
const persistSettings = (s: Settings) => storeSettings(localStorage, s);
void client.newGame(1);
createRoot(root).render(
  <StrictMode>
    <App client={client} store={store} initialSettings={loadSettings(localStorage)} onSettingsChange={persistSettings} />
  </StrictMode>,
);
