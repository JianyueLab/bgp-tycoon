import "./test/dom.ts";
import { afterEach, expect, test } from "bun:test";
import { decodeState, encodeState } from "@bgp-tycoon/game";
import { domainOf } from "@bgp-tycoon/game/names";
import { act, cleanup, fireEvent, render, waitFor, within } from "@testing-library/react";
import type { ReactElement } from "react";
import { App, Fatal, NEW_GAME_LAYOUT, SKIP_DAYS } from "./App.tsx";
import { AUTOSAVE, MemorySaveStore, saveSlot } from "./save.ts";
import { DEFAULT_SETTINGS } from "./settings.ts";
import { BOOT_MS } from "./wm/Boot.tsx";
import { initialWm, wmReducer } from "./wm/state.ts";
import { directClient, host, R1, testGame, UP } from "./test/util.ts";

/** Settings of a player who has seen the desktop tour. */
const TOURED = { ...DEFAULT_SETTINGS, tourDone: true };

afterEach(cleanup);
const ui = () => within(document.body);
/** Waits until the Manual window shows page `title` (its code and pages load on first use). */
const manualPage = (title: string) => waitFor(() => expect(ui().getByRole("dialog", { name: "Manual" }).querySelector(".manual-page h1")?.textContent).toBe(title));
/**
 * Renders a desktop and waits for the apps of the windows it starts with. Apps load on demand, and one that suspends
 * in a plain `render` (a synchronous act) is not retried when its code arrives unless something else re-renders.
 */
const show = (desktop: ReactElement) => act(async () => void render(desktop));

const startButton = () => waitFor(() => ui().getByRole("button", { name: /^NetOS/ }));

/** The entry of `menu` (not of a submenu inside it) whose text starts with `label`. */
function entry(menu: HTMLElement, label: string): HTMLElement {
  const found = [...menu.querySelectorAll<HTMLElement>("[role^='menuitem']")].find((el) => el.closest("[role='menu']") === menu && el.textContent!.replace("✓", "").startsWith(label));
  if (!found) throw new Error(`no menu entry ${label}`);
  return found;
}

/** Opens the Start menu and picks `path`: a top entry, or a submenu and then its entry. */
async function pick(...path: string[]) {
  await act(async () => fireEvent.click(await startButton()));
  let menu = ui().getByRole("menu", { name: "Start menu" });
  for (const label of path) {
    const item = entry(menu, label);
    await act(async () => fireEvent.click(item));
    if (item.getAttribute("aria-haspopup") === "menu") menu = ui().getByRole("menu", { name: label });
  }
}

/** Opens launcher app `label` from Start → Apps. */
const launch = (label: string) => pick("Apps", label);

test("the Start button, the Apps submenu and the Mail icon show the unread count; reading mail lowers it", async () => {
  const game = testGame();
  const client = directClient(game);
  render(<App client={client} store={new MemorySaveStore()} initialSettings={TOURED} />);
  const badge = () => document.querySelector(".start-btn .count-badge")?.textContent ?? null;
  await waitFor(() => expect(badge()).toBe("2"));
  expect(ui().getByRole("option", { name: "Mail 2 unread" })).toBeTruthy();
  await act(async () => fireEvent.click(await startButton()));
  const start = ui().getByRole("menu", { name: "Start menu" });
  expect([...start.querySelectorAll("[role^='menuitem']")].map((m) => m.textContent)).toEqual(["Apps2", "New game", "Saves", "Settings", "Help", "End day", "Skip days"]);
  await act(async () => fireEvent.click(entry(start, "Apps")));
  const menu = ui().getByRole("menu", { name: "Apps" });
  expect(within(menu).getAllByRole("menuitem").map((m) => m.textContent)).toEqual(["Terminal", "Mail2", "Browser", "DCIM", "Monitor", "Map", "Finance", "OKR", "Board", "Tickets", "Todo", "IPAM", "Catalogue", "Notes", "Calendar", "Manual", "Settings"]);
  await act(async () => fireEvent.click(within(menu).getByRole("menuitem", { name: /^Mail/ })));
  expect(ui().queryByRole("menu")).toBeNull();
  const win = ui().getByRole("dialog", { name: "Mail" });
  const upstream = await waitFor(() => within(win).getByText(`Your transit port is ready (AS${UP.asn})`));
  await act(async () => fireEvent.click(upstream));
  await waitFor(() => expect(badge()).toBe("1"));
  expect(client.calls.filter((c) => c.method === "readMail").map((c) => c.args[0])).toEqual(["m2"]);
  await act(async () => fireEvent.click(within(win).getByText(/^Welcome to /)));
  await waitFor(() => expect(badge()).toBeNull());
  expect(ui().getByRole("option", { name: "Mail" })).toBeTruthy();
  // Mail focuses the open window instead of opening another.
  await launch("Mail");
  expect(ui().getAllByRole("dialog", { name: "Mail" }).length).toBe(1);
});

test("the Start menu closes on Escape (focus back on the button), on a second press and on a press outside it", async () => {
  render(<App client={directClient(testGame())} store={new MemorySaveStore()} initialSettings={TOURED} />);
  const start = await startButton();
  await act(async () => fireEvent.click(start));
  expect(start.getAttribute("aria-expanded")).toBe("true");
  expect(start.classList.contains("pressed")).toBe(true);
  await act(async () => fireEvent.keyDown(document.activeElement!, { key: "Escape" }));
  expect(ui().queryByRole("menu")).toBeNull();
  expect(document.activeElement).toBe(start);
  await act(async () => fireEvent.click(start));
  await act(async () => fireEvent.click(start));
  expect(ui().queryByRole("menu")).toBeNull();
  await act(async () => fireEvent.click(start));
  await act(async () => fireEvent.pointerDown(document.querySelector(".workspace")!));
  expect(ui().queryByRole("menu")).toBeNull();
});

