import { expect, test } from "bun:test";
import { canonicalJson, stateHash } from "./canon.ts";
import { createGame } from "./game/state.ts";

test("canonicalJson sorts keys recursively and drops undefined", () => {
  expect(canonicalJson({ b: 1, a: { d: 2, c: [3, { f: 1, e: 2 }] } })).toBe('{"a":{"c":[3,{"e":2,"f":1}],"d":2},"b":1}');
  expect(canonicalJson({ a: undefined, b: 2 })).toBe('{"b":2}');
});

test("stateHash is 8 hex chars and sensitive to cash", () => {
  const s = createGame("h");
  const h = stateHash(s);
  expect(h).toMatch(/^[0-9a-f]{8}$/);
  expect(stateHash(createGame("h"))).toBe(h);
  s.cash += 1;
  expect(stateHash(s)).not.toBe(h);
});
