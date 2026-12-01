import { expect, test } from "bun:test";
import { ApiError, fetchDaily, fetchLeaderboard, nicknameError, submitRun, type FetchLike } from "./api.ts";

function fake(status: number, body: unknown) {
  const calls: { input: string; init?: RequestInit | undefined }[] = [];
  const fn: FetchLike = async (input, init) => {
    calls.push({ input, init });
    return new Response(typeof body === "string" ? body : JSON.stringify(body), { status });
  };
  return { fn, calls };
}

test("fetchDaily GETs /daily", async () => {
  const f = fake(200, { date: "2026-12-01", seed: "s", simVersion: "3" });
  expect(await fetchDaily(f.fn)).toEqual({ date: "2026-12-01", seed: "s", simVersion: "3" });
  expect(f.calls[0]!.input).toBe("/daily");
});

test("fetchLeaderboard passes the date", async () => {
  const f = fake(200, { date: "2026-12-01", simVersion: "3", entries: [] });
  await fetchLeaderboard("2026-12-01", f.fn);
  expect(f.calls[0]!.input).toBe("/leaderboard?date=2026-12-01");
});

test("submitRun POSTs JSON and returns the server result", async () => {
  const result = { date: "2026-12-01", simVersion: "3", score: 5, hash: "h", endReason: "time", rank: null };
  const f = fake(200, result);
  const run = { nickname: "a", seed: "s", simVersion: "3", actions: [], claimedScore: 5 };
  expect(await submitRun(run, f.fn)).toEqual(result);
  expect(f.calls[0]!.input).toBe("/runs");
  expect(f.calls[0]!.init?.method).toBe("POST");
  expect(JSON.parse(f.calls[0]!.init?.body as string)).toEqual(run);
});

test("server errors become ApiError with the server code and message", async () => {
  const f = fake(429, { error: { code: "rate_limited", message: "Too many" } });
  const err = await fetchDaily(f.fn).catch((e) => e);
  expect(err).toBeInstanceOf(ApiError);
  expect(err.code).toBe("rate_limited");
  expect(err.message).toBe("Too many");
});

test("non-JSON and network failures", async () => {
  expect((await fetchDaily(fake(502, "<html>").fn).catch((e) => e)).code).toBe("bad_response");
  const down: FetchLike = () => Promise.reject(new TypeError("fail"));
  expect((await fetchDaily(down).catch((e) => e)).code).toBe("network");
});

test("nicknameError mirrors the server rule", () => {
  expect(nicknameError("  ")).not.toBeNull();
  expect(nicknameError("a".repeat(25))).not.toBeNull();
  expect(nicknameError("bad<name>")).not.toBeNull();
  expect(nicknameError(" Ok_name-1.0 ")).toBeNull();
  expect(nicknameError("路由器")).toBeNull();
});