test("the Start menu works from the keyboard: arrows walk it, Right opens a submenu, Left closes it, Enter picks", async () => {
  render(<App client={directClient(testGame())} store={new MemorySaveStore()} initialSettings={TOURED} />);
  await act(async () => fireEvent.click(await startButton()));
  const focused = () => document.activeElement!.textContent;
  expect(focused()).toBe("Apps2");
  await act(async () => fireEvent.keyDown(document.activeElement!, { key: "ArrowUp" }));
  expect(focused()).toBe("Skip days");
  await act(async () => fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" }));
  expect(focused()).toBe("Apps2");
  await act(async () => fireEvent.keyDown(document.activeElement!, { key: "ArrowRight" }));
  expect(ui().getByRole("menu", { name: "Apps" })).toBeTruthy();
  expect(focused()).toBe("Terminal");
  await act(async () => fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" }));
  expect(focused()).toBe("Mail2");
  await act(async () => fireEvent.keyDown(document.activeElement!, { key: "ArrowLeft" }));
  expect(ui().queryByRole("menu", { name: "Apps" })).toBeNull();
  expect(focused()).toBe("Apps2");
  for (let i = 0; i < 3; i++) await act(async () => fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" }));
  expect(focused()).toBe("Settings");
  await act(async () => fireEvent.click(document.activeElement!));
  expect(ui().queryByRole("menu")).toBeNull();
  expect(ui().getByRole("dialog", { name: "Settings" })).toBeTruthy();
});

test("Alt+W with the keyboard focus on the taskbar closes the focused window; inside a window, only that one", async () => {
  render(<App client={directClient(testGame())} store={new MemorySaveStore()} initialSettings={TOURED} />);
  await launch("Mail");
  await launch("DCIM");
  await launch("Monitor");
  const apps = await startButton();
  await act(async () => fireEvent.keyDown(apps, { altKey: true, code: "KeyW" }));
  expect(ui().queryByRole("dialog", { name: "Monitor" })).toBeNull();
  const dcim = ui().getByRole("dialog", { name: "DCIM" });
  await act(async () => fireEvent.keyDown(dcim.querySelector(".titlebar")!, { altKey: true, code: "KeyW" }));
  expect(ui().getAllByRole("dialog").map((d) => d.getAttribute("aria-label"))).toEqual(["Mail"]);
});

test("DCIM, Monitor and Catalogue open from the launcher; Help opens the Manual on the app's page", async () => {
  render(<App client={directClient(testGame())} store={new MemorySaveStore()} />);
  await launch("DCIM");
  const dcim = ui().getByRole("dialog", { name: "DCIM" });
  await waitFor(() => within(dcim).getByRole("group", { name: "Floor plan" }));
  await act(async () => fireEvent.click(within(dcim).getByRole("button", { name: "Help" })));
  await manualPage("DCIM");
  await launch("Monitor");
  const monitor = ui().getByRole("dialog", { name: "Monitor" });
  await waitFor(() => within(monitor).getByText("No alerts."));
  await act(async () => fireEvent.click(within(monitor).getByRole("button", { name: "Help" })));
  // The open Manual navigates instead of a second one opening.
  expect(ui().getAllByRole("dialog", { name: "Manual" }).length).toBe(1);
  await manualPage("Monitor");
  await launch("Catalogue");
  await waitFor(() => within(ui().getByRole("dialog", { name: "Catalogue" })).getByRole("table", { name: "Catalogue" }));
  // The alert light opens (or focuses) Monitor.
  await act(async () => fireEvent.click(ui().getByRole("button", { name: "ok" })));
  expect(document.querySelector(".window.focused")!.getAttribute("aria-label")).toBe("Monitor");
});

test("Notes opens from its desktop icon; a page typed in it is in the autosave and comes back after loading it", async () => {
  const store = new MemorySaveStore();
  const game = testGame();
  render(<App client={directClient(game)} store={store} initialSettings={TOURED} autosaveDelayMs={0} />);
  const icon = await waitFor(() => ui().getByRole("option", { name: "Notes" }));
  await act(async () => fireEvent.doubleClick(icon));
  const notes = ui().getByRole("dialog", { name: "Notes" });
  await act(async () => fireEvent.click(await waitFor(() => within(notes).getByRole("button", { name: "New page" }))));
  await waitFor(() => within(notes).getByRole("option", { name: "Untitled" }));
  await act(async () => fireEvent.change(within(notes).getByRole("textbox", { name: "Title" }), { target: { value: "Peering plan" } }));
  await act(async () => fireEvent.change(within(notes).getByRole("textbox", { name: "Text" }), { target: { value: "ask the IX for a 10G port" } }));
  // Leaving the text sends it to the game at once; the pushed view then triggers the autosave.
  await act(async () => fireEvent.blur(within(notes).getByRole("textbox", { name: "Text" })));
  await waitFor(async () => expect(decodeState((await store.get(AUTOSAVE))!.data).notes.pages).toEqual([{ id: "n1", title: "Peering plan", body: "ask the IX for a 10G port", day: 1 }]));
  // Help opens the app's manual page.
  await act(async () => fireEvent.click(within(notes).getByRole("button", { name: "Help" })));
  await manualPage("Notes");
  // Another game in the same worker, then the autosave back: the notebook follows the game.
  const saved = (await store.get(AUTOSAVE))!.data;
  game.newGame(2);
  expect(game.notesView()).toEqual([]);
  game.load(saved);
  expect(game.notesView().map((n) => n.title)).toEqual(["Peering plan"]);
});

test("Map opens from the launcher; its device menu opens DCIM on the router, ssh in a Terminal and Monitor for the router", async () => {
  const store = new MemorySaveStore();
  render(<App client={directClient(testGame())} store={store} autosaveDelayMs={0} />);
  await launch("Map");
  const map = ui().getByRole("dialog", { name: "Map" });
  const pick = async (item: string) => {
    const r1 = await waitFor(() => within(map).getByRole("button", { name: host(R1) }));
    await act(async () => fireEvent.click(r1));
    await act(async () => fireEvent.click(within(map).getByRole("menuitem", { name: item })));
  };
  await pick("DCIM");
  const dcim = ui().getByRole("dialog", { name: "DCIM" });
  await waitFor(() => within(dcim).getByRole("group", { name: `${R1} front panel` }));
  await pick("ssh");
  const term = ui().getByRole("dialog", { name: "Terminal" });
  await waitFor(() => expect(within(term).getByRole("tab").textContent).toBe(host(R1)));
  // The ssh request is consumed: a saved layout reopens the Terminal without logging in again.
  await waitFor(async () => {
    const layout = (await store.get(AUTOSAVE))!.layout;
    expect(layout).toContain('"app":"terminal"');
    expect(layout).not.toContain('"ssh"');
  });
  await pick("Monitor");
  const monitor = ui().getByRole("dialog", { name: "Monitor" });
  await waitFor(() => within(monitor).getByText(`Device: ${R1}`));
  expect(within(monitor).getByRole("tab", { name: "Traffic" }).getAttribute("aria-selected")).toBe("true");
  await act(async () => fireEvent.click(within(monitor).getByRole("button", { name: "All devices" })));
  expect(within(monitor).queryByText(`Device: ${R1}`)).toBeNull();
  await act(async () => fireEvent.click(within(map).getByRole("button", { name: "Help" })));
  await manualPage("Map");
});

test("Browser and Finance open from the launcher; their Help buttons open their manual pages", async () => {
  render(<App client={directClient(testGame())} store={new MemorySaveStore()} />);
  await launch("Browser");
  const browser = ui().getByRole("dialog", { name: "Browser" });
  await waitFor(() => within(browser).getByRole("button", { name: "portal.rir.example" }));
  await act(async () => fireEvent.click(within(browser).getByRole("button", { name: "Help" })));
  await manualPage("Browser");
  await launch("Finance");
  const finance = ui().getByRole("dialog", { name: "Finance" });
  await waitFor(() => within(finance).getByRole("table", { name: "Profit and loss" }));
  await act(async () => fireEvent.click(within(finance).getByRole("button", { name: "Help" })));
  await manualPage("Finance");
});

test("bankruptcy shows the game-over screen; Look around closes it and leaves a banner; Load opens Saves", async () => {
  const game = testGame();
  const s = decodeState(game.save());
  s.cash = -1_000_000;
  game.load(encodeState(s));
  for (let i = 0; i < 40 && !game.view().gameOver; i++) game.endDay();
  render(<App client={directClient(game)} store={new MemorySaveStore()} />);
  const dialog = await waitFor(() => ui().getByRole("alertdialog", { name: "Game over" }));
  await waitFor(() => expect(dialog.textContent).toContain("is bankrupt on day 31: cash below zero for 30 consecutive days."));
  await waitFor(() => expect(within(dialog).getByRole("table", { name: "Your record" }).textContent).toContain("Days played31"));
  await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: "Look around" })));
  expect(ui().queryByRole("alertdialog")).toBeNull();
  expect(ui().getByRole("alert").textContent).toContain("Game over: the company is bankrupt.");
  cleanup();
  render(<App client={directClient(game)} store={new MemorySaveStore()} />);
  const load = await waitFor(() => ui().getByRole("button", { name: "Load a save" }));
  await act(async () => fireEvent.click(load));
  expect(ui().queryByRole("alertdialog")).toBeNull();
  expect(ui().getByRole("dialog", { name: "Saves" })).toBeTruthy();
});

