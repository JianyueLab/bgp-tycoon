import "../test/dom.ts";
import { afterEach, expect, test } from "bun:test";
import { act, cleanup, fireEvent, render, waitFor, within } from "@testing-library/react";
import { TextError, tx } from "@bgp-tycoon/i18n";
import type { GameApi } from "../rpc.ts";
import { directClient, testGame } from "../test/util.ts";
import { Notes, searchNotes } from "./Notes.tsx";

afterEach(cleanup);

/** A game with three pages. */
function notebook(): GameApi {
  const game = testGame();
  for (const [title, body] of [
    ["Peering plan", "Ask the IX for a 10G port.\nRoute server AS64512"],
    ["Addresses", "br1 eth1 192.0.2.1/30"],
    ["", "loose thoughts"],
  ]) {
    const { id } = game.noteCreate(title!);
    game.noteUpdate(id, title!, body!);
  }
  return game;
}

const list = (r: ReturnType<typeof render>) => r.getByRole("listbox", { name: "Pages" });
const rows = (r: ReturnType<typeof render>) => within(list(r)).queryAllByRole("option").map((o) => o.textContent);
const status = (r: ReturnType<typeof render>) => r.getByRole("status").textContent;

test("lists pages, opens the first, edits are sent to the game after typing stops; the text area is monospace", async () => {
  const game = notebook();
  const r = render(<Notes client={directClient(game)} fontSize={15} saveDelayMs={5} />);
  await waitFor(() => expect(rows(r)).toEqual(["Peering plan", "Addresses", "Untitled"]));
  expect(within(list(r)).getByRole("option", { name: "Peering plan" }).getAttribute("aria-selected")).toBe("true");
  const text = r.getByRole("textbox", { name: "Text" }) as HTMLTextAreaElement;
  expect(text.value).toBe("Ask the IX for a 10G port.\nRoute server AS64512");
  expect(text.classList.contains("notes-text")).toBe(true);
  expect(text.style.fontSize).toBe("15px");
  expect(status(r)).toBe("3 pages · Edited on day 1 · Saved with the game");
  await act(async () => fireEvent.change(r.getByRole("textbox", { name: "Title" }), { target: { value: "IX plan" } }));
  // The list follows the title at once; the game gets it when typing stops.
  expect(rows(r)[0]).toBe("IX plan");
  expect(game.notesView()[0]!.title).toBe("Peering plan");
  await waitFor(() => expect(game.notesView()[0]!.title).toBe("IX plan"));
});

test("switching page sends the open page at once; arrows move through the list", async () => {
  const game = notebook();
  const r = render(<Notes client={directClient(game)} saveDelayMs={60_000} />);
  await waitFor(() => expect(rows(r).length).toBe(3));
  await act(async () => fireEvent.change(r.getByRole("textbox", { name: "Text" }), { target: { value: "draft" } }));
  await act(async () => fireEvent.click(within(list(r)).getByRole("option", { name: "Addresses" })));
  await waitFor(() => expect(game.notesView()[0]!.body).toBe("draft"));
  expect((r.getByRole("textbox", { name: "Text" }) as HTMLTextAreaElement).value).toBe("br1 eth1 192.0.2.1/30");
  const addresses = within(list(r)).getByRole("option", { name: "Addresses" });
  await act(async () => fireEvent.keyDown(addresses, { key: "ArrowDown" }));
  expect(document.activeElement?.textContent).toBe("Untitled");
  expect((r.getByRole("textbox", { name: "Title" }) as HTMLInputElement).value).toBe("");
  await act(async () => fireEvent.keyDown(document.activeElement!, { key: "Home" }));
  expect(document.activeElement?.textContent).toBe("Peering plan");
});

test("closing the window sends pending edits", async () => {
  const game = notebook();
  const r = render(<Notes client={directClient(game)} saveDelayMs={60_000} />);
  await waitFor(() => expect(rows(r).length).toBe(3));
  await act(async () => fireEvent.change(r.getByRole("textbox", { name: "Text" }), { target: { value: "last words" } }));
  r.unmount();
  await waitFor(() => expect(game.notesView()[0]!.body).toBe("last words"));
});

test("search matches every word in titles and text, ignoring case", async () => {
  const r = render(<Notes client={directClient(notebook())} />);
  await waitFor(() => expect(rows(r).length).toBe(3));
  const search = r.getByRole("searchbox", { name: "Search" });
  await act(async () => fireEvent.change(search, { target: { value: "as64512 ix" } }));
  expect(rows(r)).toEqual(["Peering plan"]);
  await act(async () => fireEvent.change(search, { target: { value: "LOOSE" } }));
  expect(rows(r)).toEqual(["Untitled"]);
  await act(async () => fireEvent.change(search, { target: { value: "bgp " } }));
  expect(list(r).textContent).toBe("No page matches “bgp”.");
  await act(async () => fireEvent.change(search, { target: { value: "" } }));
  expect(rows(r).length).toBe(3);
  expect(searchNotes([{ id: "n1", title: "A", body: "x y", day: 1 }], " Y  x ").length).toBe(1);
});

test("New page starts an untitled page with the title focused; Delete asks first", async () => {
  const game = testGame();
  const asked: string[] = [];
  let answer = false;
  const r = render(<Notes client={directClient(game)} confirm={(m) => (asked.push(m), answer)} />);
  await waitFor(() => expect(list(r).textContent).toBe("No pages yet. New page starts one."));
  expect(r.container.querySelector(".notes-page")!.textContent).toBe("Select a page or start a new one.");
  await act(async () => fireEvent.click(r.getByRole("button", { name: "New page" })));
  await waitFor(() => expect(rows(r)).toEqual(["Untitled"]));
  await waitFor(() => expect(document.activeElement).toBe(r.getByRole("textbox", { name: "Title" })));
  await act(async () => fireEvent.change(r.getByRole("textbox", { name: "Title" }), { target: { value: "Keep?" } }));
  await act(async () => fireEvent.click(r.getByRole("button", { name: "Delete" })));
  expect(asked).toEqual(["Delete the page “Keep?”?"]);
  expect(rows(r)).toEqual(["Keep?"]);
  answer = true;
  await act(async () => fireEvent.click(r.getByRole("button", { name: "Delete" })));
  await waitFor(() => expect(rows(r)).toEqual([]));
  expect(game.notesView()).toEqual([]);
});

test("a refused save shows the game's message, translated", async () => {
  const game = notebook();
  const client = {
    ...directClient(game),
    noteUpdate: async () => {
      throw new TextError(tx("error.notes.titleLong", { max: 80 }));
    },
  };
  const r = render(<Notes client={client} saveDelayMs={0} />);
  await waitFor(() => expect(rows(r).length).toBe(3));
  await act(async () => fireEvent.change(r.getByRole("textbox", { name: "Text" }), { target: { value: "x" } }));
  await waitFor(() => expect(status(r)).toBe("the title is longer than 80 characters"));
  expect(r.getByRole("status").classList.contains("error")).toBe(true);
});
