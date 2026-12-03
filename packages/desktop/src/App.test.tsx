import "./test/dom.ts";
import { afterEach, expect, test } from "bun:test";
import { decodeState, encodeState } from "@bgp-tycoon/game";
import { domainOf } from "@bgp-tycoon/game/names";
import { act, cleanup, fireEvent, render, waitFor, within } from "@testing-library/react";
import { App, Fatal, NEW_GAME_LAYOUT, SKIP_DAYS } from "./App.tsx";
import { editorView } from "./apps/Editor.tsx";
import { AUTOSAVE, MemorySaveStore, saveSlot } from "./save.ts";
import { DEFAULT_SETTINGS } from "./settings.ts";
import { initialWm, wmReducer } from "./wm/state.ts";
import { directClient, host, R1, testGame, UP } from "./test/util.ts";

/** Settings of a player who has seen the desktop tour. */
const TOURED = { ...DEFAULT_SETTINGS, tourDone: true };

afterEach(cleanup);
const ui = () => within(document.body);

/** Opens the Apps menu and picks `label`. */
async function launch(label: string) {
  await act(async () => fireEvent.click(await waitFor(() => ui().getByRole("menuitem", { name: /^Apps/ }))));
  await act(async () => fireEvent.click(within(ui().getByRole("menu", { name: "Apps" })).getByRole("menuitem", { name: new RegExp(`^${label}`) })));
}

test("the Apps menu shows the unread count; reading mail lowers it", async () => {
  const game = testGame();
  const client = directClient(game);
  render(<App client={client} store={new MemorySaveStore()} />);
  const apps = await waitFor(() => {
    const item = ui().getByRole("menuitem", { name: /^Apps/ });
    expect(item.querySelector(".menubar-badge")?.textContent).toBe("2");
    return item;
  });
  await act(async () => fireEvent.click(apps));
  const menu = ui().getByRole("menu", { name: "Apps" });
  expect(within(menu).getAllByRole("menuitem").map((m) => m.textContent)).toEqual(["Terminal", "Mail2", "Browser", "DCIM", "Monitor", "Map", "Finance", "OKR", "Tickets", "Catalogue", "Manual", "Settings"]);
  await act(async () => fireEvent.click(within(menu).getByRole("menuitem", { name: /^Mail/ })));
  expect(ui().queryByRole("menu")).toBeNull();
  const win = ui().getByRole("dialog", { name: "Mail" });
  const upstream = within(win).getByText(`Your transit port is ready (AS${UP.asn})`);
  await act(async () => fireEvent.click(upstream));
  await waitFor(() => expect(apps.querySelector(".menubar-badge")?.textContent).toBe("1"));
  expect(client.calls.filter((c) => c.method === "readMail").map((c) => c.args[0])).toEqual(["m2"]);
  await act(async () => fireEvent.click(within(win).getByText(/^Welcome to /)));
  await waitFor(() => expect(apps.querySelector(".menubar-badge")).toBeNull());
  // Mail focuses the open window instead of opening another.
  await launch("Mail");
  expect(ui().getAllByRole("dialog", { name: "Mail" }).length).toBe(1);
});

test("the Apps menu closes on Escape and on a press outside it", async () => {
  render(<App client={directClient(testGame())} store={new MemorySaveStore()} />);
  const apps = await waitFor(() => ui().getByRole("menuitem", { name: /^Apps/ }));
  await act(async () => fireEvent.click(apps));
  expect(apps.getAttribute("aria-expanded")).toBe("true");
  await act(async () => fireEvent.keyDown(document, { key: "Escape" }));
  expect(ui().queryByRole("menu")).toBeNull();
  await act(async () => fireEvent.click(apps));
  await act(async () => fireEvent.pointerDown(document.querySelector(".workspace")!));
  expect(ui().queryByRole("menu")).toBeNull();
});

test("Alt+W with the keyboard focus on the menu bar closes the focused window; inside a window, only that one", async () => {
  render(<App client={directClient(testGame())} store={new MemorySaveStore()} initialSettings={TOURED} />);
  await launch("Mail");
  await launch("DCIM");
  await launch("Monitor");
  const apps = ui().getByRole("menuitem", { name: /^Apps/ });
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
  const manual = ui().getByRole("dialog", { name: "Manual" });
  expect(manual.querySelector(".manual-page h1")!.textContent).toBe("DCIM");
  await launch("Monitor");
  const monitor = ui().getByRole("dialog", { name: "Monitor" });
  await waitFor(() => within(monitor).getByText("No alerts."));
  await act(async () => fireEvent.click(within(monitor).getByRole("button", { name: "Help" })));
  // The open Manual navigates instead of a second one opening.
  expect(ui().getAllByRole("dialog", { name: "Manual" }).length).toBe(1);
  expect(manual.querySelector(".manual-page h1")!.textContent).toBe("Monitor");
  await launch("Catalogue");
  await waitFor(() => within(ui().getByRole("dialog", { name: "Catalogue" })).getByRole("table", { name: "Catalogue" }));
  // The alert light opens (or focuses) Monitor.
  await act(async () => fireEvent.click(ui().getByRole("button", { name: "ok" })));
  expect(document.querySelector(".window.focused")!.getAttribute("aria-label")).toBe("Monitor");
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
  expect(ui().getByRole("dialog", { name: "Manual" }).querySelector(".manual-page h1")!.textContent).toBe("Map");
});

