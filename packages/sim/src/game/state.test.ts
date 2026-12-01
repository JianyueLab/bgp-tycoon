import { expect, test } from "bun:test";
import { START_CASH } from "../balance.ts";
import { stateHash } from "../canon.ts";
import { createGame } from "./state.ts";

test("createGame is deterministic per seed", () => {
  const a = createGame("s");
  const b = createGame("s");
  expect(a).toEqual(b);
  expect(stateHash(a)).toBe(stateHash(b));
  expect(stateHash(createGame("t"))).not.toBe(stateHash(a));
  expect(stateHash(structuredClone(a))).toBe(stateHash(a));
});

test("createGame initial values", () => {
  const s = createGame("s");
  expect(s.cash).toBe(START_CASH);
  expect(s.links.length).toBe(s.world.links.length);
  expect(s.links.every((l, i) => l.status === "up" && l.id === i && l.downUntil === -1)).toBe(true);
  expect(s.routingVersion).toBe(1);
  expect(s.log.length).toBe(1);
  expect(s.log[0]?.text).toContain("AS64512");
  s.world.ases.forEach((a, i) => {
    expect((s.contentSize[i] ?? 0) > 0).toBe(a.kind === "content" || a.kind === "tier2");
    expect((s.eyeballSize[i] ?? 0) > 0).toBe(a.kind === "eyeball" || a.kind === "tier2");
  });
});
