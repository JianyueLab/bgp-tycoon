import "./test/dom.ts";
import { afterEach, expect, test } from "bun:test";
import { act, cleanup, fireEvent, render, waitFor, within } from "@testing-library/react";
import { App } from "./App.tsx";
import { editorView } from "./apps/Editor.tsx";
import { MemorySaveStore } from "./save.ts";
import { createStubGame } from "./stub-game.ts";
import { directClient } from "./test/util.ts";

afterEach(cleanup);
const ui = () => within(document.body);

test("menu bar shows the unread count; reading mail lowers it", async () => {
  const game = createStubGame();
  const client = directClient(game);
  render(<App client={client} store={new MemorySaveStore()} />);
  const mailItem = await waitFor(() => {
    const item = ui().getByRole("menuitem", { name: /^Mail/ });
    expect(item.querySelector(".menubar-badge")?.textContent).toBe("3");
    return item;
  });
  await act(async () => fireEvent.click(mailItem));
  const win = ui().getByRole("dialog", { name: "Mail" });
  const upstream = within(win).getByText("BGP session details");
  await act(async () => fireEvent.click(upstream));
  await waitFor(() => expect(mailItem.querySelector(".menubar-badge")?.textContent).toBe("1"));
  expect(client.calls.filter((c) => c.method === "readMail").map((c) => c.args[0])).toEqual(["m2", "m3"]);
  await act(async () => fireEvent.click(within(win).getByText("Welcome aboard")));
  await waitFor(() => expect(mailItem.querySelector(".menubar-badge")).toBeNull());
  // The Mail menu focuses the open window instead of opening another.
  await act(async () => fireEvent.click(mailItem));
  expect(ui().getAllByRole("dialog", { name: "Mail" }).length).toBe(1);
});

test("vi in a terminal opens the editor on that file; a second vi does not open another", async () => {
  const game = createStubGame();
  render(<App client={directClient(game)} store={new MemorySaveStore()} />);
  await act(async () => fireEvent.click(await waitFor(() => ui().getByRole("menuitem", { name: "Terminal" }))));
  const term = ui().getByRole("dialog", { name: "Terminal" });
  const ta = term.querySelector("textarea")!;
  const run = (line: string) =>
    act(async () => {
      ta.dispatchEvent(new InputEvent("input", { data: line, inputType: "insertText", bubbles: true }));
      fireEvent.keyDown(ta, { key: "Enter", keyCode: 13 });
    });
  await run("ssh r1.city1");
  await run("vi /etc/bird/bird.conf");
  const editor = await waitFor(() => ui().getByRole("dialog", { name: "/etc/bird/bird.conf — r1.city1" }));
  const view = await waitFor(() => editorView(editor)!);
  expect(view.state.doc.toString()).toBe(game.readFile("r1", "/etc/bird/bird.conf")!);
  await run("vi /etc/bird/bird.conf");
  await waitFor(() => expect(ui().getAllByRole("dialog").map((d) => d.getAttribute("aria-label"))).toEqual(["Terminal", "/etc/bird/bird.conf — r1.city1"]));
});
