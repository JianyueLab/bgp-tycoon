import type { Database } from "bun:sqlite";
import { createHash } from "node:crypto";
import { resolve, sep } from "node:path";
import { SIM_VERSION } from "@bgp-tycoon/sim";
import { insertRun, leaderboard } from "./db.ts";
import { createLimiter } from "./limits.ts";
import { replayInWorker, type ReplayInput, type ReplayResult } from "./replay.ts";
import { dailySeed, utcDate } from "./seed.ts";

export const MAX_BODY_BYTES = 2 * 1024 * 1024;
export const REPLAY_TIMEOUT_MS = 10_000;
const RATE_MAX = 10;
const RATE_WINDOW_MS = 10 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const API_PATHS = new Set(["/daily", "/runs", "/leaderboard", "/healthz"]);
const NICKNAME_RE = /^[\p{L}\p{N} ._-]+$/u;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export interface AppOptions {
  db: Database;
  secret: string;
  now: () => number;
  /** Directory of the built web client; `null` disables static serving. */
  staticDir: string | null;
  /** Take the client IP from `CF-Connecting-IP`, else the last `X-Forwarded-For` entry. */
  trustProxy: boolean;
  replayTimeoutMs?: number;
  /** Concurrent replay workers; default `navigator.hardwareConcurrency`, at least 2. */
  maxReplays?: number;
  /** Replay implementation; tests inject a fake. */
  replay?: typeof replayInWorker;
}

/** Body of a successful `POST /runs`. */
export interface SubmitRunResponse {
  /** Daily date whose seed the run used: today or yesterday (UTC). */
  date: string;
  simVersion: string;
  /** Score computed by the server's replay; `claimedScore` is ignored. */
  score: number;
  hash: string;
  endReason: string;
  /**
   * The nickname's rank on that day's leaderboard (best score per nickname).
   * `null` when the nickname is outside the top 100, the leaderboard size.
   */
  rank: number | null;
}

/** The part of Bun's `Server` the app uses. */
export interface ServerLike {
  requestIP(req: Request): { address: string } | null;
}

export interface App {
  fetch(req: Request, server: ServerLike): Promise<Response>;
}

function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return Response.json(body, { status, headers });
}

function error(status: number, code: string, message: string, headers: Record<string, string> = {}): Response {
  return json({ error: { code, message } }, status, headers);
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function validDate(d: string): boolean {
  return DATE_RE.test(d) && !Number.isNaN(Date.parse(`${d}T00:00:00Z`)) && utcDate(Date.parse(`${d}T00:00:00Z`)) === d;
}

/** Trimmed nickname, or null if it is not 1–24 letters, digits, spaces or `-_.`. */
function cleanNickname(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const n = v.trim();
  const len = [...n].length;
  return len >= 1 && len <= 24 && NICKNAME_RE.test(n) ? n : null;
}

/** Read the body, giving up once it exceeds `limit` bytes. */
async function readCapped(req: Request, limit: number): Promise<Uint8Array | null> {
  const declared = Number(req.headers.get("content-length"));
  if (declared > limit) return null;
  if (!req.body) return new Uint8Array();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of req.body) {
    size += chunk.byteLength;
    if (size > limit) return null;
    chunks.push(chunk);
  }
  const out = new Uint8Array(size);
  let off = 0;
  for (const c of chunks) {
    out.set(c, off);
    off += c.byteLength;
  }
  return out;
}

