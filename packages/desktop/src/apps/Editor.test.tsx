import "../test/dom.ts";
import { afterEach, expect, test } from "bun:test";
import { getChunks } from "@codemirror/merge";
import { EditorView, runScopeHandlers } from "@codemirror/view";
import { getCM, Vim } from "@replit/codemirror-vim";
import { act, cleanup, fireEvent, render, waitFor, within } from "@testing-library/react";
import { directClient, host, R1, testGame } from "../test/util.ts";
import { Editor, editorView } from "./Editor.tsx";
import { languageFor } from "./editor/languages.ts";

afterEach(cleanup);
const ui = () => within(document.body);

/** Opens `path` on r1 of a new game, after writing `files` to the device. */
async function open(path: string, readOnly = false, files: Record<string, string> = {}) {
  const game = testGame();
  for (const [p, text] of Object.entries(files)) game.writeFile(R1, p, text);
  const client = directClient(game);
  let closed = false;
  const r = render(<Editor client={client} devId={R1} path={path} readOnly={readOnly} fontSize={16} onClose={() => (closed = true)} />);
  const view = await waitFor(() => {
    const v = editorView(r.container);
    if (!v) throw new Error("editor not ready");
    return v;
  });
  const edit = (insert: string) => act(() => view.dispatch({ changes: { from: view.state.doc.length, insert } }));
  return { ...r, game, client, view, edit, closed: () => closed };
}

test("opens the file from the device with its language and the settings font size", async () => {
  const { view, container } = await open("/etc/bird/bird.conf");
  expect(view.state.doc.toString()).toBe(testGame().readFile(R1, "/etc/bird/bird.conf")!);
  expect(container.querySelector<HTMLElement>(".editor-host")!.style.fontSize).toBe("16px");
  expect(ui().getByRole("status").textContent).toContain('"/etc/bird/bird.conf" 8L');
  expect(container.querySelector(".editor-flags")!.textContent).toBe("BIRD");
  // A missing file opens empty and is reported as new.
  cleanup();
  const fresh = await open("/etc/systemd/network/20-eth2.network");
  expect(fresh.view.state.doc.toString()).toBe("");
  expect(ui().getByRole("status").textContent).toBe('"/etc/systemd/network/20-eth2.network" [New]');
});

test("Save button and Ctrl/Cmd-S write back through RPC", async () => {
  const { view, game, client, edit, container } = await open("/etc/hostname");
  await edit("extra\n");
  expect(container.querySelector(".editor-flags")!.textContent).toBe("Text · modified");
  await act(async () => fireEvent.click(ui().getByText("Save")));
  await waitFor(() => expect(game.readFile(R1, "/etc/hostname")).toBe(`${host(R1)}\nextra\n`));
  expect(container.querySelector(".editor-flags")!.textContent).toBe("Text");
  expect(ui().getByRole("status").textContent).toBe(`"/etc/hostname" 3L, ${host(R1).length + 7}B written`);
  await edit("more\n");
  for (const mod of [{ ctrlKey: true }, { metaKey: true }]) {
    await act(async () => {
      expect(runScopeHandlers(view, new KeyboardEvent("keydown", { key: "s", ...mod }), "editor")).toBe(true);
    });
  }
  await waitFor(() => expect(game.readFile(R1, "/etc/hostname")).toBe(`${host(R1)}\nextra\nmore\n`));
  expect(client.calls.filter((c) => c.method === "writeFile").length).toBeGreaterThanOrEqual(2);
});

test("vim mode toggles; :w saves and :q refuses with unsaved changes, :wq saves and closes", async () => {
  const { view, game, edit, closed } = await open("/etc/hostname");
  expect(getCM(view)).toBeNull();
  await act(async () => fireEvent.click(ui().getByLabelText("Vim")));
  expect(getCM(view)).not.toBeNull();
  // getCM's type allows a null vim state; once vim mode is on it is set.
  const cm = getCM(view) as Parameters<typeof Vim.handleEx>[0];
  await edit("vim\n");
  await act(async () => Vim.handleEx(cm, "w"));
  await waitFor(() => expect(game.readFile(R1, "/etc/hostname")).toBe(`${host(R1)}\nvim\n`));
  await edit("x");
  await act(async () => Vim.handleEx(cm, "q"));
  expect(ui().getByRole("status").textContent).toBe("E37: No write since last change (add ! to override)");
  expect(closed()).toBe(false);
  await act(async () => Vim.handleEx(cm, "wq"));
  await waitFor(() => expect(closed()).toBe(true));
  expect(game.readFile(R1, "/etc/hostname")).toBe(`${host(R1)}\nvim\nx`);
  await act(async () => fireEvent.click(ui().getByLabelText("Vim")));
  expect(getCM(view)).toBeNull();
});

