import "../../test/dom.ts";
import { afterEach, expect, test } from "bun:test";
import { getChunks } from "@codemirror/merge";
import { EditorView, runScopeHandlers } from "@codemirror/view";
import { getCM, Vim } from "@replit/codemirror-vim";
import { act, cleanup, fireEvent, render, waitFor, within } from "@testing-library/react";
import { directClient, host, R1, testGame } from "../../test/util.ts";
import { Editor, editorView } from "./Editor.tsx";
import { languageFor } from "./languages.ts";

afterEach(cleanup);
const ui = () => within(document.body);
/** r1's /etc/hostname line in a new game. */
const H = host(R1);

/** Vim's state on `view`; getCM's type allows null, but it is set while vim mode is on. */
const vimOf = (view: EditorView) => getCM(view) as Parameters<typeof Vim.handleEx>[0];

/** Opens `path` on r1 of a new game, after writing `files` to the device. Vim mode is on unless `vim` is false. */
async function open(path: string, { readOnly = false, files = {}, vim = true }: { readOnly?: boolean; files?: Record<string, string>; vim?: boolean } = {}) {
  const game = testGame();
  for (const [p, text] of Object.entries(files)) game.writeFile(R1, p, text);
  const client = directClient(game);
  let closed = 0;
  const r = render(<Editor client={client} devId={R1} path={path} readOnly={readOnly} fontSize={16} vim={vim} onClose={() => closed++} />);
  const view = await waitFor(() => {
    const v = editorView(r.container);
    if (!v) throw new Error("editor not ready");
    return v;
  });
  // happy-dom fires selectionchange synchronously while a focused view writes its DOM selection; unfocused, it does not.
  view.contentDOM.blur();
  const edit = (insert: string) => act(() => view.dispatch({ changes: { from: view.state.doc.length, insert } }));
  const text = (cls: string) => r.container.querySelector(`.${cls}`)?.textContent ?? null;
  return { ...r, game, client, view, edit, text, closed: () => closed };
}

const status = () => ui().getByRole("status").textContent;
const button = (name: string) => ui().getByRole("button", { name });

test("opens the file with its language and the settings font size, in vim mode, with a status line", async () => {
  const { view, container, text } = await open("/etc/bird/bird.conf");
  const file = testGame().readFile(R1, "/etc/bird/bird.conf")!;
  // vim shows the file's lines: no empty line after the final newline, and the status counts the same.
  expect(view.state.doc.toString()).toBe(file.replace(/\n$/, ""));
  expect(container.querySelector<HTMLElement>(".vi")!.style.fontSize).toBe("16px");
  expect(status()).toBe(`"/etc/bird/bird.conf" ${file.split("\n").length - 1}L, ${file.length}B`);
  expect(text("vi-file")).toBe('"/etc/bird/bird.conf"');
  expect(text("vi-flags")).toBe("BIRD");
  expect(getCM(view)).not.toBeNull();
  expect(text("vi-mode")).toBe("NORMAL");
  expect(text("vi-hints")).toContain(":wq or ZZ save and quit");
  expect(button("Vim").getAttribute("aria-pressed")).toBe("true");
  // A missing file opens empty and is reported as new.
  cleanup();
  const fresh = await open("/etc/systemd/network/20-eth2.network");
  expect(fresh.view.state.doc.toString()).toBe("");
  expect(status()).toBe('"/etc/systemd/network/20-eth2.network" [New]');
});

