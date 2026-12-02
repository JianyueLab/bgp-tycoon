// styles.css first: the components' stylesheets (imported through app.tsx) build on it.
import "./styles.css";
import { mountApp } from "./app.tsx";
import { PALETTE } from "./render/palette.ts";

// CSS reads colours from palette.ts through custom properties, so there is one source of colour.
for (const [name, value] of Object.entries(PALETTE)) document.documentElement.style.setProperty(`--c-${name}`, value);

const root = document.getElementById("app");
if (root) mountApp(root);