test("a board ending fills the screen with the player's record; Continue in free play closes it and the days go on", async () => {
  const game = testGame();
  const s = decodeState(game.save());
  s.board.ending = { kind: "acquired", day: 1, buyer: UP.name, stats: { day: 1, cash: 100_000, revenue: 0, marginPct: null, uptimePct: null, breaches: 0, securityMarks: 0, customers: 0, reputationPct: 50, grades: [], meetings: 1, mood: "concerned" } };
  game.load(encodeState(s));
  render(<App client={directClient(game)} store={new MemorySaveStore()} initialSettings={TOURED} />);
  const dialog = await waitFor(() => ui().getByRole("alertdialog", { name: "Acquired" }));
  expect(dialog.textContent).toContain(`On day 1 the board sold ${game.view().company} to ${UP.name}.`);
  expect(within(dialog).getByRole("table", { name: "Your record" }).textContent).toContain("Customer uptimen/a");
  expect(game.endDay().day).toBe(1);
  await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: "Continue in free play" })));
  await waitFor(() => expect(ui().queryByRole("alertdialog")).toBeNull());
  expect(game.endDay().day).toBe(2);
});

test("the Board app opens from the launcher with the next meeting and the record; Help opens its manual page", async () => {
  render(<App client={directClient(testGame())} store={new MemorySaveStore()} initialSettings={TOURED} />);
  await launch("Board");
  const board = ui().getByRole("dialog", { name: "Board" });
  await waitFor(() => expect(board.textContent).toContain("Next meeting on day 339; the board pack arrives a week before."));
  expect(within(board).getByRole("table", { name: "Your record" })).toBeTruthy();
  await act(async () => fireEvent.click(within(board).getByRole("button", { name: "Help" })));
  await manualPage("The board");
});

/** Runs `line` in the visible tab of the Terminal window `term` (once its code is in), typed the way the browser delivers it. */
function shell(term: HTMLElement) {
  return async (line: string) => {
    const ta = await waitFor(() => {
      const el = term.querySelector<HTMLTextAreaElement>(".term-pane:not([hidden]) textarea");
      if (!el) throw new Error("no terminal yet");
      return el;
    });
    await act(async () => {
      ta.dispatchEvent(new InputEvent("input", { data: line, inputType: "insertText", bubbles: true }));
      fireEvent.keyDown(ta, { key: "Enter", keyCode: 13 });
    });
  };
}

/** Raw terminal input (Escape and control keys included) to the visible tab of the Terminal window `term`. */
async function keys(term: HTMLElement, data: string) {
  const ta = term.querySelector<HTMLTextAreaElement>(".term-pane:not([hidden]) textarea")!;
  await act(async () => void ta.dispatchEvent(new InputEvent("input", { data, inputType: "insertText", bubbles: true })));
}