test("line and byte counts match vim: a final newline is no extra line, a missing one is [noeol] and added on save", async () => {
  const six = "1\n2\n3\n4\n5\n6\n";
  let r = await open("/etc/six", { files: { "/etc/six": six } });
  expect(r.view.state.doc.lines).toBe(6);
  expect(status()).toBe('"/etc/six" 6L, 12B');
  await act(async () => Vim.handleEx(vimOf(r.view), "w"));
  await waitFor(() => expect(status()).toBe('"/etc/six" 6L, 12B written'));
  expect(r.game.readFile(R1, "/etc/six")).toBe(six);
  cleanup();
  r = await open("/etc/noeol", { files: { "/etc/noeol": "a\nb" } });
  expect(status()).toBe('"/etc/noeol" [noeol] 2L, 3B');
  await act(async () => Vim.handleEx(vimOf(r.view), "w"));
  await waitFor(() => expect(r.game.readFile(R1, "/etc/noeol")).toBe("a\nb\n"));
  expect(status()).toBe('"/etc/noeol" 2L, 4B written');
  cleanup();
  r = await open("/etc/empty", { files: { "/etc/empty": "" } });
  expect(status()).toBe('"/etc/empty" 0L, 0B');
  await act(async () => Vim.handleEx(vimOf(r.view), "w"));
  await waitFor(() => expect(status()).toBe('"/etc/empty" 0L, 0B written'));
  expect(r.game.readFile(R1, "/etc/empty")).toBe("");
});

test("Save button and Ctrl/Cmd-S write back through RPC", async () => {
  const { view, game, client, edit, text } = await open("/etc/hostname", { vim: false });
  await edit("\nextra");
  expect(text("vi-flags")).toBe("Text · modified");
  await act(async () => fireEvent.click(button("Save")));
  await waitFor(() => expect(game.readFile(R1, "/etc/hostname")).toBe(`${H}\nextra\n`));
  expect(text("vi-flags")).toBe("Text");
  expect(status()).toBe(`"/etc/hostname" 2L, ${H.length + 7}B written`);
  await edit("\nmore");
  for (const mod of [{ ctrlKey: true }, { metaKey: true }]) {
    await act(async () => {
      expect(runScopeHandlers(view, new KeyboardEvent("keydown", { key: "s", ...mod }), "editor")).toBe(true);
    });
  }
  await waitFor(() => expect(game.readFile(R1, "/etc/hostname")).toBe(`${H}\nextra\nmore\n`));
  expect(client.calls.filter((c) => c.method === "writeFile").length).toBeGreaterThanOrEqual(2);
});

test("vim: :w saves, :q refuses with unsaved changes, :wq saves and quits, :q! quits without saving", async () => {
  const { view, game, edit, closed } = await open("/etc/hostname");
  const cm = vimOf(view);
  await edit("\nvim");
  await act(async () => Vim.handleEx(cm, "w"));
  await waitFor(() => expect(game.readFile(R1, "/etc/hostname")).toBe(`${H}\nvim\n`));
  await edit("\nx");
  await act(async () => Vim.handleEx(cm, "q"));
  expect(status()).toBe("E37: No write since last change (add ! to override)");
  expect(closed()).toBe(0);
  await act(async () => Vim.handleEx(cm, "wq"));
  await waitFor(() => expect(closed()).toBe(1));
  expect(game.readFile(R1, "/etc/hostname")).toBe(`${H}\nvim\nx\n`);
  await edit("y");
  await act(async () => Vim.handleEx(cm, "q!"));
  expect(closed()).toBe(2);
  expect(game.readFile(R1, "/etc/hostname")).toBe(`${H}\nvim\nx\n`);
});

test("vim: ZZ saves only a modified file and quits, ZQ quits without saving; the mode shows in the status line", async () => {
  const { view, game, edit, text, closed } = await open("/etc/hostname");
  const cm = vimOf(view);
  await act(async () => void Vim.handleKey(cm, "i", "test"));
  expect(text("vi-mode")).toBe("INSERT");
  await act(async () => void Vim.handleKey(cm, "<Esc>", "test"));
  expect(text("vi-mode")).toBe("NORMAL");
  await act(async () => void Vim.handleKey(cm, "V", "test"));
  expect(text("vi-mode")).toBe("VISUAL LINE");
  await act(async () => void Vim.handleKey(cm, "<Esc>", "test"));
  await act(async () => ["Z", "Z"].forEach((k) => Vim.handleKey(cm, k, "test")));
  await waitFor(() => expect(closed()).toBe(1));
  expect(game.readFile(R1, "/etc/hostname")).toBe(`${H}\n`);
  await edit("\nzz");
  await act(async () => ["Z", "Z"].forEach((k) => Vim.handleKey(cm, k, "test")));
  await waitFor(() => expect(closed()).toBe(2));
  expect(game.readFile(R1, "/etc/hostname")).toBe(`${H}\nzz\n`);
  await edit("\nzq");
  await act(async () => ["Z", "Q"].forEach((k) => Vim.handleKey(cm, k, "test")));
  expect(closed()).toBe(3);
  expect(game.readFile(R1, "/etc/hostname")).toBe(`${H}\nzz\n`);
});

