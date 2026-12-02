import { expect, test } from "bun:test";
import { PACKAGE } from "./index.ts";

test("package skeleton loads", () => {
  expect(PACKAGE).toBe("@bgp-tycoon/persona");
});