/** Rendered rows of the visible tab of the Terminal window `term`. */
const termRows = (term: HTMLElement): string[] =>
  [...term.querySelectorAll(".term-pane:not([hidden]) .xterm-rows > div")].map((r) => (r.textContent ?? "").replace(/\u00a0/g, " ").trimEnd());

/** Whether vim or nano runs in the Terminal window `term` (its Exit editor button shows). */
const editing = (term: HTMLElement) => within(term).queryByRole("button", { name: "Exit editor" }) !== null;

test("vi in a terminal runs vim inside that terminal's tab, not in a window of its own", async () => {
  const game = testGame();
  render(<App client={directClient(game)} store={new MemorySaveStore()} initialSettings={TOURED} />);
  await launch("Terminal");
  const term = ui().getByRole("dialog", { name: "Terminal" });
  const run = shell(term);
  await run(`ssh ${host(R1)}`);
  await run("vi /etc/bird/bird.conf");
  const first = game.readFile(R1, "/etc/bird/bird.conf")!.split("\n")[0]!;
  await waitFor(() => expect(termRows(term)[0]).toBe(first));
  expect(ui().getAllByRole("dialog").map((d) => d.getAttribute("aria-label"))).toEqual(["Terminal"]);
});

test("focusing, minimising and restoring windows never moves or remounts them; the Manual keeps its page and scroll", async () => {
  let layout = initialWm;
  for (const [app, title] of [
    ["manual", "Manual"],
    ["terminal", "Terminal"],
    ["dcim", "DCIM"],
    ["browser", "Browser"],
    ["tickets", "Tickets"],
  ] as const)
    layout = wmReducer(layout, { type: "open", app, title });
  await show(<App client={directClient(testGame())} store={new MemorySaveStore()} initialLayout={layout} initialSettings={TOURED} />);
  const win = (name: string) => ui().getByRole("dialog", { name });
  const manual = win("Manual");
  fireEvent.click(await waitFor(() => within(manual).getByRole("button", { name: "DCIM" })));
  const article = manual.querySelector<HTMLElement>(".manual-page")!;
  article.scrollTop = 300;
  const run = shell(win("Terminal"));
  await run(`ssh ${host(R1)}`);
  await run("vi /etc/bird/bird.conf");
  await waitFor(() => expect(editing(win("Terminal"))).toBe(true));
  await keys(win("Terminal"), "O# mine\x1b");
  await waitFor(() => within(win("DCIM")).getByRole("group", { name: "Floor plan" }));
  const dialogs = ui().getAllByRole("dialog");
  const label = (n: Node) => (n as Element).getAttribute("aria-label");
  const bodies = dialogs.map((d) => d.querySelector(".window-body")!.firstElementChild);
  // Browsers reset the scroll offsets of a node moved in the DOM (happy-dom keeps them), so no window may move.
  const moved: (string | null)[] = [];
  const observer = new MutationObserver((records) => records.forEach((r) => moved.push(...[...r.removedNodes].map(label))));
  observer.observe(document.querySelector(".workspace")!, { childList: true });

  for (const d of dialogs) await act(async () => fireEvent.pointerDown(d));
  // Each taskbar button raises its window, minimises it, then restores it.
  for (const button of document.querySelectorAll(".taskbar-btn")) for (let i = 0; i < 3; i++) await act(async () => fireEvent.click(button));
  await act(async () => fireEvent.click(within(manual).getByRole("button", { name: "Minimise" })));
  await act(async () => fireEvent.click([...document.querySelectorAll(".taskbar-btn")].find((b) => b.textContent === "Manual")!));

  moved.push(...observer.takeRecords().flatMap((r) => [...r.removedNodes].map(label)));
  observer.disconnect();
  expect(moved).toEqual([]);
  expect(dialogs.filter((d) => !d.isConnected).map(label)).toEqual([]);
  // A remounted app would render a new body element.
  expect(dialogs.filter((d, i) => d.querySelector(".window-body")!.firstElementChild !== bodies[i]).map(label)).toEqual([]);
  expect(manual.classList.contains("focused")).toBe(true);
  expect(article.querySelector("h1")!.textContent).toBe("DCIM");
  expect(article.scrollTop).toBe(300);
  expect(editing(win("Terminal"))).toBe(true);
  expect(termRows(win("Terminal"))[0]).toBe("# mine");
});

/** The End day / Skip days message box on screen. */
const confirmBox = () => waitFor(() => ui().getByRole("alertdialog"));

test("End day and Skip days ask first, then advance the game; the autosave slot follows", async () => {
  const store = new MemorySaveStore();
  render(<App client={directClient(testGame())} store={store} autosaveDelayMs={0} />);
  const date = () => document.querySelector(".tray-date")?.textContent;
  await waitFor(() => expect(date()).toBe("Day 1"));
  await pick("End day");
  const box = await confirmBox();
  expect(box.getAttribute("aria-label")).toBe("End day");
  expect(box.querySelector("p")!.textContent).toBe("End day 1?");
  // The welcome mail is unread.
  expect([...box.querySelectorAll("li")].map((li) => li.textContent)).toEqual(["2 unread messages"]);
  await act(async () => fireEvent.click(within(box).getByRole("button", { name: "OK" })));
  await waitFor(() => expect(date()).toBe("Day 2"));
  expect(ui().queryByRole("alertdialog")).toBeNull();
  // Nothing is scheduled before the session with the first upstream is up, so every skipped day runs.
  await pick("Skip days");
  const skip = await confirmBox();
  expect(skip.querySelector("p")!.textContent).toBe(`Skip up to ${SKIP_DAYS} days? Stops early on new mail, critical alerts or reminders.`);
  await act(async () => fireEvent.keyDown(document.activeElement!, { key: "Enter" }));
  await waitFor(() => expect(date()).toBe(`Day ${2 + SKIP_DAYS}`));
  await waitFor(async () => expect((await store.get(AUTOSAVE))?.day).toBe(2 + SKIP_DAYS));
});