test("diff vs saved shows changed chunks until saved", async () => {
  const { view, edit } = await open("/etc/bird/bird.conf");
  await act(async () => fireEvent.click(ui().getByLabelText("Diff vs saved")));
  expect(getChunks(view.state)?.chunks.length).toBe(0);
  await edit("protocol static {}\n");
  expect(getChunks(view.state)?.chunks.length).toBe(1);
  await act(async () => fireEvent.click(ui().getByText("Save")));
  await waitFor(() => expect(getChunks(view.state)?.chunks.length).toBe(0));
  await act(async () => fireEvent.click(ui().getByLabelText("Diff vs saved")));
  expect(getChunks(view.state)).toBeNull();
});

test("read-only files cannot be edited or saved", async () => {
  const { view, game } = await open("/var/log/bird.log", true);
  expect(view.state.readOnly).toBe(true);
  expect((ui().getByText("Save") as HTMLButtonElement).disabled).toBe(true);
  await act(async () => void runScopeHandlers(view, new KeyboardEvent("keydown", { key: "s", ctrlKey: true }), "editor"));
  expect(ui().getByRole("status").textContent).toBe('"/var/log/bird.log" is read-only');
  expect(game.readFile(R1, "/var/log/bird.log")).toBe("<INFO> Started\n");
});

test("languages by path, with highlighted BIRD and networkd tokens", async () => {
  expect(languageFor("/etc/bird/bird.conf")?.name).toBe("BIRD");
  expect(languageFor("/etc/systemd/network/10-eth1.network")?.name).toBe("networkd");
  expect(languageFor("/etc/hostname")).toBeNull();
  const { container } = await open("/etc/bird/bird.conf", false, { "/etc/bird/bird.conf": "# upstream A\nprotocol bgp a {\n  neighbor 198.51.100.0 as 64600;\n}\n" });
  const tokens = (text: string) => [...container.querySelectorAll(".cm-line span")].filter((s) => s.textContent === text).map((s) => s.className);
  // basicSetup's default highlight style gives each token class its own generated class.
  const [kw] = tokens("protocol");
  const [comment] = tokens("# upstream A");
  const [addr] = tokens("198.51.100.0");
  expect(kw).toBeTruthy();
  expect(comment).toBeTruthy();
  expect(addr).toBeTruthy();
  expect(new Set([kw, comment, addr]).size).toBe(3);
});

test("vendor-x files in /var/tmp get vendor-x highlighting", async () => {
  expect(languageFor("/var/tmp/r3.set")?.name).toBe("vendor-x");
  expect(languageFor("/var/tmp/notes")?.name).toBe("vendor-x");
  const text = "# r3\nset interfaces xe-0/0/0 unit 0 family inet address 10.0.13.1/31\nset policy-options policy-statement out term 1 then accept\n";
  const client = { readFile: async () => text, writeFile: async () => {} };
  const r = render(<Editor client={client} devId="r3" path="/var/tmp/r3.set" readOnly={false} fontSize={14} onClose={() => {}} />);
  await waitFor(() => expect(editorView(r.container)?.state.doc.toString()).toBe(text));
  const cls = (t: string) => [...r.container.querySelectorAll(".cm-line span")].find((s) => s.textContent === t)?.className;
  const classes = await waitFor(() => {
    const c = ["set", "interfaces", "xe-0/0/0", "10.0.13.1/31", "# r3"].map(cls);
    expect(c.every(Boolean)).toBe(true);
    return c;
  });
  expect(new Set(classes).size).toBe(5);
  expect(cls("accept")).toBe(cls("set"));
});

/**
 * Types `text` the way the browser does: characters go through the input handlers (closeBrackets among them) and
 * newlines through the Enter key binding (insertNewlineAndIndent, which moves an auto-closed `}` to its own line).
 */
