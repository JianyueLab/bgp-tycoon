import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { RUN_TICKS, replay, SIM_VERSION } from "@bgp-tycoon/sim";
import { createApp, type AppOptions } from "./app.ts";
import { openDb } from "./db.ts";
import { dailySeed } from "./seed.ts";
import type { ReplayResult } from "./replay.ts";

const SECRET = "test-secret";
const NOW = Date.parse("2026-12-01T12:00:00Z");
const TODAY = "2026-12-01";
const YESTERDAY = "2026-11-30";
const TODAY_SEED = dailySeed(SECRET, TODAY);
const LOG = [
  { tick: 0, action: { type: "setPrice", pricePerMbps: 300 } },
  { tick: 5, action: { type: "setPrice", pricePerMbps: 400 } },
];
const REPLAY_TIMEOUT = 20_000;

function makeApp(over: Partial<AppOptions> = {}) {
  const db = openDb(":memory:");
  const app = createApp({ db, secret: SECRET, now: () => NOW, staticDir: null, trustProxy: false, ...over });
  return { db, app };
}

function serverFor(ip: string) {
  return { requestIP: () => ({ address: ip }) };
}

function post(body: unknown, ip = "10.0.0.1", app = makeApp().app) {
  const req = new Request("http://x/runs", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
  return app.fetch(req, serverFor(ip));
}

function runBody(over: Record<string, unknown> = {}) {
  return { nickname: "alice", seed: TODAY_SEED, simVersion: SIM_VERSION, actions: LOG, claimedScore: 0, ...over };
}

async function errorCode(res: Response): Promise<string> {
  const j = (await res.json()) as { error: { code: string; message: string } };
  expect(typeof j.error.message).toBe("string");
  return j.error.code;
}

let expected: { score: number; hash: string; endReason: string };

beforeAll(() => {
  const r = replay(TODAY_SEED, LOG as never, SIM_VERSION);
  expected = { score: r.score, hash: r.hash, endReason: r.state.endReason as string };
});

describe("GET /daily", () => {
  test("returns today's seed and sim version", async () => {
    const res = await makeApp().app.fetch(new Request("http://x/daily"), serverFor("1.1.1.1"));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ date: TODAY, seed: TODAY_SEED, simVersion: SIM_VERSION });
  });
});

describe("GET /healthz", () => {
  test("ok", async () => {
    const res = await makeApp().app.fetch(new Request("http://x/healthz"), serverFor("1.1.1.1"));
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("ok");
  });
});

