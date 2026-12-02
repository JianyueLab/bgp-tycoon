import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, mock, test } from "bun:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { render, type ComponentChild } from "preact";
import { act } from "preact/test-utils";
import type { Difficulty } from "@bgp-tycoon/engine";
import { bindKeys } from "../../../keys.ts";
import type { FromWorker, ToWorker } from "../../protocol.ts";
import { AUTOSAVE_ID, memoryStore } from "../../save/idb.ts";
import { connect, drafts, loadGame, newGame, query, selectedRouter, snapshot, startAutosave, view, type WorkerLike } from "../../store.ts";
import { createHandler } from "../../worker/handler.ts";
import { ConfigEditor } from "./ConfigEditor.tsx";
import { highlight } from "./highlight.ts";
import { Terminal } from "./Terminal.tsx";

beforeAll(() => GlobalRegistrator.register());
afterAll(() => GlobalRegistrator.unregister());

/** A worker running the real handler in-process. */
function fakeWorker(): WorkerLike {
  const w: WorkerLike = { onmessage: null, postMessage: (m: ToWorker) => handler.onMessage(m) };
  const handler = createHandler((m: FromWorker) => w.onmessage?.({ data: m } as MessageEvent<FromWorker>));
  return w;
}

let root: HTMLElement;

function start(difficulty: Difficulty): number {
  connect(fakeWorker());
  newGame("v2-editor", difficulty);
  const id = view.value!.assets.routers[0]!.id;
  selectedRouter.value = id;
  return id;
}

/** Lets queued worker answers and effects settle. */
async function settle(): Promise<void> {
  for (let i = 0; i < 5; i++) await act(async () => void (await Promise.resolve()));
}

async function mount(node: ComponentChild): Promise<void> {
  await act(() => render(node, root));
  await settle();
}

function button(label: string): HTMLButtonElement {
  const b = [...root.querySelectorAll("button")].find((x) => x.textContent === label);
  if (!b) throw new Error(`no button ${label}`);
  return b;
}

async function click(label: string): Promise<void> {
  await act(() => button(label).click());
  await settle();
}

async function type(el: HTMLTextAreaElement | HTMLInputElement, value: string): Promise<void> {
  el.value = value;
  await act(() => void el.dispatchEvent(new Event("input", { bubbles: true })));
}

async function key(el: Element, k: string, extra: KeyboardEventInit = {}): Promise<KeyboardEvent> {
  const ev = new KeyboardEvent("keydown", { key: k, code: k === " " ? "Space" : k, bubbles: true, cancelable: true, ...extra });
  await act(() => void el.dispatchEvent(ev));
  await settle();
  return ev;
}

beforeEach(() => {
  root = document.createElement("div");
  document.body.append(root);
});
afterEach(() => {
  render(null, root);
  root.remove();
  selectedRouter.value = null;
});

describe("highlight", () => {
  test("classes keywords, strings, numbers/addresses/prefixes and comments; lines join back", () => {
    const text = 'protocol bgp up1 { # transit\n  neighbor 2001:db8::1 as 64500;\n  description "x";\n  import where net ~ [ 10.0.0.0/8{8,24} ];\n} /* a\nb */ eth0';
    const lines = highlight(text);
    expect(lines.map((l) => l.map((t) => t.text).join("")).join("\n")).toBe(text);
    const kinds = (i: number, kind: string) => lines[i]!.filter((t) => t.kind === kind).map((t) => t.text);
    expect(kinds(0, "keyword")).toEqual(["protocol", "bgp"]);
    expect(kinds(0, "comment")).toEqual(["# transit"]);
    expect(kinds(1, "number")).toEqual(["2001:db8::1", "64500"]);
    expect(kinds(2, "string")).toEqual(['"x"']);
    expect(kinds(3, "number")).toEqual(["10.0.0.0/8", "8", "24"]);
    expect(kinds(4, "comment")).toEqual(["/* a"]);
    expect(kinds(5, "comment")).toEqual(["b */"]);
    expect(kinds(5, "number")).toEqual([]);
  });
});

