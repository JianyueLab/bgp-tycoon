import { render } from "preact";
import { App } from "./app.tsx";
import { PALETTE } from "./render/palette.ts";
import * as store from "./store.ts";
import "./styles.css";

// CSS reads colours from palette.ts through custom properties, so there is one source of colour.
for (const [name, value] of Object.entries(PALETTE)) document.documentElement.style.setProperty(`--c-${name}`, value);

store.connect(new Worker(new URL("./worker/sim.worker.ts", import.meta.url), { type: "module" }));

if (import.meta.env.DEV) {
  const fastForward = () => store.send({ type: "fastForward" });
  (window as unknown as { __bgp: typeof store & { fastForward: typeof fastForward } }).__bgp = { ...store, fastForward };
}

const root = document.getElementById("app");
if (root) render(<App />, root);
