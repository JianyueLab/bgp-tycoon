import { expect, test } from "bun:test";
import type { FromWorker, ToWorker, View } from "./protocol.ts";
import { act, connect, pauseReason, request, send, speed, view, workerError, world, type WorkerLike } from "./store.ts";

function fakeWorker() {
  const sent: ToWorker[] = [];
  const w: WorkerLike & { sent: ToWorker[]; reply(m: FromWorker): void } = {
    sent,
    onmessage: null,
    postMessage(m: ToWorker) {
      sent.push(m);
    },
    reply(m: FromWorker) {
      this.onmessage?.({ data: m } as MessageEvent<FromWorker>);
    },
  };
  return w;
}

test("request resolves by reqId, out of order", async () => {
  const w = fakeWorker();
  connect(w);
  const a = request({ kind: "traceroute", fromAsn: 1, prefix: 2 });
  const b = request({ kind: "lookingGlass", asn: 1, prefix: 2 });
  const [qa, qb] = w.sent as Extract<ToWorker, { type: "query" }>[];
  expect(qa!.reqId).not.toBe(qb!.reqId);
  w.reply({ type: "queryResult", reqId: qb!.reqId, result: "B" });
  w.reply({ type: "queryResult", reqId: qa!.reqId, result: "A" });
  expect(await a).toBe("A");
  expect(await b).toBe("B");
});

test("act resolves on ok and rejects with the worker's error", async () => {
  const w = fakeWorker();
  connect(w);
  const ok = act({ type: "createRoa" });
  const bad = act({ type: "setPrice", pricePerMbps: 1 }).catch((e: Error) => e.message);
  const [m1, m2] = w.sent as Extract<ToWorker, { type: "action" }>[];
  w.reply({ type: "actionResult", reqId: m2!.reqId, ok: false, error: "too low" });
  w.reply({ type: "actionResult", reqId: m1!.reqId, ok: true });
  await expect(ok).resolves.toBeUndefined();
  expect(await bad).toBe("too low");
});

test("world, view and pause messages update signals", () => {
  const w = fakeWorker();
  connect(w);
  w.reply({ type: "world", world: { seed: "s" } as never });
  expect(world.value?.seed).toBe("s");
  w.reply({ type: "view", view: { tick: 7, speed: 2 } as View });
  expect(view.value?.tick).toBe(7);
  expect(speed.value).toBe(2);
  w.reply({ type: "pause", reason: { tick: 7, kind: "event", text: "x", explain: "y" } });
  expect(pauseReason.value?.explain).toBe("y");
  send({ type: "speed", speed: 1 });
  expect(w.sent.at(-1)).toEqual({ type: "speed", speed: 1 });
});

test("a worker error rejects every pending request, pauses and records the error", async () => {
  const w = fakeWorker();
  connect(w);
  w.reply({ type: "view", view: { tick: 1, speed: 3 } as View });
  const q = request({ kind: "traceroute", fromAsn: 1, prefix: 2 }).catch((e: Error) => e.message);
  const a = act({ type: "createRoa" }).catch((e: Error) => e.message);
  w.reply({ type: "error", message: "boom" });
  expect(await q).toBe("Simulation error: boom");
  expect(await a).toBe("Simulation error: boom");
  expect(speed.value).toBe(0);
  expect(workerError.value?.text).toBe("Simulation error: boom");
});

test("an error event from the worker fails pending requests and asks it to pause", async () => {
  const w = fakeWorker();
  connect(w);
  const before = workerError.value?.id ?? 0;
  const q = request({ kind: "lookingGlass", asn: 1, prefix: 2 }).catch((e: Error) => e.message);
  w.onerror?.({ message: "load failed" } as ErrorEvent);
  expect(await q).toBe("Simulation error: load failed");
  expect(w.sent.at(-1)).toEqual({ type: "speed", speed: 0 });
  expect(workerError.value!.id).toBe(before + 1);
});
