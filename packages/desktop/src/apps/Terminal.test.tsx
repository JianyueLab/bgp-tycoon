import "../test/dom.ts";
import { afterEach, expect, test } from "bun:test";
import { getCM, Vim } from "@replit/codemirror-vim";
import { act, cleanup, fireEvent, render, waitFor, within } from "@testing-library/react";
import { directClient, host, R1, short, testGame } from "../test/util.ts";
import { editorView } from "./editor/Editor.tsx";
import { Terminal } from "./Terminal.tsx";

afterEach(cleanup);
/** Queries on document.body, bound lazily (testing-library's `screen` binds at import, before happy-dom). */
const ui = () => within(document.body);

/** Types into the visible pane's xterm the way the browser does: text as input events, keys as keydown. */
async function type(container: HTMLElement, text: string) {
  const ta = container.querySelector<HTMLTextAreaElement>(".term-pane:not([hidden]) textarea")!;
  for (const part of text.split(/(\r|\t)/).filter(Boolean)) {
    await act(async () => {
      if (part === "\r") fireEvent.keyDown(ta, { key: "Enter", keyCode: 13 });
      else if (part === "\t") fireEvent.keyDown(ta, { key: "Tab", keyCode: 9 });
      else ta.dispatchEvent(new InputEvent("input", { data: part, inputType: "insertText", bubbles: true }));
    });
  }
}

/** Rendered rows of the visible pane (xterm DOM renderer). */
function rows(container: HTMLElement): string[] {
  const lines = [...container.querySelectorAll(".term-pane:not([hidden]) .xterm-rows > div")].map((r) => (r.textContent ?? "").replace(/\u00a0/g, " ").trimEnd());
  while (lines.length && lines.at(-1) === "") lines.pop();
  return lines;
}

function setup(fontSize = 14) {
  const game = testGame();
  const client = directClient(game);
  let closed = false;
  const props = { client, devices: game.view().devices, onClose: () => (closed = true) };
  const r = render(<Terminal {...props} fontSize={fontSize} />);
  return { ...r, game, client, closed: () => closed, setFont: (n: number) => r.rerender(<Terminal {...props} fontSize={n} />) };
}

test("tab opens on the workstation; ssh retitles it and shows the device prompt", async () => {
  const { container } = setup();
  expect(ui().getByRole("tab").textContent).toBe("workstation");
  await waitFor(() => expect(rows(container).at(-1)).toBe("noc@workstation:~$"));
  await type(container, `ssh ${host(R1)}\r`);
  await waitFor(() => expect(ui().getByRole("tab").textContent).toBe(host(R1)));
  await waitFor(() => expect(rows(container).at(-1)).toBe(`root@${short(R1)}:~#`));
  await type(container, "cat /etc/bi\t");
  await waitFor(() => expect(rows(container).at(-1)).toBe(`root@${short(R1)}:~# cat /etc/bird/`));
});

test("vi opens the editor full-screen in the tab; :wq saves and returns to the prompt with the screen intact", async () => {
  const { container, game } = setup();
  const p = `root@${short(R1)}:~#`;
  await type(container, `ssh ${R1}\rvi /etc/hostname\r`);
  const pane = container.querySelector<HTMLElement>(".term-pane:not([hidden])")!;
  const view = await waitFor(() => editorView(pane)!);
  expect(view.state.doc.toString()).toBe(`${host(R1)}\n`);
  expect(pane.querySelector<HTMLElement>(".term-screen")!.hidden).toBe(true);
  expect(document.activeElement).toBe(view.contentDOM);
  // Another tab has its own shell, without the editor.
  fireEvent.click(ui().getByLabelText("New tab"));
  await waitFor(() => expect(rows(container).at(-1)).toBe("noc@workstation:~$"));
  expect(editorView(container.querySelector(".term-pane:not([hidden])")!)).toBeNull();
  await act(async () => fireEvent.click(ui().getAllByRole("tab")[0]!));
  expect(document.activeElement).toBe(view.contentDOM);
  view.contentDOM.blur();
  await act(async () => view.dispatch({ changes: { from: view.state.doc.length, insert: "edited\n" } }));
  await act(async () => Vim.handleEx(getCM(view) as Parameters<typeof Vim.handleEx>[0], "wq"));
  await waitFor(() => expect(editorView(pane)).toBeNull());
  expect(game.readFile(R1, "/etc/hostname")).toBe(`${host(R1)}\nedited\n`);
  expect(pane.querySelector<HTMLElement>(".term-screen")!.hidden).toBe(false);
  await waitFor(() => expect(rows(container).slice(-2)).toEqual([`${p} vi /etc/hostname`, p]));
  expect(rows(container)[0]).toBe('NetOS workstation. Type "help" for commands.');
  expect(document.activeElement).toBe(pane.querySelector("textarea"));
  await type(container, "cat /etc/hostname\r");
  await waitFor(() => expect(rows(container).slice(-3)).toEqual([host(R1), "edited", p]));
});

test("tabs: new tab is independent, closing tabs, exit in the last tab closes the window", async () => {
  const { container, closed } = setup();
  await type(container, `ssh ${R1}\r`);
  await waitFor(() => expect(ui().getByRole("tab").textContent).toBe(host(R1)));
  fireEvent.click(ui().getByLabelText("New tab"));
  const tabs = ui().getAllByRole("tab");
  expect(tabs.map((t) => t.textContent)).toEqual([host(R1), "workstation"]);
  expect(tabs[1]!.getAttribute("aria-selected")).toBe("true");
  await waitFor(() => expect(rows(container).at(-1)).toBe("noc@workstation:~$"));
  fireEvent.click(ui().getByLabelText(`Close ${host(R1)}`));
  expect(ui().getAllByRole("tab").map((t) => t.textContent)).toEqual(["workstation"]);
  expect(closed()).toBe(false);
  await type(container, "exit\r");
  await waitFor(() => expect(closed()).toBe(true));
});

test("font size follows the settings", async () => {
  const { container, setFont } = setup(13);
  const style = () => [...document.querySelectorAll("style")].map((s) => s.textContent).join("\n");
  expect(container.querySelector(".xterm")).not.toBeNull();
  expect(style()).toContain("font-size: 13px");
  setFont(18);
  await waitFor(() => expect(style()).toContain("font-size: 18px"));
});