describe("ConfigEditor", () => {
  test("Normal seeds the draft from the engine's draft; Easy from the applied text", async () => {
    const id = start("normal");
    await mount(<ConfigEditor />);
    const info = (await query({ kind: "config", router: id }))!;
    expect(drafts.value[id]).toBe(info.draft);
    expect(root.querySelector("textarea")!.value).toBe(info.draft);

    render(null, root);
    const id2 = start("easy");
    await mount(<ConfigEditor />);
    const info2 = (await query({ kind: "config", router: id2 }))!;
    expect(drafts.value[id2]).toBe(info2.applied);
    expect(root.querySelector("textarea")!.value).toBe(info2.applied);
    expect(root.textContent).not.toContain("(modified)");
  });

  test("editing then Check shows diagnostics with line numbers and gutter markers, without applying", async () => {
    const id = start("normal");
    await mount(<ConfigEditor />);
    const area = root.querySelector("textarea")!;
    const lines = area.value.split("\n");
    await type(area, `${area.value}\nprotocol bgp broken {\n  nonsense here;\n}\n`);
    expect(root.textContent).toContain("(modified)");
    await click("Check");
    const diags = [...root.querySelectorAll(".cfg-diag-error")].map((d) => d.textContent ?? "");
    expect(diags.length).toBeGreaterThan(0);
    const m = /^line (\d+):\d+: error: /.exec(diags[0]!);
    expect(m).not.toBeNull();
    const line = Number(m![1]);
    expect(line).toBeGreaterThan(lines.length);
    expect(root.querySelector(`.cfg-ln-error[data-line="${line}"]`)).not.toBeNull();
    expect(root.querySelector(".cfg-status-error")!.textContent).toMatch(/error/);
    expect(root.querySelectorAll(".cfg-version").length).toBe(0);
    expect(drafts.value[id]).toContain("nonsense here");
  });

  test("Apply success records history; diff vs applied and vs a version; rollback", async () => {
    const id = start("easy");
    await mount(<ConfigEditor />);
    const area = root.querySelector("textarea")!;
    const original = area.value;
    const versions = () => root.querySelectorAll(".cfg-version").length;
    const base = versions();
    await type(area, `${original}\n# first change\n`);
    await click("Apply");
    expect(root.querySelector(".cfg-status-ok")!.textContent).toBe("Applied");
    expect(versions()).toBe(base + 1);
    expect(root.querySelector(".cfg-version span")!.textContent).toBe(`v${base + 1} day 0 Applied`);

    await type(area, `${original}\n# second change\n`);
    await click("Diff vs applied");
    const diffText = () => [...root.querySelectorAll(".cfg-diff-text span")].map((s) => s.textContent);
    expect(diffText()).toContain("-# first change\n");
    expect(diffText()).toContain("+# second change\n");
    await click("Close");

    await click("Apply");
    expect(versions()).toBe(base + 2);
    // Newest first: the second row is the first change.
    await act(() => root.querySelectorAll<HTMLButtonElement>(".cfg-version button")[2]!.click());
    await settle();
    expect(root.textContent).toContain(`Diff vs version ${base + 1}`);
    expect(diffText()).toContain("-# first change\n");
    await click("Close");

    await act(() => root.querySelectorAll<HTMLButtonElement>(".cfg-version button")[3]!.click());
    await settle();
    expect(root.querySelector(".cfg-status-ok")!.textContent).toBe(`Rolled back to version ${base + 1}`);
    expect(versions()).toBe(base + 3);
    expect(drafts.value[id]).toContain("# first change");
    expect(area.value).toContain("# first change");
  });

  test("a failed Apply shows the error and diagnostics", async () => {
    start("easy");
    await mount(<ConfigEditor />);
    const area = root.querySelector("textarea")!;
    await type(area, `${area.value}\nprotocol bgp broken {\n  nonsense here;\n}\n`);
    const before = root.querySelectorAll(".cfg-version").length;
    await click("Apply");
    expect(root.querySelector(".cfg-status-error")!.textContent).toMatch(/error/);
    expect(root.querySelectorAll(".cfg-diag-error").length).toBeGreaterThan(0);
    expect(root.querySelectorAll(".cfg-version").length).toBe(before);
  });

  test("drafts are autosaved with the snapshot and restored on load", async () => {
    const id = start("easy");
    const saves = memoryStore();
    const stop = startAutosave(saves);
    await mount(<ConfigEditor />);
    await type(root.querySelector("textarea")!, "# my draft\n");
    // The next snapshot carries the current drafts.
    snapshot.value = `${snapshot.value!} `;
    await settle();
    stop();
    const rec = (await saves.get(AUTOSAVE_ID))!;
    expect(rec.ui?.drafts?.[id]).toBe("# my draft\n");

    newGame("other", "easy");
    expect(drafts.value).toEqual({});
    loadGame(rec.save.trim(), rec.ui);
    expect(drafts.value[id]).toBe("# my draft\n");
  });

  test("no router selected: a hint", () => {
    render(<ConfigEditor />, root);
    expect(root.textContent).toContain("Select one of your routers");
  });
});

