import { expect, test } from "bun:test";
import { renderToString } from "react-dom/server";
import { App } from "../App.tsx";
import { Settings } from "../apps/Settings.tsx";
import { createClient, type Port } from "../rpc.ts";
import type { View } from "../rpc.ts";
import { formatCash, MenuBar } from "./MenuBar.tsx";
import { initialWm, wmReducer } from "./state.ts";
import { Taskbar } from "./Taskbar.tsx";

const view: View = { company: "Acme Net", day: 7, cash: -1234, alert: true, unreadMail: 0, devices: [] };

test("menu bar shows company, date, cash and alert light", () => {
  const html = renderToString(<MenuBar view={view} menu={[{ label: "Console", onSelect: () => {} }]} onEndDay={() => {}} />);
  expect(html).toContain("Acme Net");
  expect(html).toContain("Day <!-- -->7");
  expect(html).toContain("-$1,234");
  expect(html).toContain("menubar-alert on");
  expect(html).toContain("Console");
  expect(formatCash(100000)).toBe("$100,000");
});

test("taskbar lists windows in open order, marks focus and minimised", () => {
  let s = wmReducer(initialWm, { type: "open", app: "a", title: "Alpha" });
  s = wmReducer(s, { type: "open", app: "b", title: "Beta" });
  s = wmReducer(s, { type: "focus", id: 1 });
  s = wmReducer(s, { type: "minimize", id: 2 });
  const html = renderToString(<Taskbar windows={s.windows} focused={s.focused} onClick={() => {}} />);
  expect(html.indexOf("Alpha")).toBeLessThan(html.indexOf("Beta"));
  expect(html).toMatch(/taskbar-btn active"[^>]*>Alpha/);
  expect(html).toMatch(/taskbar-btn minimized"[^>]*>Beta/);
});

test("settings shows current scale and font size", () => {
  const html = renderToString(<Settings settings={{ scale: 1.5, fontSize: 18 }} onChange={() => {}} />);
  expect(html).toContain('value="1.5" selected=""');
  expect(html).toContain('value="18"');
});

test("desktop applies settings as CSS variables and renders the layout", () => {
  const port: Port = { postMessage() {}, addEventListener() {} };
  const layout = wmReducer(initialWm, { type: "open", app: "settings", title: "Settings" });
  const html = renderToString(<App client={createClient(port)} initialLayout={layout} initialSettings={{ scale: 2, fontSize: 16 }} />);
  expect(html).toContain("--ui-scale:2");
  expect(html).toContain("--ui-font:16px");
  expect(html).toContain('aria-label="Settings"');
});