function typeInto(view: EditorView, text: string): void {
  // happy-dom fires selectionchange synchronously while a focused view writes its DOM selection; unfocused, it does not.
  view.contentDOM.blur();
  for (const ch of text) {
    if (ch === "\n") {
      expect(runScopeHandlers(view, new KeyboardEvent("keydown", { key: "Enter" }), "editor")).toBe(true);
      continue;
    }
    const { from, to } = view.state.selection.main;
    const insert = () => view.state.update({ changes: { from, to, insert: ch }, selection: { anchor: from + 1 }, userEvent: "input.type" });
    if (!view.state.facet(EditorView.inputHandler).some((h) => h(view, from, to, ch, insert))) view.dispatch(insert());
  }
}

test("brackets are not auto-closed, so hand-typed blocks come out exactly as typed", async () => {
  for (const path of ["/etc/bird/bird.conf", "/etc/systemd/network/10-eth1.network"]) {
    const { view } = await open(path, false, { [path]: "" });
    const text = path.endsWith(".conf") ? 'protocol static s4 {\nipv4;\nroute 203.0.113.0/24 blackhole;\n}\nfilter f { if net ~ [ 10.0.0.0/8+ ] then accept; }\n' : "[Match]\nName=eth1\n";
    await act(async () => typeInto(view, text));
    expect(view.state.doc.toString()).toBe(text);
    cleanup();
  }
});

const key = (view: EditorView, key: string, shiftKey = false) => runScopeHandlers(view, new KeyboardEvent("keydown", { key, shiftKey }), "editor");

test("Tab inserts a two-space indent at the cursor, Shift-Tab removes it, a selection indents every line", async () => {
  const { view } = await open("/etc/bird/bird.conf", false, { "/etc/bird/bird.conf": "protocol static {\nipv4;\nroute 203.0.113.0/24 blackhole;\n}\n" });
  view.contentDOM.blur();
  const line2 = view.state.doc.line(2);
  await act(async () => {
    view.dispatch({ selection: { anchor: line2.from } });
    expect(key(view, "Tab")).toBe(true);
  });
  expect(view.state.doc.line(2).text).toBe("  ipv4;");
  expect(view.state.selection.main.head).toBe(line2.from + 2);
  // Mid-line, Tab pads to the next indent stop at the cursor.
  await act(async () => {
    view.dispatch({ selection: { anchor: line2.from + 3 } });
    expect(key(view, "Tab")).toBe(true);
  });
  expect(view.state.doc.line(2).text).toBe("  i pv4;");
  await act(async () => void key(view, "Tab", true));
  expect(view.state.doc.line(2).text).toBe("i pv4;");
  // A selection over lines 2-3 indents both whole lines.
  await act(async () => {
    view.dispatch({ selection: { anchor: view.state.doc.line(2).from + 1, head: view.state.doc.line(3).from + 2 } });
    expect(key(view, "Tab")).toBe(true);
  });
  expect(view.state.doc.toString()).toBe("protocol static {\n  i pv4;\n  route 203.0.113.0/24 blackhole;\n}\n");
  await act(async () => void key(view, "Tab", true));
  expect(view.state.doc.toString()).toBe("protocol static {\ni pv4;\nroute 203.0.113.0/24 blackhole;\n}\n");
});

test("Tab indents in vim insert mode; read-only files leave Tab to focus navigation", async () => {
  const { view } = await open("/etc/hostname", false, { "/etc/hostname": `${R1}\n` });
  await act(async () => fireEvent.click(ui().getByLabelText("Vim")));
  const cm = getCM(view) as Parameters<typeof Vim.handleKey>[0];
  view.contentDOM.blur();
  await act(async () => {
    Vim.handleKey(cm, "I", "test");
    expect(key(view, "Tab")).toBe(true);
  });
  expect(view.state.doc.toString()).toBe(`  ${R1}\n`);
  cleanup();
  const ro = await open("/var/log/bird.log", true);
  expect(key(ro.view, "Tab")).toBe(false);
});

test("Esc then Tab leaves the editor to focus navigation instead of indenting", async () => {
  const { view } = await open("/etc/hostname", false, { "/etc/hostname": `${R1}\n` });
  view.contentDOM.blur();
  const tab = () => fireEvent.keyDown(view.contentDOM, { key: "Tab", keyCode: 9 });
  await act(async () => void tab());
  expect(view.state.doc.toString()).toBe(`  ${R1}\n`);
  await act(async () => {
    fireEvent.keyDown(view.contentDOM, { key: "Escape", keyCode: 27 });
    tab();
  });
  expect(view.state.doc.toString()).toBe(`  ${R1}\n`);
});