test("the Vim button turns vim mode off and on; the hints follow", async () => {
  const { view, text } = await open("/etc/hostname");
  await act(async () => fireEvent.click(button("Vim")));
  expect(getCM(view)).toBeNull();
  expect(text("vi-mode")).toBeNull();
  expect(text("vi-hints")).toBe("Ctrl+S save · Ctrl+Q quit");
  await act(async () => fireEvent.click(button("Vim")));
  expect(getCM(view)).not.toBeNull();
  expect(text("vi-mode")).toBe("NORMAL");
});

test("Ctrl-Q quits at once when saved; with changes it asks: Esc stays, n quits, y saves and quits", async () => {
  const ctrlQ = (view: EditorView) => act(async () => void runScopeHandlers(view, new KeyboardEvent("keydown", { key: "q", ctrlKey: true }), "editor"));
  const press = (view: EditorView, key: string) => act(async () => void fireEvent.keyDown(view.contentDOM, { key }));
  const { view, game, edit, closed } = await open("/etc/hostname", { vim: false });
  await ctrlQ(view);
  expect(closed()).toBe(1);
  await edit("\nnew");
  await ctrlQ(view);
  expect(closed()).toBe(1);
  expect(status()).toBe("Save changes to /etc/hostname? y: save and quitn: quit without savingEsc: keep editing");
  await press(view, "x");
  expect(view.state.doc.toString()).toBe(`${H}\nnew`);
  await press(view, "Escape");
  expect(status()).toBe("");
  expect(closed()).toBe(1);
  await act(async () => fireEvent.click(button("Quit")));
  await press(view, "n");
  expect(closed()).toBe(2);
  expect(game.readFile(R1, "/etc/hostname")).toBe(`${H}\n`);
  await ctrlQ(view);
  await press(view, "y");
  await waitFor(() => expect(closed()).toBe(3));
  expect(game.readFile(R1, "/etc/hostname")).toBe(`${H}\nnew\n`);
});

test("diff vs saved shows changed chunks until saved; :diff toggles it too", async () => {
  const { view, edit } = await open("/etc/bird/bird.conf");
  await act(async () => fireEvent.click(button("Diff")));
  expect(button("Diff").getAttribute("aria-pressed")).toBe("true");
  expect(getChunks(view.state)?.chunks.length).toBe(0);
  await edit("\nprotocol static {}");
  expect(getChunks(view.state)?.chunks.length).toBe(1);
  await act(async () => fireEvent.click(button("Save")));
  await waitFor(() => expect(getChunks(view.state)?.chunks.length).toBe(0));
  await act(async () => Vim.handleEx(vimOf(view), "diff"));
  expect(getChunks(view.state)).toBeNull();
  await act(async () => Vim.handleEx(vimOf(view), "diff"));
  expect(getChunks(view.state)?.chunks.length).toBe(0);
});