test("Cancel, Escape and the close button keep the day; unsaved vi files are listed; Settings can turn the question off", async () => {
  const layout = wmReducer(initialWm, { type: "open", app: "terminal", title: "Terminal" });
  await show(<App client={directClient(testGame())} store={new MemorySaveStore()} initialLayout={layout} initialSettings={TOURED} />);
  const date = () => document.querySelector(".tray-date")?.textContent;
  await waitFor(() => expect(date()).toBe("Day 1"));
  const term = () => ui().getByRole("dialog", { name: "Terminal" });
  await shell(term())(`ssh ${host(R1)}`);
  await shell(term())("vi /etc/bird/bird.conf");
  await waitFor(() => expect(editing(term())).toBe(true));
  await keys(term(), "O# mine\x1b");
  await pick("End day");
  let box = await confirmBox();
  expect([...box.querySelectorAll("li")].map((li) => li.textContent)).toContain(`Unsaved in an editor: ${host(R1)}:/etc/bird/bird.conf`);
  await act(async () => fireEvent.click(within(box).getByRole("button", { name: "Cancel" })));
  expect(ui().queryByRole("alertdialog")).toBeNull();
  await pick("Skip days");
  box = await confirmBox();
  await act(async () => fireEvent.keyDown(document.activeElement!, { key: "Escape" }));
  expect(ui().queryByRole("alertdialog")).toBeNull();
  await pick("End day");
  box = await confirmBox();
  await act(async () => fireEvent.click(within(box).getByRole("button", { name: "Close" })));
  expect(date()).toBe("Day 1");
  await pick("Settings");
  await act(async () => fireEvent.click(within(ui().getByRole("dialog", { name: "Settings" })).getByRole("checkbox", { name: "Confirm before ending the day" })));
  await pick("End day");
  await waitFor(() => expect(date()).toBe("Day 2"));
  expect(ui().queryByRole("alertdialog")).toBeNull();
});

test("End day lists an unnamed vi buffer as (no name)", async () => {
  const layout = wmReducer(initialWm, { type: "open", app: "terminal", title: "Terminal" });
  await show(<App client={directClient(testGame())} store={new MemorySaveStore()} initialLayout={layout} initialSettings={TOURED} />);
  const term = () => ui().getByRole("dialog", { name: "Terminal" });
  await shell(term())(`ssh ${host(R1)}`);
  await shell(term())("vi");
  await waitFor(() => expect(editing(term())).toBe(true));
  await keys(term(), "ix\x1b");
  await pick("End day");
  const box = await confirmBox();
  expect([...box.querySelectorAll("li")].map((li) => li.textContent)).toContain(`Unsaved in an editor: ${host(R1)}:(no name)`);
});

test("loading a slot reopens its windows on the loaded game, even where window ids match", async () => {
  const game = testGame();
  const client = directClient(game);
  const store = new MemorySaveStore();
  const path = "/etc/bird/bird.conf";
  const layout = wmReducer(initialWm, { type: "open", app: "terminal", title: "Terminal" });
  const saved = game.readFile(R1, path)!;
  await saveSlot(client, store, "old", layout, DEFAULT_SETTINGS);
  game.writeFile(R1, path, "# changed after the save\n");
  await show(<App client={client} store={store} initialLayout={layout} />);
  const term = () => ui().getByRole("dialog", { name: "Terminal" });
  const firstRow = () => (editing(term()) ? termRows(term())[0] : undefined);
  await shell(term())(`ssh ${host(R1)}`);
  await shell(term())(`vi ${path}`);
  await waitFor(() => expect(firstRow()).toBe("# changed after the save"));
  await pick("Saves");
  const saves = ui().getByRole("dialog", { name: "Saves" });
  await act(async () => fireEvent.click(await waitFor(() => within(saves).getByRole("button", { name: "Load" }))));
  // The Terminal starts over on the workstation: no session and no open file from the other game.
  await waitFor(() => expect(firstRow()).toBeUndefined());
  await waitFor(() => expect(ui().getByRole("tab").textContent).toBe("workstation"));
  await shell(term())(`ssh ${host(R1)}`);
  await shell(term())(`vi ${path}`);
  await waitFor(() => expect(firstRow()).toBe(saved.split("\n")[0]));
});

test("New game asks first, then clears the autosave and starts over on the inbox", async () => {
  const game = testGame();
  const client = directClient(game);
  const store = new MemorySaveStore();
  const layout = wmReducer(initialWm, { type: "open", app: "settings", title: "Settings" });
  await saveSlot(client, store, AUTOSAVE, layout, DEFAULT_SETTINGS);
  game.endDay();
  let answer: string | null = null;
  const asked: string[] = [];
  render(
    <App client={client} store={store} initialLayout={layout} initialSettings={TOURED} autosaveDelayMs={60_000} askCompany={(m, d) => (asked.push(`${m}|${d}`), answer)} newSeed={() => 5} />,
  );
  const date = () => document.querySelector(".tray-date")?.textContent;
  await waitFor(() => expect(date()).toBe("Day 2"));
  await pick("New game");
  expect(asked).toEqual(["Start a new game? The current game is lost unless it is in a save slot; save slots are kept. Your company's name:|Northline Networks"]);
  expect(date()).toBe("Day 2");
  expect(await store.get(AUTOSAVE)).not.toBeNull();
  answer = "Kestrel Fibre";
  await pick("New game");
  await waitFor(() => expect(date()).toBe("Day 1"));
  expect(await store.get(AUTOSAVE)).toBeNull();
  expect(client.calls.filter((c) => c.method === "newGame").map((c) => c.args)).toEqual([[5, "Kestrel Fibre"]]);
  expect(decodeState(game.save()).names.domain).toBe(domainOf("Kestrel Fibre"));
  expect(ui().getAllByRole("dialog").map((d) => d.getAttribute("aria-label"))).toEqual(["Mail"]);
});

