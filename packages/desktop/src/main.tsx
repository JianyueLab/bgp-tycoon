import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import { createClient, type Port } from "./rpc.ts";
import "./theme.css";

const root = document.getElementById("root");
if (!root) throw new Error("missing #root");
const worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
const client = createClient(worker as unknown as Port);
void client.newGame(1);
createRoot(root).render(
  <StrictMode>
    <App client={client} />
  </StrictMode>,
);