export function createApp(opts: AppOptions): App {
  const { db, secret, now, staticDir, trustProxy } = opts;
  const replayTimeoutMs = opts.replayTimeoutMs ?? REPLAY_TIMEOUT_MS;
  const runReplay = opts.replay ?? replayInWorker;
  const maxReplays = opts.maxReplays ?? Math.max(2, navigator.hardwareConcurrency || 0);
  let activeReplays = 0;
  const limiter = createLimiter({ max: RATE_MAX, windowMs: RATE_WINDOW_MS, now });
  const staticRoot = staticDir === null ? null : resolve(staticDir);

  /**
   * Behind the Cloudflare tunnel, `CF-Connecting-IP` is set by Cloudflare and cannot be spoofed.
   * Otherwise the last `X-Forwarded-For` entry is the one our proxy appended; earlier entries are client-controlled.
   */
  function clientIp(req: Request, server: ServerLike): string {
    if (trustProxy) {
      const cf = req.headers.get("cf-connecting-ip")?.trim();
      if (cf) return cf;
      const last = req.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim();
      if (last) return last;
    }
    return server.requestIP(req)?.address ?? "unknown";
  }

  function ipHash(ip: string): string {
    return createHash("sha256").update(ip + secret).digest("hex").slice(0, 16);
  }

  function daily(): Response {
    const date = utcDate(now());
    return json({ date, seed: dailySeed(secret, date), simVersion: SIM_VERSION });
  }

  function board(url: URL): Response {
    const date = url.searchParams.get("date") ?? "";
    if (!validDate(date)) return error(400, "bad_date", "Query parameter date must be YYYY-MM-DD");
    const simVersion = url.searchParams.get("simVersion") || SIM_VERSION;
    return json({ date, simVersion, entries: leaderboard(db, date, simVersion) });
  }

  async function submit(req: Request, server: ServerLike): Promise<Response> {
    const ip = clientIp(req, server);
    const hit = limiter.hit(ip);
    if (!hit.ok) {
      const secs = Math.max(1, Math.ceil(hit.retryAfterMs / 1000));
      return error(429, "rate_limited", "Too many submissions; try again later", { "Retry-After": String(secs) });
    }

    const raw = await readCapped(req, MAX_BODY_BYTES);
    if (raw === null) return error(413, "body_too_large", `Body exceeds ${MAX_BODY_BYTES} bytes`);
    let body: unknown;
    try {
      body = JSON.parse(new TextDecoder().decode(raw));
    } catch {
      return error(400, "bad_request", "Body is not valid JSON");
    }
    if (!isRecord(body)) return error(400, "bad_request", "Body must be a JSON object");
    const nickname = cleanNickname(body.nickname);
    if (nickname === null) return error(400, "bad_nickname", "Nickname must be 1-24 letters, digits, spaces or -_.");
    const { seed, simVersion, actions, claimedScore } = body;
    if (typeof seed !== "string" || typeof simVersion !== "string" || !Array.isArray(actions) || !Number.isSafeInteger(claimedScore)) {
      return error(400, "bad_request", "Body must be { nickname, seed, simVersion, actions, claimedScore }");
    }
    if (simVersion !== SIM_VERSION) return error(409, "version_mismatch", `Sim version ${simVersion} does not match ${SIM_VERSION}`);

    // Today's or yesterday's seed: runs started before midnight stay submittable for a day.
    const t = now();
    const date = [utcDate(t), utcDate(t - DAY_MS)].find((d) => dailySeed(secret, d) === seed);
    if (date === undefined) return error(400, "unknown_seed", "Seed is not today's or yesterday's daily seed");

    if (activeReplays >= maxReplays) return error(503, "busy", "Server is busy; try again shortly", { "Retry-After": "5" });
    const input: ReplayInput = { seed, simVersion, actions };
    let r: ReplayResult;
    activeReplays++;
    try {
      r = await runReplay(input, replayTimeoutMs);
    } catch (err) {
      console.error("replay worker failed", err);
      return error(500, "internal", "Replay failed");
    } finally {
      activeReplays--;
    }
    if (!r.ok) {
      if (r.code === "timeout") return error(503, "replay_timeout", r.message);
      if (r.code === "version_mismatch") return error(409, r.code, r.message);
      return error(400, r.code, r.message);
    }
    if (!r.ended) return error(400, "run_not_finished", "Run has not ended");
    if (r.score !== claimedScore) {
      console.warn(`score mismatch: nickname=${JSON.stringify(nickname)} date=${date} claimed=${claimedScore} server=${r.score}`);
    }

    insertRun(db, {
      date,
      simVersion,
      nickname,
      score: r.score,
      claimedScore: claimedScore as number,
      hash: r.hash,
      endReason: r.endReason,
      actionsCount: actions.length,
      ipHash: ipHash(ip),
      createdAt: t,
    });
    const rank = leaderboard(db, date, simVersion).find((e) => e.nickname === nickname)?.rank ?? null;
    const res: SubmitRunResponse = { date, simVersion, score: r.score, hash: r.hash, endReason: r.endReason, rank };
    return json(res);
  }

  async function serveStatic(req: Request, path: string): Promise<Response> {
    if (staticRoot === null) return error(404, "not_found", "Not found");
    if (req.method !== "GET" && req.method !== "HEAD") return error(405, "method_not_allowed", "Method not allowed");
    let decoded: string;
    try {
      decoded = decodeURIComponent(path);
    } catch {
      decoded = "/";
    }
    const target = resolve(staticRoot, `.${decoded}`);
    if (target.startsWith(staticRoot + sep)) {
      const file = Bun.file(target);
      if (await file.exists()) return new Response(file);
    }
    const index = Bun.file(resolve(staticRoot, "index.html"));
    if (await index.exists()) return new Response(index, { headers: { "content-type": "text/html; charset=utf-8" } });
    return error(404, "not_found", "Not found");
  }

  return {
    async fetch(req, server) {
      const url = new URL(req.url);
      const route = `${req.method} ${url.pathname}`;
      try {
        switch (route) {
          case "GET /healthz":
            return new Response("ok");
          case "GET /daily":
            return daily();
          case "GET /leaderboard":
            return board(url);
          case "POST /runs":
            return await submit(req, server);
        }
        if (API_PATHS.has(url.pathname)) return error(405, "method_not_allowed", "Method not allowed");
        return await serveStatic(req, url.pathname);
      } catch (err) {
        console.error("request failed", err);
        return error(500, "internal", "Internal error");
      }
    },
  };
}