test("Browser and Finance open from the launcher; their Help buttons open their manual pages", async () => {
  render(<App client={directClient(testGame())} store={new MemorySaveStore()} />);
  await launch("Browser");
  const browser = ui().getByRole("dialog", { name: "Browser" });
  await waitFor(() => within(browser).getByRole("button", { name: "portal.rir.example" }));
  await act(async () => fireEvent.click(within(browser).getByRole("button", { name: "Help" })));
  expect(ui().getByRole("dialog", { name: "Manual" }).querySelector(".manual-page h1")!.textContent).toBe("Browser");
  await launch("Finance");
  const finance = ui().getByRole("dialog", { name: "Finance" });
  await waitFor(() => within(finance).getByRole("table", { name: "Profit and loss" }));
  await act(async () => fireEvent.click(within(finance).getByRole("button", { name: "Help" })));
  expect(ui().getByRole("dialog", { name: "Manual" }).querySelector(".manual-page h1")!.textContent).toBe("Finance");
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

test("vi in a terminal opens the editor on that file; a second vi does not open another", async () => {
  const game = testGame();
  render(<App client={directClient(game)} store={new MemorySaveStore()} initialSettings={TOURED} />);
  await launch("Terminal");
  const term = ui().getByRole("dialog", { name: "Terminal" });
  const ta = term.querySelector("textarea")!;
  const run = (line: string) =>
    act(async () => {
      ta.dispatchEvent(new InputEvent("input", { data: line, inputType: "insertText", bubbles: true }));
      fireEvent.keyDown(ta, { key: "Enter", keyCode: 13 });
    });
  await run(`ssh ${host(R1)}`);
  await run("vi /etc/bird/bird.conf");
  const editor = await waitFor(() => ui().getByRole("dialog", { name: `/etc/bird/bird.conf — ${host(R1)}` }));
  const view = await waitFor(() => editorView(editor)!);
  expect(view.state.doc.toString()).toBe(game.readFile(R1, "/etc/bird/bird.conf")!);
  await run("vi /etc/bird/bird.conf");
  await waitFor(() => expect(ui().getAllByRole("dialog").map((d) => d.getAttribute("aria-label"))).toEqual(["Terminal", `/etc/bird/bird.conf — ${host(R1)}`]));
});

test("focusing, minimising and restoring windows never moves or remounts them; the Manual keeps its page and scroll", async () => {
  const path = "/etc/bird/bird.conf";
  const editorTitle = `${path} — ${host(R1)}`;
  let layout = initialWm;
  for (const [app, title, props] of [
    ["manual", "Manual"],
    ["terminal", "Terminal"],
    ["editor", editorTitle, { devId: R1, path, readOnly: "" }],
    ["dcim", "DCIM"],
    ["browser", "Browser"],
    ["tickets", "Tickets"],
  ] as const)
    layout = wmReducer(layout, { type: "open", app, title, ...(props && { props }) });
  render(<App client={directClient(testGame())} store={new MemorySaveStore()} initialLayout={layout} initialSettings={TOURED} />);
  const win = (name: string) => ui().getByRole("dialog", { name });
  const manual = win("Manual");
  const article = manual.querySelector<HTMLElement>(".manual-page")!;
  fireEvent.click(within(manual).getByRole("button", { name: "DCIM" }));
  article.scrollTop = 300;
  await waitFor(() => expect(editorView(win(editorTitle))).not.toBeNull());
  const editor = editorView(win(editorTitle))!;
  // happy-dom fires selectionchange synchronously while a focused view writes its DOM selection; unfocused, it does not.
  editor.contentDOM.blur();
  await act(async () => editor.dispatch({ changes: { from: 0, insert: "# mine\n" }, selection: { anchor: 4 } }));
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
  expect(editorView(win(editorTitle)) === editor).toBe(true);
  expect(editor.state.doc.line(1).text).toBe("# mine");
  expect(editor.state.selection.main.head).toBe(4);
});

test("End day and Skip days advance the game; the autosave slot follows", async () => {
  const store = new MemorySaveStore();
  render(<App client={directClient(testGame())} store={store} autosaveDelayMs={0} />);
  const date = () => document.querySelector(".menubar-date")?.textContent;
  await waitFor(() => expect(date()).toBe("Day 1"));
  await act(async () => fireEvent.click(ui().getByRole("button", { name: "End day" })));
  await waitFor(() => expect(date()).toBe("Day 2"));
  // Nothing is scheduled before the session with the first upstream is up, so every skipped day runs.
  await act(async () => fireEvent.click(ui().getByRole("button", { name: "Skip days" })));
  await waitFor(() => expect(date()).toBe(`Day ${2 + SKIP_DAYS}`));
  await waitFor(async () => expect((await store.get(AUTOSAVE))?.day).toBe(2 + SKIP_DAYS));
});

test("loading a slot reopens its windows on the loaded game, even where window ids match", async () => {
  const game = testGame();
  const client = directClient(game);
  const store = new MemorySaveStore();
  const path = "/etc/bird/bird.conf";
  const layout = wmReducer(initialWm, { type: "open", app: "editor", title: `${path} — ${host(R1)}`, props: { devId: R1, path, readOnly: "" } });
  const saved = game.readFile(R1, path)!;
  await saveSlot(client, store, "old", layout, DEFAULT_SETTINGS);
  game.writeFile(R1, path, "# changed after the save\n");
  render(<App client={client} store={store} initialLayout={layout} />);
  const editorText = () => editorView(ui().getByRole("dialog", { name: `${path} — ${host(R1)}` }))?.state.doc.toString();
  await waitFor(() => expect(editorText()).toBe("# changed after the save\n"));
  await act(async () => fireEvent.click(ui().getByRole("menuitem", { name: "Load" })));
  const saves = ui().getByRole("dialog", { name: "Saves" });
  await act(async () => fireEvent.click(await waitFor(() => within(saves).getByRole("button", { name: "Load" }))));
  await waitFor(() => expect(editorText()).toBe(saved));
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
  const date = () => document.querySelector(".menubar-date")?.textContent;
  await waitFor(() => expect(date()).toBe("Day 2"));
  await act(async () => fireEvent.click(ui().getByRole("menuitem", { name: "New game" })));
  expect(asked).toEqual(["Start a new game? The current game is lost unless it is in a save slot; save slots are kept. Your company's name:|Northline Networks"]);
  expect(date()).toBe("Day 2");
  expect(await store.get(AUTOSAVE)).not.toBeNull();
  answer = "Kestrel Fibre";
  await act(async () => fireEvent.click(ui().getByRole("menuitem", { name: "New game" })));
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

test("the first-run tour walks the menu bar, Apps, Mail, Terminal, DCIM and End day; finishing it is remembered", async () => {
  const changes: boolean[] = [];
  render(<App client={directClient(testGame())} store={new MemorySaveStore()} onSettingsChange={(s) => void changes.push(s.tourDone)} />);
  const bubble = () => ui().getByRole("dialog", { name: "Desktop tour" });
  const title = () => bubble().querySelector(".tour-title")!.firstChild!.textContent;
  await waitFor(() => expect(title()).toBe("The menu bar"));
  const seen: string[] = [];
  for (let i = 0; i < 5; i++) {
    seen.push(title()!);
    // Steps about apps hold the Apps menu open: the bubble points at the entry.
    if (["Mail", "Terminal", "DCIM"].includes(title()!)) expect(ui().getByRole("menu", { name: "Apps" })).toBeTruthy();
    await act(async () => fireEvent.click(within(bubble()).getByRole("button", { name: "Next" })));
  }
  expect(seen).toEqual(["The menu bar", "Apps", "Mail", "Terminal", "DCIM"]);
  expect(title()).toBe("End day");
  expect(ui().queryByRole("menu")).toBeNull();
  await act(async () => fireEvent.click(within(bubble()).getByRole("button", { name: "Back" })));
  expect(title()).toBe("DCIM");
  await act(async () => fireEvent.click(within(bubble()).getByRole("button", { name: "Skip tour" })));
  expect(ui().queryByRole("dialog", { name: "Desktop tour" })).toBeNull();
  await waitFor(() => expect(changes.at(-1)).toBe(true));
  // Help replays it.
  await act(async () => fireEvent.click(ui().getByRole("menuitem", { name: "Help" })));
  await act(async () => fireEvent.click(within(ui().getByRole("menu", { name: "Help" })).getByRole("menuitem", { name: "Desktop tour" })));
  expect(title()).toBe("The menu bar");
  await act(async () => fireEvent.keyDown(document, { key: "Escape" }));
  expect(ui().queryByRole("dialog", { name: "Desktop tour" })).toBeNull();
});

test("guided mode: story mail has a Hint button with three levels; manual links open the Manual; Help turns it off", async () => {
  const game = testGame();
  render(<App client={directClient(game)} store={new MemorySaveStore()} initialSettings={TOURED} initialLayout={NEW_GAME_LAYOUT} />);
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

  await act(async () => fireEvent.click(ui().getByRole("menuitem", { name: "Help" })));
  const toggle = within(ui().getByRole("menu", { name: "Help" })).getByRole("menuitemcheckbox", { name: /Guided mode/ });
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
  render(<App client={directClient(testGame())} store={new MemorySaveStore()} initialLayout={layout} initialSettings={TOURED} initialLocale="en" onLocaleChange={(l) => void changes.push(l)} />);
  const select = await waitFor(() => ui().getByRole("combobox", { name: "Language" }) as HTMLSelectElement);
  expect([...select.options].map((o) => o.textContent)).toEqual(["English", "简体中文", "繁體中文", "日本語"]);
  await act(async () => fireEvent.change(select, { target: { value: "ja" } }));
  expect(document.documentElement.lang).toBe("ja");
  expect(changes).toEqual(["en", "ja"]);
});
