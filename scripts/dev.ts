// `bun run dev`: the game server (DAILY_SECRET=dev-secret, data in .temp/dev-data) and Vite, which proxies the
// API to it. Output of both goes to this terminal; Ctrl-C, or either process exiting, stops both.
import { join } from "node:path";

const root = join(import.meta.dir, "..");
const port = process.env.PORT ?? "8080";

const procs = [
  Bun.spawn(["bun", "--watch", "src/main.ts"], {
    cwd: join(root, "packages/server"),
    env: { ...process.env, DAILY_SECRET: "dev-secret", PORT: port, DATA_DIR: join(root, ".temp/dev-data"), STATIC_DIR: join(root, ".temp/dev-no-static") },
    stdio: ["inherit", "inherit", "inherit"],
  }),
  Bun.spawn(["bun", "run", "dev"], {
    cwd: join(root, "packages/web"),
    env: { ...process.env, BGP_SERVER_URL: `http://localhost:${port}` },
    stdio: ["inherit", "inherit", "inherit"],
  }),
];

let stopping = false;
function stop(code: number): void {
  if (stopping) return;
  stopping = true;
  for (const p of procs) p.kill();
  void Promise.all(procs.map((p) => p.exited)).then(() => process.exit(code));
}

process.on("SIGINT", () => stop(0));
process.on("SIGTERM", () => stop(0));
for (const p of procs) void p.exited.then((code) => stop(code ?? 1));
