import { expect, test } from "bun:test";
import { renderToString } from "react-dom/server";
import { App } from "./App.tsx";

test("renders the placeholder", () => {
  expect(renderToString(<App />)).toContain("BGP Tycoon v3 — M1 in progress");
});
