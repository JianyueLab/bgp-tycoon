import { defineConfig } from "vite";

/** The game server `scripts/dev.ts` starts next to Vite; override with BGP_SERVER_URL. */
const server = process.env.BGP_SERVER_URL ?? "http://localhost:8080";

export default defineConfig({
  oxc: { jsx: { runtime: "automatic", importSource: "preact" } },
  worker: { format: "es" },
  server: { proxy: { "/daily": server, "/runs": server, "/leaderboard": server } },
});
