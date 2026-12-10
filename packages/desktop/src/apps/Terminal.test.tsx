import "../test/dom.ts";
import { afterEach, expect, test } from "bun:test";
import { act, cleanup, fireEvent, render, waitFor, within } from "@testing-library/react";
import { directClient, host, R1, short, testGame } from "../test/util.ts";
import { openEditors, unsavedFiles } from "./terminal/unsaved.ts";
import { Terminal } from "./Terminal.tsx";

afterEach(cleanup);
/** Queries on document.body, bound lazily (testing-library's `screen` binds at import, before happy-dom). */
const ui = () => within(document.body);
const ESC = "\x1b";

const textarea = (container: HTMLElement) => container.querySelector<HTMLTextAreaElement>(".term-pane:not([hidden]) textarea")!;

/** Types into the visible pane's xterm the way the browser does: text as input events, keys as keydown. */
async function type(container: HTMLElement, text: string) {
  const ta = textarea(container);
  for (const part of text.split(/(\r|\t)/).filter(Boolean)) {
    await act(async () => {
      if (part === "\r") fireEvent.keyDown(ta, { key: "Enter", keyCode: 13 });
      else if (part === "\t") fireEvent.keyDown(ta, { key: "Tab", keyCode: 9 });
      else ta.dispatchEvent(new InputEvent("input", { data: part, inputType: "insertText", bubbles: true }));
    });
  }
}