test("a start-up notice shows until dismissed", async () => {
  render(<App client={directClient(testGame())} store={new MemorySaveStore()} initialNotice={{ key: "notice.autosaveBroken", params: { reason: "bad" } }} />);
  expect(ui().getByRole("alert").textContent).toContain("The autosave could not be restored (bad), so a new game has started.");
  await act(async () => fireEvent.click(within(ui().getByRole("alert")).getByRole("button", { name: "OK" })));
  expect(ui().queryByRole("alert")).toBeNull();
});

test("the fatal screen names the error and offers a reload", async () => {
  let reloads = 0;
  render(<Fatal error={new Error("the game stopped: worker.ts failed to load")} onReload={() => reloads++} />);
  expect(ui().getByRole("alert").textContent).toContain("the game stopped: worker.ts failed to load");
  await act(async () => fireEvent.click(ui().getByRole("button", { name: "Reload" })));
  expect(reloads).toBe(1);
});

test("the first-run tour walks the Start button, Apps, Mail, Terminal, DCIM, desktop icons, tray and End day; finishing it is remembered", async () => {
  const changes: boolean[] = [];
  render(<App client={directClient(testGame())} store={new MemorySaveStore()} onSettingsChange={(s) => void changes.push(s.tourDone)} />);
  const bubble = () => ui().getByRole("dialog", { name: "Desktop tour" });
  const title = () => bubble().querySelector(".tour-title")!.firstChild!.textContent;
  await waitFor(() => expect(title()).toBe("The NetOS Start button"));
  const seen: string[] = [];
  for (let i = 0; i < 7; i++) {
    seen.push(title()!);
    // Steps about apps hold the Start menu and its Apps submenu open: the bubble points at the entry.
    const menus = ui().queryAllByRole("menu").map((m) => m.getAttribute("aria-label"));
    if (["Mail", "Terminal", "DCIM"].includes(title()!)) expect(menus).toEqual(["Start menu", "Apps"]);
    else if (title() === "Apps") expect(menus).toEqual(["Start menu"]);
    else expect(menus).toEqual([]);
    await act(async () => fireEvent.click(within(bubble()).getByRole("button", { name: "Next" })));
  }
  expect(seen).toEqual(["The NetOS Start button", "Apps", "Mail", "Terminal", "DCIM", "Desktop icons", "System tray"]);
  expect(title()).toBe("End day");
  expect(ui().getAllByRole("menu").map((m) => m.getAttribute("aria-label"))).toEqual(["Start menu"]);
  expect(document.querySelector('[data-tour="end-day"]')).not.toBeNull();
  await act(async () => fireEvent.click(within(bubble()).getByRole("button", { name: "Back" })));
  expect(title()).toBe("System tray");
  await act(async () => fireEvent.click(within(bubble()).getByRole("button", { name: "Skip tour" })));
  expect(ui().queryByRole("dialog", { name: "Desktop tour" })).toBeNull();
  expect(ui().queryByRole("menu")).toBeNull();
  await waitFor(() => expect(changes.at(-1)).toBe(true));
  // Help replays it.
  await pick("Help", "Desktop tour");
  expect(title()).toBe("The NetOS Start button");
  await act(async () => fireEvent.keyDown(document, { key: "Escape" }));
  expect(ui().queryByRole("dialog", { name: "Desktop tour" })).toBeNull();
});

test("guided mode: story mail has a Hint button with three levels; manual links open the Manual; Help turns it off", async () => {
  const game = testGame();
  await show(<App client={directClient(game)} store={new MemorySaveStore()} initialSettings={TOURED} initialLayout={NEW_GAME_LAYOUT} />);
  const mail = await waitFor(() => ui().getByRole("dialog", { name: "Mail" }));
  await act(async () => fireEvent.click(await waitFor(() => within(mail).getByText(/^Welcome to /))));
  const hint = () => within(mail).getByRole("region", { name: "Hint" });
  await act(async () => fireEvent.click(within(hint()).getByRole("button", { name: "Hint: approach" })));
  await waitFor(() => expect(hint().textContent).toContain("networkctl reload"));
  await act(async () => fireEvent.click(within(hint()).getByRole("button", { name: "Hint: manual pages" })));
  const link = await waitFor(() => within(hint()).getByRole("button", { name: "Walkthrough - your first upstream" }));
  await act(async () => fireEvent.click(within(hint()).getByRole("button", { name: "Hint: reference configuration" })));
  await waitFor(() => expect(within(hint()).getByLabelText("Reference configuration").textContent).toContain(`neighbor ${UP.link4.split("/")[0]} as ${UP.asn};`));
  expect(within(hint()).queryByRole("button", { name: /^Hint:/ })).toBeNull();
  expect(game.okrView().level3Total).toBe(1);
  await act(async () => fireEvent.click(link));
  await waitFor(() => expect(ui().getByRole("dialog", { name: "Manual" }).querySelector("h1")!.textContent).toBe("Walkthrough - your first upstream"));

  await act(async () => fireEvent.click(await startButton()));
  await act(async () => fireEvent.click(entry(ui().getByRole("menu", { name: "Start menu" }), "Help")));
  const toggle = within(ui().getByRole("menu", { name: "Help" })).getByRole("menuitemcheckbox", { name: /Guided mode/ });
  expect(ui().getByRole("img", { name: "Guided mode is on" })).toBeTruthy();
  expect(toggle.getAttribute("aria-checked")).toBe("true");
  await act(async () => fireEvent.click(toggle));
  await waitFor(() => expect(within(mail).queryByRole("region", { name: "Hint" })).toBeNull());
  expect(game.view().guided).toBe(false);
});

test("OKR opens from the launcher and its Help button opens its manual page", async () => {
  render(<App client={directClient(testGame())} store={new MemorySaveStore()} initialSettings={TOURED} />);
  await launch("OKR");
  const okr = ui().getByRole("dialog", { name: "OKR" });
  await waitFor(() => expect(okr.textContent).toContain("Onboarding: the CTO sets the first objectives on day 85."));
  await act(async () => fireEvent.click(within(okr).getByRole("button", { name: "Help" })));
  await waitFor(() => expect(ui().getByRole("dialog", { name: "Manual" }).querySelector("h1")!.textContent).toBe("OKR"));
});

