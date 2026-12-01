import { describe, expect, test } from "bun:test";
import { replay, SIM_VERSION } from "@bgp-tycoon/sim";
import { replayInWorker } from "./replay.ts";

const LOG = [{ tick: 0, action: { type: "setPrice", pricePerMbps: 300 } }];

describe("replayInWorker", () => {
  test("matches an in-process replay", async () => {
    const r = await replayInWorker({ seed: "abc", actions: LOG, simVersion: SIM_VERSION }, 10_000);
    const expected = replay("abc", LOG as never, SIM_VERSION);
    expect(r).toEqual({ ok: true, score: expected.score, hash: expected.hash, endReason: expected.state.endReason as string, ended: true });
  }, 20_000);

  test("reports invalid actions", async () => {
    const r = await replayInWorker({ seed: "abc", actions: [{ tick: 0, action: { type: "buildPop", city: 99999 } }], simVersion: SIM_VERSION }, 10_000);
    expect(r).toMatchObject({ ok: false, code: "invalid_action" });
  }, 20_000);

  test("reports malformed logs as invalid actions", async () => {
    const r = await replayInWorker({ seed: "abc", actions: [null, 5], simVersion: SIM_VERSION }, 10_000);
    expect(r).toMatchObject({ ok: false, code: "invalid_action" });
  }, 20_000);

  test("reports a version mismatch", async () => {
    const r = await replayInWorker({ seed: "abc", actions: [], simVersion: `${SIM_VERSION}x` }, 10_000);
    expect(r).toMatchObject({ ok: false, code: "version_mismatch" });
  });

  test("times out", async () => {
    const r = await replayInWorker({ seed: "abc", actions: [], simVersion: SIM_VERSION }, 1);
    expect(r).toMatchObject({ ok: false, code: "timeout" });
  });
});