/** Sends raw terminal input (Escape, control keys included) to the visible pane, as xterm's onData delivers it. */
async function keys(container: HTMLElement, data: string) {
  await act(async () => void textarea(container).dispatchEvent(new InputEvent("input", { data, inputType: "insertText", bubbles: true })));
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

const exitButton = () => ui().queryByRole("button", { name: "Exit editor" });

/** Logs in to r1 and opens `cmd` (e.g. `vi /etc/hostname`); waits for the editor's first frame. */
async function open(container: HTMLElement, cmd: string) {
  await type(container, `ssh ${R1}\r${cmd}\r`);
  await waitFor(() => expect(exitButton()).not.toBeNull());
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

test("vi runs vim in the terminal's alternate screen; :wq saves and the shell screen comes back intact", async () => {
  const { container, game } = setup();
  const p = `root@${short(R1)}:~#`;
  await open(container, "vi /etc/hostname");
  const name = host(R1);
  await waitFor(() => expect(rows(container)[0]).toBe(name));
  expect(rows(container)[1]).toBe("~");
  expect(rows(container).at(-1)).toMatch(new RegExp(`^"/etc/hostname" 1L, ${name.length + 1}B +1,1 +All$`));
  // Another tab has its own shell, without the editor or its button.
  fireEvent.click(ui().getByLabelText("New tab"));
  await waitFor(() => expect(rows(container).at(-1)).toBe("noc@workstation:~$"));
  expect(exitButton()).toBeNull();
  await act(async () => fireEvent.click(ui().getAllByRole("tab")[0]!));
  expect(exitButton()).not.toBeNull();
  await keys(container, `oedited${ESC}`);
  await waitFor(() => expect(rows(container).slice(0, 2)).toEqual([name, "edited"]));
  await keys(container, ":wq\r");
  await waitFor(() => expect(exitButton()).toBeNull());
  expect(game.readFile(R1, "/etc/hostname")).toBe(`${name}\nedited\n`);
  await waitFor(() => expect(rows(container).slice(-2)).toEqual([`${p} vi /etc/hostname`, p]));
  expect(rows(container)[0]).toBe('NetOS workstation. Type "help" for commands.');
  expect(document.activeElement).toBe(textarea(container));
  await type(container, "cat /etc/hostname\r");
  await waitFor(() => expect(rows(container).slice(-3)).toEqual([name, "edited", p]));
});

test("Save from the unsaved-changes check leaves the editor saved, not Modified", async () => {
  const { container, game } = setup();
  await open(container, "vim /etc/bird/new.conf");
  await keys(container, `ifilter x;${ESC}`);
  expect(unsavedFiles()).toEqual([`${R1}:/etc/bird/new.conf`]);
  expect(await act(() => [...openEditors][0]!.save())).toBeNull();
  expect(game.readFile(R1, "/etc/bird/new.conf")).toBe("filter x;\n");
  expect(unsavedFiles()).toEqual([]);
  await keys(container, ":q\r");
  await waitFor(() => expect(exitButton()).toBeNull());
});

test(":q with changes stays in vim with E37; a new file is [New]", async () => {
  const { container, game } = setup();
  await open(container, "vim /etc/bird/new.conf");
  await waitFor(() => expect(rows(container).at(-1)).toMatch(/^"\/etc\/bird\/new.conf" \[New\]/));
  await keys(container, `ifilter x;${ESC}:q\r`);
  await waitFor(() => expect(rows(container).at(-1)).toStartWith("E37: No write since last change (add ! to override)"));
  expect(unsavedFiles()).toEqual([`${R1}:/etc/bird/new.conf`]);
  await keys(container, ":q!\r");
  await waitFor(() => expect(exitButton()).toBeNull());
  expect(unsavedFiles()).toEqual([]);
  expect(game.readFile(R1, "/etc/bird/new.conf")).toBeNull();
});

test("nano and editor run nano in the terminal", async () => {
  const { container } = setup();
  await open(container, "nano /etc/hostname");
  await waitFor(() => expect(rows(container)[0]).toContain("GNU nano"));
  await keys(container, "\x18");
  await waitFor(() => expect(exitButton()).toBeNull());
  await type(container, "editor /etc/hostname\r");
  await waitFor(() => expect(rows(container)[0]).toContain("GNU nano"));
});

test("Exit editor: straight out without changes; with changes it asks to save, exit without saving or cancel", async () => {
  const { container, game } = setup();
  const before = game.readFile(R1, "/etc/hostname");
  await open(container, "vi /etc/hostname");
  await act(async () => fireEvent.click(exitButton()!));
  await waitFor(() => expect(exitButton()).toBeNull());
  expect(ui().queryByRole("alertdialog")).toBeNull();

  await type(container, "vi /etc/hostname\r");
  await waitFor(() => expect(exitButton()).not.toBeNull());
  await keys(container, `Oone${ESC}`);
  await act(async () => fireEvent.click(exitButton()!));
  let box = ui().getByRole("alertdialog", { name: "Exit editor" });
  expect(box.textContent).toContain("Save changes to /etc/hostname?");
  expect(within(box).getAllByRole("button").map((b) => b.textContent)).toEqual(["", "Save and exit", "Exit without saving", "Cancel"]);
  await act(async () => fireEvent.click(within(box).getByRole("button", { name: "Cancel" })));
  expect(ui().queryByRole("alertdialog")).toBeNull();
  expect(exitButton()).not.toBeNull();
  expect(document.activeElement).toBe(textarea(container));

  await act(async () => fireEvent.click(exitButton()!));
  box = ui().getByRole("alertdialog", { name: "Exit editor" });
  await act(async () => fireEvent.click(within(box).getByRole("button", { name: "Exit without saving" })));
  await waitFor(() => expect(exitButton()).toBeNull());
  expect(game.readFile(R1, "/etc/hostname")).toBe(before);

  await type(container, "vi /etc/hostname\r");
  await waitFor(() => expect(exitButton()).not.toBeNull());
  await keys(container, `Otwo${ESC}`);
  await act(async () => fireEvent.click(exitButton()!));
  box = ui().getByRole("alertdialog", { name: "Exit editor" });
  await act(async () => fireEvent.click(within(box).getByRole("button", { name: "Save and exit" })));
  await waitFor(() => expect(exitButton()).toBeNull());
  expect(game.readFile(R1, "/etc/hostname")).toBe(`two\n${before}`);
  await waitFor(() => expect(rows(container).at(-1)).toBe(`root@${short(R1)}:~#`));
});

test("Exit editor on a read-only file exits without asking", async () => {
  const { container } = setup();
  await open(container, "vi /var/log/bird.log");
  await keys(container, "x");
  await waitFor(() => expect(rows(container).at(-1)).toStartWith("W10: Warning: Changing a readonly file"));
  expect(unsavedFiles()).toEqual([]);
  await act(async () => fireEvent.click(exitButton()!));
  await waitFor(() => expect(exitButton()).toBeNull());
  expect(ui().queryByRole("alertdialog")).toBeNull();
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
  await act(async () => fireEvent.click(ui().getByLabelText(`Close ${host(R1)}`)));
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

test("save-as and insert work on the device's files, relative to the shell's directory", async () => {
  const { container, game } = setup();
  const name = game.readFile(R1, "/etc/hostname")!;
  await open(container, "cd /etc; nano hostname");
  await waitFor(() => expect(rows(container)[0]).toContain("GNU nano"));
  await keys(container, `\x0f${"\x7f".repeat(8)}copy\r`);
  await keys(container, "y");
  await waitFor(() => expect(game.readFile(R1, "/etc/copy")).toBe(name));
  await waitFor(() => expect(rows(container)[0]).toContain("copy"));
  await keys(container, "\x12/etc/hostname\r");
  await keys(container, "\x13");
  await waitFor(() => expect(game.readFile(R1, "/etc/copy")).toBe(name + name));
});

test("a save in one tab marks the file changed in another tab's editor", async () => {
  const { container, game } = setup();
  await open(container, "vi /etc/hostname");
  fireEvent.click(ui().getByLabelText("New tab"));
  await type(container, `ssh ${R1}\rnano /etc/hostname\r`);
  await waitFor(() => expect(rows(container)[0]).toContain("GNU nano"));
  await keys(container, "x\x13");
  await waitFor(() => expect(game.readFile(R1, "/etc/hostname")).toStartWith("x"));
  await act(async () => fireEvent.click(ui().getAllByRole("tab")[0]!));
  await keys(container, ":w\r");
  await waitFor(() => expect(rows(container).slice(-2)).toEqual(["WARNING: The file has been changed since reading it!!!", "Do you really want to write to it (y/n)?"]));
  await keys(container, "n");
  expect(game.readFile(R1, "/etc/hostname")).toStartWith("x");
});

test("a tab retitled while the unsaved-changes dialog is open keeps its new title after another tab closes", async () => {
  const { container } = setup();
  await open(container, "vi /etc/hostname");
  await keys(container, `Oone${ESC}`);
  fireEvent.click(ui().getByLabelText("New tab"));
  await act(async () => fireEvent.click(ui().getByLabelText(`Close ${host(R1)}`)));
  const box = ui().getByRole("alertdialog", { name: "Unsaved changes" });
  // Raw input: an Enter keydown would reach the dialog's default button.
  await keys(container, `ssh ${host(R1)}\r`);
  await waitFor(() => expect(ui().getAllByRole("tab").map((t) => t.textContent)).toEqual([host(R1), host(R1)]));
  await act(async () => fireEvent.click(within(box).getByRole("button", { name: "Discard" })));
  await waitFor(() => expect(ui().getAllByRole("tab").map((t) => t.textContent)).toEqual([host(R1)]));
});

test("closing a tab with unsaved changes asks: Cancel keeps it, Save writes first, Discard closes without saving", async () => {
  const { container, game } = setup();
  const before = game.readFile(R1, "/etc/hostname");
  await open(container, "vi /etc/hostname");
  await keys(container, `Oone${ESC}`);
  fireEvent.click(ui().getByLabelText("New tab"));
  const closeDevice = () => act(async () => fireEvent.click(ui().getByLabelText(`Close ${host(R1)}`)));
  await closeDevice();
  let box = ui().getByRole("alertdialog", { name: "Unsaved changes" });
  expect([...box.querySelectorAll("li")].map((li) => li.textContent)).toEqual([`${host(R1)}:/etc/hostname`]);
  expect(within(box).getAllByRole("button").map((b) => b.textContent)).toEqual(["", "Save", "Discard", "Cancel"]);
  await act(async () => fireEvent.click(within(box).getByRole("button", { name: "Cancel" })));
  expect(ui().getAllByRole("tab")).toHaveLength(2);
  await closeDevice();
  box = ui().getByRole("alertdialog", { name: "Unsaved changes" });
  await act(async () => fireEvent.click(within(box).getByRole("button", { name: "Save" })));
  await waitFor(() => expect(ui().getAllByRole("tab")).toHaveLength(1));
  expect(game.readFile(R1, "/etc/hostname")).toBe(`one\n${before}`);
  await type(container, `ssh ${R1}\rvi /etc/hostname\r`);
  await waitFor(() => expect(exitButton()).not.toBeNull());
  await keys(container, `Otwo${ESC}`);
  fireEvent.click(ui().getByLabelText("New tab"));
  await closeDevice();
  await act(async () => fireEvent.click(within(ui().getByRole("alertdialog", { name: "Unsaved changes" })).getByRole("button", { name: "Discard" })));
  await waitFor(() => expect(ui().getAllByRole("tab")).toHaveLength(1));
  expect(game.readFile(R1, "/etc/hostname")).toBe(`one\n${before}`);
});