test("Settings switches the language at once and reports it; the page language follows", async () => {
  const changes: string[] = [];
  const layout = wmReducer(initialWm, { type: "open", app: "settings", title: "Settings" });
  await show(<App client={directClient(testGame())} store={new MemorySaveStore()} initialLayout={layout} initialSettings={TOURED} initialLocale="en" onLocaleChange={(l) => void changes.push(l)} />);
  const select = await waitFor(() => ui().getByRole("combobox", { name: "Language" }) as HTMLSelectElement);
  expect([...select.options].map((o) => o.textContent)).toEqual(["English", "简体中文", "繁體中文", "日本語"]);
  await act(async () => fireEvent.change(select, { target: { value: "ja" } }));
  expect(document.documentElement.lang).toBe("ja");
  expect(changes).toEqual(["en", "ja"]);
});

test("desktop icons: a click selects, a double click or Enter opens, arrows move the selection", async () => {
  render(<App client={directClient(testGame())} store={new MemorySaveStore()} initialSettings={TOURED} />);
  const icons = await waitFor(() => ui().getByRole("listbox", { name: "Desktop" }));
  const icon = (name: string) => within(icons).getByRole("option", { name: new RegExp(`^${name}`) });
  expect(within(icons).getAllByRole("option").map((o) => o.getAttribute("aria-label"))).toEqual(["Terminal", "Mail 2 unread", "Browser", "DCIM", "Monitor", "Map", "Finance", "Tickets", "Todo", "Notes", "Manual"]);
  // One tab stop: the first icon until another is selected.
  expect(within(icons).getAllByRole("option").filter((o) => o.tabIndex === 0).map((o) => o.textContent)).toEqual(["Terminal"]);
  await act(async () => fireEvent.click(icon("DCIM")));
  expect(icon("DCIM").getAttribute("aria-selected")).toBe("true");
  expect(icon("DCIM").tabIndex).toBe(0);
  expect(ui().queryByRole("dialog")).toBeNull();
  await act(async () => fireEvent.doubleClick(icon("DCIM")));
  expect(ui().getByRole("dialog", { name: "DCIM" })).toBeTruthy();
  icon("DCIM").focus();
  await act(async () => fireEvent.keyDown(icon("DCIM"), { key: "ArrowDown" }));
  expect(document.activeElement).toBe(icon("Monitor"));
  expect(icon("Monitor").getAttribute("aria-selected")).toBe("true");
  await act(async () => fireEvent.keyDown(icon("Monitor"), { key: "ArrowUp" }));
  await act(async () => fireEvent.keyDown(icon("DCIM"), { key: "Home" }));
  expect(document.activeElement).toBe(icon("Terminal"));
  await act(async () => fireEvent.keyDown(icon("Terminal"), { key: "Enter" }));
  await act(async () => fireEvent.keyDown(icon("Terminal"), { key: "Enter" }));
  // Terminal opens a new window each time; the others focus the open one.
  expect(ui().getAllByRole("dialog", { name: "Terminal" }).length).toBe(2);
  await act(async () => fireEvent.keyDown(icon("Terminal"), { key: "End" }));
  expect(document.activeElement).toBe(icon("Manual"));
  // Help → Manual opens the Manual on its home page.
  await pick("Help", "Manual");
  await manualPage("Getting started");
});

test("desktop icons at 800px: two columns above the taskbar, and an app opened from them opens right of both", async () => {
  const height = window.innerHeight;
  Object.defineProperty(window, "innerHeight", { configurable: true, value: 800 });
  try {
    render(<App client={directClient(testGame())} store={new MemorySaveStore()} initialSettings={TOURED} />);
    const icons = await waitFor(() => ui().getByRole("listbox", { name: "Desktop" }));
    expect(icons.style.gridTemplateRows).toMatch(/^repeat\(9, \d+px\)$/);
    expect(icons.style.width).toBe("190px");
    const dcim = within(icons).getByRole("option", { name: "DCIM" });
    await act(async () => fireEvent.doubleClick(dcim));
    const win = ui().getByRole("dialog", { name: "DCIM" });
    expect(parseFloat(win.style.left)).toBeGreaterThan(190);
  } finally {
    Object.defineProperty(window, "innerHeight", { configurable: true, value: height });
  }
});

test("window buttons: the focused window's taskbar button is pressed; minimise, maximise/restore and close work from the title bar", async () => {
  let layout = wmReducer(initialWm, { type: "open", app: "mail", title: "Mail" });
  layout = wmReducer(layout, { type: "open", app: "okr", title: "OKR" });
  render(<App client={directClient(testGame())} store={new MemorySaveStore()} initialLayout={layout} initialSettings={TOURED} />);
  const pressed = () => [...document.querySelectorAll(".taskbar-btn")].map((b) => [b.textContent, b.getAttribute("aria-pressed")]);
  await waitFor(() => expect(pressed()).toEqual([["Mail", "false"], ["OKR", "true"]]));
  const okr = ui().getByRole("dialog", { name: "OKR" });
  expect(okr.querySelector(".titlebar .title-icon")).not.toBeNull();
  // Caption buttons in Win95 order.
  expect([...okr.querySelectorAll(".titlebar button")].map((b) => b.getAttribute("aria-label"))).toEqual(["Help", "Minimise", "Maximise", "Close"]);
  await act(async () => fireEvent.click(within(okr).getByRole("button", { name: "Maximise" })));
  expect(okr.classList.contains("maximized")).toBe(true);
  await act(async () => fireEvent.click(within(okr).getByRole("button", { name: "Restore" })));
  expect(okr.classList.contains("maximized")).toBe(false);
  await act(async () => fireEvent.click(within(okr).getByRole("button", { name: "Minimise" })));
  expect(okr.hidden).toBe(true);
  expect(pressed()).toEqual([["Mail", "true"], ["OKR", "false"]]);
  expect(document.querySelector(".taskbar-btn.minimized")!.textContent).toBe("OKR");
  await act(async () => fireEvent.click([...document.querySelectorAll(".taskbar-btn")].find((b) => b.textContent === "OKR")!));
  expect(okr.hidden).toBe(false);
  expect(pressed()).toEqual([["Mail", "false"], ["OKR", "true"]]);
  await act(async () => fireEvent.click(within(okr).getByRole("button", { name: "Close" })));
  expect(pressed()).toEqual([["Mail", "true"]]);
});

