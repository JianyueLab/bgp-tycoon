import { render } from "preact";
import { PALETTE } from "./render/palette.ts";
import "./styles.css";

// CSS reads colours from palette.ts through custom properties, so there is one source of colour.
for (const [name, value] of Object.entries(PALETTE)) document.documentElement.style.setProperty(`--c-${name}`, value);

const root = document.getElementById("app");

// `/?v2` runs the v2 game while v1 is still the default. Imported dynamically so only the chosen game's modules
// load (v1's run side effects on import).
if (new URLSearchParams(location.search).has("v2")) {
  const { mountV2 } = await import("./v2/app.tsx");
  if (root) mountV2(root);
} else {
  const [{ App }, store] = await Promise.all([import("./app.tsx"), import("./store.ts")]);
  store.connect(new Worker(new URL("./worker/sim.worker.ts", import.meta.url), { type: "module" }));
  if (import.meta.env.DEV) {
    const fastForward = () => store.send({ type: "fastForward" });
    Object.assign(window, { __bgp: { ...store, fastForward } });
  }
  if (root) render(<App />, root);
}
