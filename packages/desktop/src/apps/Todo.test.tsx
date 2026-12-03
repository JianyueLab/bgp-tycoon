import "../test/dom.ts";
import { afterEach, expect, mock, test } from "bun:test";
import { act, cleanup, fireEvent, render, waitFor, within } from "@testing-library/react";
import { App } from "../App.tsx";
import { MemorySaveStore } from "../save.ts";
import { DEFAULT_SETTINGS } from "../settings.ts";
import { DEFAULT_COMPANY } from "@bgp-tycoon/game/names";
import { directClient, testGame } from "../test/util.ts";
import type { TodoLink } from "../rpc.ts";
import { Mail } from "./Mail.tsx";
import { Todo } from "./Todo.tsx";

afterEach(cleanup);

/** The welcome mail carries the first story step. */
const STORY_SUBJECT = `Welcome to ${DEFAULT_COMPANY}`;

function setup() {
  const game = testGame();
  const client = directClient(game);
  const opened: TodoLink[] = [];
  const r = render(<Todo client={client} view={null} onOpen={(l) => opened.push(l)} />);
  const mine = () => r.queryByRole("list", { name: "My todos" });
  const rows = () => [...(mine()?.querySelectorAll<HTMLElement>(".todo-item") ?? [])];
  const add = async (text: string) => {
    fireEvent.change(r.getByRole("textbox", { name: "New todo" }), { target: { value: text } });
    await act(async () => fireEvent.click(r.getByRole("button", { name: "Add" })));
  };
  return { game, client, r, opened, mine, rows, add, texts: () => rows().map((x) => x.querySelector(".todo-text")?.textContent) };
}

test("add, check, edit and delete my todos; the header counts open ones with the system todos", async () => {
  const { r, rows, add, texts, game } = setup();
  await waitFor(() => expect(r.getByText("No todos. Add one above, or use Add to todo in Mail, Tickets or Monitor.")).toBeTruthy());
  await add("Order SFP+ LR for br2");
  await add("Ask the DC about rack B");
  expect(texts()).toEqual(["Order SFP+ LR for br2", "Ask the DC about rack B"]);
  expect(r.getByText("3 open")).toBeTruthy();
  expect((r.getByRole("textbox", { name: "New todo" }) as HTMLInputElement).value).toBe("");

  await act(async () => fireEvent.click(r.getByRole("checkbox", { name: "Order SFP+ LR for br2" })));
  await waitFor(() => expect(rows()[0]!.classList.contains("done")).toBe(true));
  expect(r.getByText("2 open")).toBeTruthy();

  await act(async () => fireEvent.click(within(rows()[1]!).getByRole("button", { name: "Edit" })));
  const edit = r.getByRole("textbox", { name: "Todo text" });
  fireEvent.change(edit, { target: { value: "Ask the DC about rack B power" } });
  await act(async () => fireEvent.keyDown(edit, { key: "Enter" }));
  await waitFor(() => expect(texts()).toEqual(["Order SFP+ LR for br2", "Ask the DC about rack B power"]));

  await act(async () => fireEvent.click(r.getByRole("button", { name: "Delete: Order SFP+ LR for br2" })));
  await waitFor(() => expect(texts()).toEqual(["Ask the DC about rack B power"]));
  expect(game.todoView().mine.map((t) => t.text)).toEqual(["Ask the DC about rack B power"]);
});

test("an empty todo shows the game's error", async () => {
  const { r, add } = setup();
  await add("   ");
  await waitFor(() => expect(r.container.querySelector(".app-status")?.textContent).toBe("a todo needs some text"));
});

test("Alt+Down and Alt+Up move a todo and keep it focused; dropping a dragged todo moves it there", async () => {
  const { rows, add, texts } = setup();
  for (const x of ["one", "two", "three"]) await add(x);
  await act(async () => fireEvent.keyDown(rows()[0]!, { key: "ArrowDown", altKey: true }));
  await waitFor(() => expect(texts()).toEqual(["two", "one", "three"]));
  expect(document.activeElement?.querySelector(".todo-text")?.textContent).toBe("one");
  // Without Alt the arrows do nothing; the first row cannot go up.
  await act(async () => fireEvent.keyDown(rows()[0]!, { key: "ArrowUp", altKey: true }));
  await act(async () => fireEvent.keyDown(rows()[1]!, { key: "ArrowDown" }));
  expect(texts()).toEqual(["two", "one", "three"]);

  const dataTransfer = { setData() {}, effectAllowed: "" };
  fireEvent.dragStart(rows()[2]!, { dataTransfer });
  fireEvent.dragOver(rows()[0]!, { dataTransfer });
  await act(async () => fireEvent.drop(rows()[0]!, { dataTransfer }));
  await waitFor(() => expect(texts()).toEqual(["three", "two", "one"]));
});