test("the tray: the alert light opens Monitor; the bulb shows only in guided mode", async () => {
  const game = testGame();
  render(<App client={directClient(game)} store={new MemorySaveStore()} initialSettings={TOURED} />);
  const tray = await waitFor(() => ui().getByRole("group", { name: "System tray" }));
  await waitFor(() => expect(tray.textContent).toContain("Day 1"));
  expect(within(tray).getByRole("img", { name: "Guided mode is on" })).toBeTruthy();
  await act(async () => fireEvent.click(within(tray).getByRole("button", { name: "ok" })));
  expect(document.querySelector(".window.focused")!.getAttribute("aria-label")).toBe("Monitor");
  await pick("Help", "Guided mode");
  await waitFor(() => expect(within(tray).queryByRole("img", { name: "Guided mode is on" })).toBeNull());
});

test("the boot screen shows first and goes on its own, on a key or on a click", async () => {
  render(<App client={directClient(testGame())} store={new MemorySaveStore()} initialSettings={TOURED} boot />);
  expect(ui().getByRole("status", { name: "Starting NetOS" })).toBeTruthy();
  await act(async () => fireEvent.keyDown(window, { key: "x" }));
  expect(ui().queryByRole("status", { name: "Starting NetOS" })).toBeNull();
  cleanup();
  render(<App client={directClient(testGame())} store={new MemorySaveStore()} initialSettings={TOURED} boot />);
  await act(async () => fireEvent.pointerDown(window));
  expect(ui().queryByRole("status", { name: "Starting NetOS" })).toBeNull();
  cleanup();
  render(<App client={directClient(testGame())} store={new MemorySaveStore()} initialSettings={TOURED} boot />);
  // Waits out the boot time for real, inside act so the timer's state update is flushed.
  await act(() => Bun.sleep(BOOT_MS + 200));
  expect(ui().queryByRole("status", { name: "Starting NetOS" })).toBeNull();
});

test("Calendar opens from Start → Apps; a reminder due today shows in the tray and opens Calendar", async () => {
  const client = directClient(testGame());
  render(<App client={client} store={new MemorySaveStore()} initialSettings={TOURED} />);
  await launch("Calendar");
  const win = await waitFor(() => ui().getByRole("dialog", { name: "Calendar" }));
  await waitFor(() => within(win).getByText("Month 1 · Q1 · days 1–28"));
  await act(async () => void (await client.addReminder(2, "renew the transit contract")));
  const tray = ui().getByRole("group", { name: "System tray" });
  expect(within(tray).queryByRole("button", { name: /reminder/ })).toBeNull();
  await act(async () => fireEvent.click(within(win).getByRole("button", { name: "Close" })));
  await pick("End day");
  await act(async () => fireEvent.click(within(await confirmBox()).getByRole("button", { name: "OK" })));
  const notice = await waitFor(() => within(tray).getByRole("status", { name: "Reminders for today" }));
  expect(notice.textContent).toContain("renew the transit contract");
  await act(async () => fireEvent.click(within(tray).getByRole("button", { name: "1 reminder for today" })));
  const reopened = await waitFor(() => ui().getByRole("dialog", { name: "Calendar" }));
  await waitFor(() => expect(within(reopened).getByRole("region", { name: "Day 2" }).textContent).toContain("renew the transit contract"));
});

test("unsaved editor files: closing the Terminal window, Load and New game ask first; leaving the page is held back", async () => {
  const game = testGame();
  const client = directClient(game);
  const store = new MemorySaveStore();
  const layout = wmReducer(initialWm, { type: "open", app: "terminal", title: "Terminal" });
  await saveSlot(client, store, "old", layout, DEFAULT_SETTINGS);
  let asked = 0;
  await show(<App client={client} store={store} initialLayout={layout} initialSettings={TOURED} askCompany={() => (asked++, null)} />);
  const term = () => ui().getByRole("dialog", { name: "Terminal" });
  const unload = () => {
    const e = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(e);
    return e.defaultPrevented;
  };
  const unsaved = () => waitFor(() => ui().getByRole("alertdialog", { name: "Unsaved changes" }));
  const cancel = async () => {
    const box = await unsaved();
    await act(async () => fireEvent.click(within(box).getByRole("button", { name: "Cancel" })));
  };
  await shell(term())(`ssh ${host(R1)}`);
  await shell(term())("vi /etc/hostname");
  await waitFor(() => expect(editing(term())).toBe(true));
  expect(unload()).toBe(false);
  await keys(term(), "Oedit\x1b");
  expect(unload()).toBe(true);
  await act(async () => fireEvent.click(within(term()).getByRole("button", { name: "Close" })));
  expect([...(await unsaved()).querySelectorAll("li")].map((li) => li.textContent)).toEqual([`${host(R1)}:/etc/hostname`]);
  await cancel();
  expect(editing(term())).toBe(true);
  await pick("New game");
  await cancel();
  expect(asked).toBe(0);
  await pick("Saves");
  const saves = ui().getByRole("dialog", { name: "Saves" });
  await act(async () => fireEvent.click(await waitFor(() => within(saves).getByRole("button", { name: "Load" }))));
  await cancel();
  expect(editing(term())).toBe(true);
  await act(async () => fireEvent.click(within(term()).getByRole("button", { name: "Close" })));
  const box = await unsaved();
  await act(async () => fireEvent.click(within(box).getByRole("button", { name: "Discard" })));
  await waitFor(() => expect(ui().queryByRole("dialog", { name: "Terminal" })).toBeNull());
  expect(unload()).toBe(false);
});
