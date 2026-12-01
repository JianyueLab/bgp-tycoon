import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { createApp, MAX_BODY_BYTES } from "./app.ts";
import { openDb } from "./db.ts";

const secret = process.env.DAILY_SECRET;
if (!secret) {
  console.error("DAILY_SECRET is required");
  process.exit(1);
}
const port = Number(process.env.PORT ?? 8080);
const dataDir = resolve(process.env.DATA_DIR ?? "./data");
const staticDir = resolve(process.env.STATIC_DIR ?? join(import.meta.dir, "../../web/dist"));
const trustProxy = process.env.TRUST_PROXY === "1";

mkdirSync(dataDir, { recursive: true });
const db = openDb(join(dataDir, "bgp-tycoon.sqlite"));
const app = createApp({ db, secret, now: Date.now, staticDir, trustProxy });

const server = Bun.serve({
  port,
  // A little headroom so the app answers oversized bodies with its own 413.
  maxRequestBodySize: MAX_BODY_BYTES + 1024,
  fetch: (req, srv) => app.fetch(req, srv),
});
console.log(`bgp-tycoon server on :${server.port} (data ${dataDir}, static ${staticDir})`);