describe("Terminal", () => {
  test("prompt, command round trip, ↑/↓ history and clear", async () => {
    const id = start("easy");
    const hostname = view.value!.assets.routers.find((r) => r.id === id)!.hostname;
    await mount(<Terminal />);
    const input = root.querySelector("input")!;
    expect(root.querySelector(".term-prompt")!.textContent).toBe(`bird@${hostname}>`);

    await type(input, "show protocols");
    await key(input, "Enter");
    expect(root.querySelector(".term-cmd")!.textContent).toBe(`bird@${hostname}> show protocols`);
    // The worker's output, whatever its formatter (the handler still uses the CLI stand-in until integration).
    const direct = await query({ kind: "terminal", router: id, command: "show protocols" });
    expect(root.querySelector(".term-text")!.textContent).toBe(direct!);

    await type(input, "show bogus");
    await key(input, "Enter");
    expect(root.querySelectorAll(".term-entry").length).toBe(2);

    await type(input, "partial");
    await key(input, "ArrowUp");
    expect(input.value).toBe("show bogus");
    await key(input, "ArrowUp");
    expect(input.value).toBe("show protocols");
    await key(input, "ArrowUp");
    expect(input.value).toBe("show protocols");
    await key(input, "ArrowDown");
    expect(input.value).toBe("show bogus");
    await key(input, "ArrowDown");
    expect(input.value).toBe("partial");

    await type(input, "clear");
    await key(input, "Enter");
    expect(root.querySelectorAll(".term-entry").length).toBe(0);
    await key(input, "ArrowUp");
    expect(input.value).toBe("clear");
  });
});

describe("keys while typing", () => {
  test("Space and 1/2/3 typed in the editor or terminal do not reach the game; Tab inserts a tab", async () => {
    start("easy");
    const setSpeed = mock(() => {});
    const unbind = bindKeys(document, { getSpeed: () => 1, setSpeed });
    await mount(
      <>
        <ConfigEditor />
        <Terminal />
      </>,
    );
    const area = root.querySelector("textarea")!;
    const input = root.querySelector<HTMLInputElement>(".term-input")!;
    const outer = mock(() => {});
    document.addEventListener("keydown", outer);
    for (const el of [area, input]) {
      await key(el, " ");
      await key(el, "1", { code: "Digit1" } as KeyboardEventInit);
    }
    expect(setSpeed).not.toHaveBeenCalled();
    expect(outer).not.toHaveBeenCalled();

    area.setSelectionRange(0, 0);
    const before = area.value;
    const ev = await key(area, "Tab");
    expect(ev.defaultPrevented).toBe(true);
    expect(area.value).toBe(`\t${before}`);

    document.removeEventListener("keydown", outer);
    unbind();
  });
});