describe("POST /runs", () => {
  test(
    "valid finished run is stored with the server score; a forged claimedScore is ignored",
    async () => {
      const { db, app } = makeApp();
      const res = await post(runBody({ claimedScore: expected.score + 1 }), "10.0.0.1", app);
      expect(res.status).toBe(200);
      const j = (await res.json()) as Record<string, unknown>;
      expect(j).toEqual({ date: TODAY, simVersion: SIM_VERSION, score: expected.score, hash: expected.hash, endReason: expected.endReason, rank: 1 });
      const row = db.query("SELECT * FROM runs").get() as Record<string, unknown>;
      expect(row).toMatchObject({
        date: TODAY,
        sim_version: SIM_VERSION,
        nickname: "alice",
        score: expected.score,
        claimed_score: expected.score + 1,
        hash: expected.hash,
        end_reason: expected.endReason,
        actions_count: LOG.length,
        created_at: NOW,
      });
      expect(row.ip_hash).toMatch(/^[0-9a-f]{16}$/);
      expect(row.ip_hash).not.toContain("10.0.0.1");

      const lb = await app.fetch(new Request(`http://x/leaderboard?date=${TODAY}`), serverFor("1.1.1.1"));
      expect(lb.status).toBe(200);
      expect(await lb.json()).toEqual({
        date: TODAY,
        simVersion: SIM_VERSION,
        entries: [{ rank: 1, nickname: "alice", score: expected.score, endReason: expected.endReason, submittedAt: NOW }],
      });
    },
    REPLAY_TIMEOUT,
  );

  test(
    "yesterday's seed is accepted with yesterday's date",
    async () => {
      const { app } = makeApp();
      const res = await post(runBody({ seed: dailySeed(SECRET, YESTERDAY), actions: [], nickname: "  bob  " }), "10.0.0.1", app);
      expect(res.status).toBe(200);
      expect(((await res.json()) as { date: string }).date).toBe(YESTERDAY);
      const lb = (await (await app.fetch(new Request(`http://x/leaderboard?date=${YESTERDAY}`), serverFor("1.1.1.1"))).json()) as {
        entries: { nickname: string }[];
      };
      expect(lb.entries.map((e) => e.nickname)).toEqual(["bob"]);
    },
    REPLAY_TIMEOUT,
  );

  test(
    "invalid action log is rejected with 400",
    async () => {
      const res = await post(runBody({ actions: [{ tick: 0, action: { type: "buildPop", city: 99999 } }] }));
      expect(res.status).toBe(400);
      expect(await errorCode(res)).toBe("invalid_action");
    },
    REPLAY_TIMEOUT,
  );

  test("malformed log is rejected with 400", async () => {
    const res = await post(runBody({ actions: [null] }));
    expect(res.status).toBe(400);
    expect(await errorCode(res)).toBe("invalid_action");
  });

  test("a log past the end of the run is rejected with 400", async () => {
    const res = await post(runBody({ actions: [{ tick: RUN_TICKS, action: { type: "setPrice", pricePerMbps: 300 } }] }));
    expect(res.status).toBe(400);
    expect(await errorCode(res)).toBe("invalid_action");
  });

  test("wrong simVersion is rejected with 409", async () => {
    const res = await post(runBody({ simVersion: `${SIM_VERSION}-old` }));
    expect(res.status).toBe(409);
    expect(await errorCode(res)).toBe("version_mismatch");
  });

  test("unknown seed is rejected with 400", async () => {
    for (const seed of [dailySeed(SECRET, "2026-11-29"), dailySeed(SECRET, "2026-12-02"), "0123456789abcdef"]) {
      const res = await post(runBody({ seed }));
      expect(res.status).toBe(400);
      expect(await errorCode(res)).toBe("unknown_seed");
    }
  });

  test("bad nicknames are rejected with 400", async () => {
    for (const nickname of ["", "   ", "a".repeat(25), "bad\u0000name", "<script>", 42]) {
      const res = await post(runBody({ nickname }));
      expect(res.status).toBe(400);
      expect(await errorCode(res)).toBe("bad_nickname");
    }
  });

  test("malformed bodies are rejected with 400", async () => {
    for (const body of ["{", "[]", JSON.stringify(runBody({ actions: "x" })), JSON.stringify(runBody({ claimedScore: "1" })), JSON.stringify(runBody({ seed: 1 }))]) {
      const res = await post(body);
      expect(res.status).toBe(400);
      expect(await errorCode(res)).toBe("bad_request");
    }
  });

  test("11th post from one IP within 10 minutes gets 429", async () => {
    const { app } = makeApp();
    for (let i = 0; i < 10; i++) expect((await post(runBody({ nickname: "" }), "10.0.0.9", app)).status).toBe(400);
    const res = await post(runBody({ nickname: "" }), "10.0.0.9", app);
    expect(res.status).toBe(429);
    expect(Number(res.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(await errorCode(res)).toBe("rate_limited");
    expect((await post(runBody({ nickname: "" }), "10.0.0.10", app)).status).toBe(400);
  });

  describe("client IP with trustProxy", () => {
    function sender(trustProxy: boolean) {
      const { app } = makeApp({ trustProxy });
      return (headers: Record<string, string>) =>
        app.fetch(new Request("http://x/runs", { method: "POST", headers, body: JSON.stringify(runBody({ nickname: "" })) }), serverFor("127.0.0.1"));
    }

    test("CF-Connecting-IP wins over X-Forwarded-For", async () => {
      const send = sender(true);
      for (let i = 0; i < 10; i++) expect((await send({ "cf-connecting-ip": "203.0.113.1", "x-forwarded-for": `198.51.100.${i}` })).status).toBe(400);
      expect((await send({ "cf-connecting-ip": "203.0.113.1", "x-forwarded-for": "198.51.100.99" })).status).toBe(429);
      expect((await send({ "cf-connecting-ip": "203.0.113.2", "x-forwarded-for": "198.51.100.0" })).status).toBe(400);
    });

    test("falls back to the last X-Forwarded-For entry; a spoofed first entry is ignored", async () => {
      const send = sender(true);
      for (let i = 0; i < 10; i++) expect((await send({ "x-forwarded-for": `10.9.9.${i}, 203.0.113.1` })).status).toBe(400);
      expect((await send({ "x-forwarded-for": "203.0.113.1" })).status).toBe(429);
      expect((await send({ "x-forwarded-for": "203.0.113.1, 203.0.113.2" })).status).toBe(400);
    });

    test("falls back to the socket address without proxy headers", async () => {
      const send = sender(true);
      for (let i = 0; i < 10; i++) expect((await send({})).status).toBe(400);
      expect((await send({})).status).toBe(429);
    });

    test("headers are ignored without trustProxy", async () => {
      const send = sender(false);
      for (let i = 0; i < 10; i++) expect((await send({ "cf-connecting-ip": `203.0.113.${i}`, "x-forwarded-for": `198.51.100.${i}` })).status).toBe(400);
      expect((await send({ "cf-connecting-ip": "203.0.113.50" })).status).toBe(429);
    });
  });

  test("body over 2 MiB gets 413", async () => {
    const res = await post(JSON.stringify(runBody({ pad: "x".repeat(2 * 1024 * 1024) })));
    expect(res.status).toBe(413);
    expect(await errorCode(res)).toBe("body_too_large");
  });

  test("replay timeout gets 503", async () => {
    const { app } = makeApp({ replayTimeoutMs: 1 });
    const res = await post(runBody(), "10.0.0.1", app);
    expect(res.status).toBe(503);
    expect(await errorCode(res)).toBe("replay_timeout");
  });

  test("when every replay slot is taken, posts get 503 busy with Retry-After 5", async () => {
    const started = Promise.withResolvers<void>();
    const held = Promise.withResolvers<ReplayResult>();
    let calls = 0;
    const fakeReplay = (): Promise<ReplayResult> => {
      calls++;
      if (calls > 1) return Promise.resolve({ ok: false, code: "invalid_action", message: "later" });
      started.resolve();
      return held.promise;
    };
    const { app } = makeApp({ maxReplays: 1, replay: fakeReplay });
    const first = post(runBody(), "10.0.0.1", app);
    await started.promise; // the first request holds the only slot
    const busy = await post(runBody(), "10.0.0.2", app);
    expect(busy.status).toBe(503);
    expect(busy.headers.get("retry-after")).toBe("5");
    expect(await errorCode(busy)).toBe("busy");
    held.resolve({ ok: false, code: "invalid_action", message: "first" });
    expect((await first).status).toBe(400);
    // The slot is released after the replay.
    expect((await post(runBody(), "10.0.0.2", app)).status).toBe(400);
    expect(calls).toBe(2);
  });
});

describe("GET /leaderboard", () => {
  test("missing or invalid date gets 400", async () => {
    const { app } = makeApp();
    for (const q of ["", "?date=", "?date=2026-13-01", "?date=2026-02-30", "?date=yesterday"]) {
      const res = await app.fetch(new Request(`http://x/leaderboard${q}`), serverFor("1.1.1.1"));
      expect(res.status).toBe(400);
      expect(await errorCode(res)).toBe("bad_date");
    }
  });

  test("empty day", async () => {
    const res = await makeApp().app.fetch(new Request("http://x/leaderboard?date=2026-01-01"), serverFor("1.1.1.1"));
    expect(await res.json()).toEqual({ date: "2026-01-01", simVersion: SIM_VERSION, entries: [] });
  });
});

describe("static files", () => {
  const dir = resolve(import.meta.dir, "../../../.temp/server-static-test");

  beforeAll(() => {
    mkdirSync(join(dir, "assets"), { recursive: true });
    writeFileSync(join(dir, "index.html"), "<!doctype html><p>index</p>");
    writeFileSync(join(dir, "assets", "app.js"), "console.log(1)");
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  test("serves files and falls back to index.html", async () => {
    const { app } = makeApp({ staticDir: dir });
    const get = (p: string) => app.fetch(new Request(`http://x${p}`), serverFor("1.1.1.1"));
    const js = await get("/assets/app.js");
    expect(js.status).toBe(200);
    expect(await js.text()).toBe("console.log(1)");
    for (const p of ["/", "/some/route", "/assets/missing.js", "/%2e%2e/%2e%2e/package.json"]) {
      const res = await get(p);
      expect(res.status).toBe(200);
      expect(await res.text()).toBe("<!doctype html><p>index</p>");
    }
  });

  test("API paths never fall back to index.html", async () => {
    const { app } = makeApp({ staticDir: dir });
    const res = await app.fetch(new Request("http://x/runs"), serverFor("1.1.1.1"));
    expect(res.status).toBe(405);
  });
});