test("a cancelled drag leaves nothing behind: a later drop from outside moves no todo", async () => {
  const { rows, add, texts, game } = setup();
  for (const x of ["one", "two"]) await add(x);
  const dataTransfer = { setData() {}, effectAllowed: "" };
  fireEvent.dragStart(rows()[1]!, { dataTransfer });
  fireEvent.dragEnd(rows()[1]!, { dataTransfer });
  await act(async () => fireEvent.drop(rows()[0]!, { dataTransfer }));
  expect(texts()).toEqual(["one", "two"]);
  expect(game.todoView().mine.map((t) => t.text)).toEqual(["one", "two"]);
});

test("system todos come from the game, link back, and cannot be deleted", async () => {
  const { r, opened, game } = setup();
  const system = await waitFor(() => r.getByRole("list", { name: "System todos" }));
  const row = within(system).getByText(`Story: ${STORY_SUBJECT}`).closest("li")!;
  expect(within(row).queryByRole("button", { name: /Delete/ })).toBeNull();
  await act(async () => fireEvent.click(within(row).getByRole("button", { name: "Open mail" })));
  const story = game.view().mail.find((m) => m.subject.key === "mail.welcome.subject")!;
  expect(opened).toEqual([{ kind: "mail", id: story.id }]);
});

test("Mail's Add to todo adds a todo with the subject that links back, once", async () => {
  const game = testGame();
  const onAddTodo = mock((text: string, link: TodoLink) => Promise.resolve(game.todoAdd(text, link)));
  const r = render(<Mail mail={game.view().mail} onRead={() => {}} onAddTodo={onAddTodo} />);
  await act(async () => fireEvent.click(r.getByText(STORY_SUBJECT)));
  const button = r.getByRole("button", { name: "Add to todo" });
  await act(async () => fireEvent.click(button));
  const story = game.view().mail.find((m) => m.subject.key === "mail.welcome.subject")!;
  expect(onAddTodo).toHaveBeenCalledWith(STORY_SUBJECT, { kind: "mail", id: story.id });
  expect(button.textContent).toBe("In todo");
  expect((button as HTMLButtonElement).disabled).toBe(true);
  expect(game.todoView().mine.map((t) => [t.text, t.link])).toEqual([[STORY_SUBJECT, { kind: "mail", id: story.id }]]);
});

test("desktop: the tray counts open todos and opens Todo; a todo's link opens Mail on its message", async () => {
  const game = testGame();
  const client = directClient(game);
  const ui = within(document.body);
  render(<App client={client} store={new MemorySaveStore()} initialSettings={{ ...DEFAULT_SETTINGS, tourDone: true }} />);
  const tray = await waitFor(() => ui.getByRole("button", { name: "1 open todo" }));
  await act(async () => client.todoAdd("Label the patch panel", null));
  await waitFor(() => expect(tray.getAttribute("aria-label")).toBe("2 open todos"));
  expect(ui.getByRole("option", { name: "Todo" })).toBeTruthy();
  await act(async () => fireEvent.click(tray));
  const win = await waitFor(() => ui.getByRole("dialog", { name: "Todo" }));
  await act(async () => fireEvent.click(await waitFor(() => within(win).getByRole("button", { name: "Open mail" }))));
  const mail = await waitFor(() => ui.getByRole("dialog", { name: "Mail" }));
  const thread = within(mail).getByLabelText("Thread");
  await waitFor(() => expect(within(thread).getAllByText(STORY_SUBJECT).length).toBeGreaterThan(0));
  expect(mail.querySelector(".mail-row.selected")?.textContent).toContain(STORY_SUBJECT);
});