test("read-only files cannot be edited or saved; ZZ still quits", async () => {
  const { view, game, text, closed } = await open("/var/log/bird.log", { readOnly: true });
  expect(view.state.readOnly).toBe(true);
  expect(status()).toBe('"/var/log/bird.log" [readonly] 1L, 15B');
  expect(text("vi-flags")).toBe("Text · read-only");
  expect((button("Save") as HTMLButtonElement).disabled).toBe(true);
  await act(async () => void runScopeHandlers(view, new KeyboardEvent("keydown", { key: "s", ctrlKey: true }), "editor"));
  expect(status()).toBe('"/var/log/bird.log" is read-only');
  await act(async () => Vim.handleEx(vimOf(view), "wq"));
  expect(closed()).toBe(0);
  expect(game.readFile(R1, "/var/log/bird.log")).toBe("<INFO> Started\n");
  await act(async () => ["Z", "Z"].forEach((k) => Vim.handleKey(vimOf(view), k, "test")));
  await waitFor(() => expect(closed()).toBe(1));
});

test("languages by path, with highlighted BIRD and networkd tokens", async () => {
  expect(languageFor("/etc/bird/bird.conf")?.name).toBe("BIRD");
  expect(languageFor("/etc/systemd/network/10-eth1.network")?.name).toBe("networkd");
  expect(languageFor("/etc/hostname")).toBeNull();
  const { container } = await open("/etc/bird/bird.conf", { files: { "/etc/bird/bird.conf": "# upstream A\nprotocol bgp a {\n  neighbor 198.51.100.0 as 64600;\n}\n" } });
  const tokens = (text: string) => [...container.querySelectorAll(".cm-line span")].filter((s) => s.textContent === text).map((s) => s.className);
  // The highlight style gives each token class its own generated class.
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
  await waitFor(() => expect(editorView(r.container)?.state.doc.toString()).toBe(text.replace(/\n$/, "")));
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
    const { view } = await open(path, { files: { [path]: "" }, vim: false });
    const text = path.endsWith(".conf") ? 'protocol static s4 {\nipv4;\nroute 203.0.113.0/24 blackhole;\n}\nfilter f { if net ~ [ 10.0.0.0/8+ ] then accept; }\n' : "[Match]\nName=eth1\n";
    await act(async () => typeInto(view, text));
    expect(view.state.doc.toString()).toBe(text);
    cleanup();
  }
});

const key = (view: EditorView, key: string, shiftKey = false) => runScopeHandlers(view, new KeyboardEvent("keydown", { key, shiftKey }), "editor");

test("Tab inserts a two-space indent at the cursor, Shift-Tab removes it, a selection indents every line", async () => {
  const { view } = await open("/etc/bird/bird.conf", { files: { "/etc/bird/bird.conf": "protocol static {\nipv4;\nroute 203.0.113.0/24 blackhole;\n}\n" }, vim: false });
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
  expect(view.state.doc.toString()).toBe("protocol static {\n  i pv4;\n  route 203.0.113.0/24 blackhole;\n}");
  await act(async () => void key(view, "Tab", true));
  expect(view.state.doc.toString()).toBe("protocol static {\ni pv4;\nroute 203.0.113.0/24 blackhole;\n}");
});

test("Tab indents in vim insert mode; read-only files leave Tab to focus navigation", async () => {
  const { view } = await open("/etc/hostname", { files: { "/etc/hostname": `${R1}\n` } });
  await act(async () => {
    Vim.handleKey(vimOf(view), "I", "test");
    expect(key(view, "Tab")).toBe(true);
  });
  expect(view.state.doc.toString()).toBe(`  ${R1}`);
  cleanup();
  const ro = await open("/var/log/bird.log", { readOnly: true, vim: false });
  expect(key(ro.view, "Tab")).toBe(false);
});

test("Esc then Tab leaves the editor to focus navigation instead of indenting", async () => {
  const { view } = await open("/etc/hostname", { files: { "/etc/hostname": `${R1}\n` }, vim: false });
  const tab = () => fireEvent.keyDown(view.contentDOM, { key: "Tab", keyCode: 9 });
  await act(async () => void tab());
  expect(view.state.doc.toString()).toBe(`  ${R1}`);
  await act(async () => {
    fireEvent.keyDown(view.contentDOM, { key: "Escape", keyCode: 27 });
    tab();
  });
  expect(view.state.doc.toString()).toBe(`  ${R1}`);
});
