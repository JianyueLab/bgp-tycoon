import { expect, test } from "bun:test";
import { renderToString } from "react-dom/server";
import { prerender } from "react-dom/static";
import { App } from "../App.tsx";
import { Settings } from "../apps/Settings.tsx";
import { createClient, type Port } from "../rpc.ts";
import type { View } from "../rpc.ts";
import { MemorySaveStore } from "../save.ts";
import { ICONS } from "./icons.tsx";
import { translator, windowTitle } from "../i18n.tsx";
import { initialWm, wmReducer } from "./state.ts";
import { Taskbar } from "./Taskbar.tsx";
import { isCloseShortcut } from "./Window.tsx";
import { iconLayout } from "./DesktopIcons.tsx";

const view: View = { company: "Acme Net", day: 7, cash: -1234, alert: true, unreadMail: 0, devices: [], mail: [], gameOver: false, guided: true, openTodos: 3, remindersDue: [], ending: null };

test("the tray shows date, cash, the alert light and the guided-mode bulb; the Start button carries the company in its menu", () => {
  const html = renderToString(<Taskbar windows={[]} focused={null} onWindow={() => {}} menu={[{ id: "console", label: "Console", onSelect: () => {} }]} view={view} />);
  expect(html).toContain("Day 7");
  expect(html).toContain("-$1,234");
  expect(html).toContain("tray-alert on");
  expect(html).toContain('aria-label="Guided mode is on"');
  expect(html).toMatch(/class="tray-todo"[^>]*aria-label="3 open todos"[^>]*>.*?<span>3<\/span>/);
  expect(html).toMatch(/class="start-btn"[^>]*aria-expanded="false"/);
  // Closed until pressed (or held open by the tour).
  expect(html).not.toContain("Console");
  const open = renderToString(<Taskbar windows={[]} focused={null} onWindow={() => {}} menu={[{ id: "console", label: "Console", onSelect: () => {} }]} view={{ ...view, guided: false, alert: false }} forceOpen={{ sub: null }} />);
  expect(open).toContain("Acme Net");
  expect(open).toContain("Console");
  expect(open).toContain("tray-alert off");
  expect(open).not.toContain("Guided mode is on");
});

test("every pixel icon is 16 by 16 and uses palette colours", () => {
  for (const [name, rows] of Object.entries(ICONS)) {
    expect([name, rows.length]).toEqual([name, 16]);
    for (const row of rows) expect([name, row.length, /^[.kwgdbBctyorGLn]+$/.test(row)]).toEqual([name, 16, true]);
  }
});

test("windows and the taskbar show launcher apps by name in the current locale, other windows by stored title", () => {
  const t = translator("en");
  expect(windowTitle(t, { app: "dcim", title: "anything" })).toBe("DCIM");
  expect(windowTitle(t, { app: "nope", title: "Nope" })).toBe("Nope");
});

test("taskbar lists windows in open order, marks focus and minimised", () => {
  let s = wmReducer(initialWm, { type: "open", app: "a", title: "Alpha" });
  s = wmReducer(s, { type: "open", app: "b", title: "Beta" });
  s = wmReducer(s, { type: "focus", id: 1 });
  s = wmReducer(s, { type: "minimize", id: 2 });
  const html = renderToString(<Taskbar windows={s.windows} focused={s.focused} onWindow={() => {}} menu={[]} view={null} />);
  expect(html.indexOf("Alpha")).toBeLessThan(html.indexOf("Beta"));
  expect(html).toMatch(/taskbar-btn active"[^>]*aria-pressed="true"[^>]*>.*?Alpha/);
  expect(html).toMatch(/taskbar-btn minimized"[^>]*aria-pressed="false"[^>]*>.*?Beta/);
});

test("settings shows current scale, font size and language", () => {
  const html = renderToString(<Settings settings={{ scale: 1.5, fontSize: 18, tourDone: true, confirmEndDay: true }} onChange={() => {}} locale="zh-TW" onLocale={() => {}} />);
  expect(html).toContain('value="zh-TW" lang="zh-TW" selected=""');
  expect(html).toContain('value="1.5" selected=""');
  expect(html).toContain('value="18"');
});

test("desktop applies settings as CSS variables and renders windows as labelled dialogs with all resize handles", async () => {
  const port: Port = { postMessage() {}, addEventListener() {} };
  let layout = wmReducer(initialWm, { type: "open", app: "settings", title: "Settings" });
  layout = wmReducer(layout, { type: "open", app: "saves", title: "Saves" });
  // `prerender` waits for the windows' apps, which load on demand.
  const { prelude } = await prerender(
    <App client={createClient(port)} store={new MemorySaveStore()} initialLayout={layout} initialSettings={{ scale: 2, fontSize: 16, tourDone: true, confirmEndDay: true }} />,
  );
  const html = await new Response(prelude).text();
  expect(html).toContain("--ui-scale:2");
  expect(html).toContain("--ui-font:16px");
  expect(html).toContain('role="dialog" aria-label="Settings"');
  expect(html).toContain('aria-label="slot name"');
  expect(html).toMatch(/class="titlebar" tabindex="0"/i);
  for (const edge of ["n", "e", "s", "w", "ne", "nw", "se", "sw"]) expect(html).toContain(`resize resize-${edge}"`);
  expect(html).toContain(">Save<");
});

test("Alt+W is the close shortcut", () => {
  const k = { altKey: true, ctrlKey: false, metaKey: false, code: "KeyW" };
  expect(isCloseShortcut(k)).toBe(true);
  expect(isCloseShortcut({ ...k, altKey: false })).toBe(false);
  expect(isCloseShortcut({ ...k, ctrlKey: true })).toBe(false);
});

test("desktop icons: columns fit the workspace above the taskbar; windows open right of them", () => {
  // An 800px-high window leaves 768px above the 32px taskbar.
  const l = iconLayout(11, 800 - 32, 14);
  expect(l.perColumn).toBe(9);
  expect(l.columns).toBe(2);
  // The last icon of a column ends above the taskbar (8px padding at the top).
  expect(8 + l.perColumn * l.row + (l.perColumn - 1) * 4).toBeLessThanOrEqual(768);
  expect(l.width).toBe(8 + 84 + 6 + 84 + 8);
  // A larger label size takes more height per icon, so fewer fit in a column.
  expect(iconLayout(11, 768, 20).perColumn).toBeLessThan(9);
  // Tall enough for every icon: one column, and windows open where they always did.
  expect(iconLayout(11, 1200, 14)).toMatchObject({ columns: 1, width: 100 });
  expect(wmReducer(initialWm, { type: "open", app: "mail", title: "Mail" }).windows[0]!.x).toBe(112);
  expect(wmReducer(initialWm, { type: "open", app: "mail", title: "Mail", left: l.width }).windows[0]!.x).toBeGreaterThan(l.width);
  expect(wmReducer(initialWm, { type: "open", app: "mail", title: "Mail", left: l.width, rect: { x: 40 } }).windows[0]!.x).toBe(40);
});
