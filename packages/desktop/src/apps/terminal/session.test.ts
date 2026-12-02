import "../../test/dom.ts";
import { expect, test } from "bun:test";
import { Terminal } from "@xterm/xterm";
import type { Effect } from "../../rpc.ts";
import { createStubGame } from "../../stub-game.ts";
import { cursor, directClient, screen } from "../../test/util.ts";
import { LOCAL_PROMPT, TermSession } from "./session.ts";

function setup(cols = 80) {
  const game = createStubGame();
  const client = directClient(game);
  const term = new Terminal({ cols, rows: 24, convertEol: true });
  term.open(document.body.appendChild(document.createElement("div")));
  const titles: string[] = [];
  const effects: Effect[] = [];
  let exited = false;
  const s = new TermSession(client, () => game.view().devices, "t1", { write: (d) => term.write(d), cols: () => term.cols }, {
    onTitle: (t) => titles.push(t),
    onExit: () => (exited = true),
    onEffect: (e) => effects.push(e),
  });
  s.start();
  return { s, term, client, titles, effects, exited: () => exited };
}

test("local shell: help, unknown commands, ssh errors", async () => {
  const { s, term } = setup();
  await s.input("help\r");
  await s.input("foo\r");
  await s.input("ssh nowhere\r");
  await s.input("ssh\r");
  const lines = await screen(term);
  expect(lines[1]).toBe(`${LOCAL_PROMPT}help`);
  expect(lines).toContain("  ssh <host>   log in to a device");
  expect(lines).toContain("Devices: r1.city1");
  expect(lines).toContain("foo: command not found");
  expect(lines).toContain("ssh: Could not resolve hostname nowhere: Name or service not known");
  expect(lines).toContain("usage: ssh <host>");
  expect(lines.at(-1)).toBe(LOCAL_PROMPT);
});

test("ssh opens a device session with the device prompt; exit returns to the workstation", async () => {
  const { s, term, client, titles } = setup();
  await s.input("ssh r1.city1\r");
  expect((await screen(term)).at(-1)).toBe("root@r1:/# ");
  expect(titles).toEqual(["r1.city1"]);
  await s.input("echo hi\r");
  expect(client.calls.filter((c) => c.method === "shell").map((c) => c.args)).toEqual([
    ["r1", "t1.1", ""],
    ["r1", "t1.1", "echo hi"],
  ]);
  await s.input("exit\r");
  const lines = await screen(term);
  expect(lines.slice(-4)).toEqual(["root@r1:/# exit", "logout", "Connection to r1.city1 closed.", LOCAL_PROMPT]);
  expect(titles).toEqual(["r1.city1", "workstation"]);
  // A new login is a new session.
  await s.input("ssh r1\r");
  expect(client.calls.at(-1)?.args).toEqual(["r1", "t1.2", ""]);
});

test("history: up and down recall lines and restore the draft", async () => {
  const { s, term } = setup();
  await s.input("ssh r1.city1\r");
  await s.input("echo one\r");
  await s.input("echo two\r");
  await s.input("dra");
  await s.input("\x1b[A");
  expect((await screen(term)).at(-1)).toBe("root@r1:/# echo two");
  await s.input("\x1b[A\x1b[A\x1b[A");
  expect((await screen(term)).at(-1)).toBe("root@r1:/# ssh r1.city1");
  await s.input("\x1b[B\x1b[B\x1b[B");
  expect((await screen(term)).at(-1)).toBe("root@r1:/# dra");
  await s.input("\x15\x1b[A\x1b[A\r");
  expect((await screen(term)).slice(-2)).toEqual(["echo one", "root@r1:/# "]);
});

test("tab completion of commands and file paths in a device session", async () => {
  const { s, term, client } = setup();
  await s.input("ss\t");
  expect((await screen(term)).at(-1)).toBe(`${LOCAL_PROMPT}ssh `);
  await s.input("r1\t\r");
  expect((await screen(term)).at(-1)).toBe("root@r1:/# ");
  await s.input("bir\t");
  expect((await screen(term)).at(-1)).toBe("root@r1:/# birdc ");
  await s.input("\x15cat /etc/\t");
  // /etc has bird/, hostname, systemd/: no common prefix, so they are listed and the line is kept.
  const lines = await screen(term);
  expect(lines.slice(-2)).toEqual(["bird/     hostname  systemd/", "root@r1:/# cat /etc/"]);
  await s.input("b\t");
  expect((await screen(term)).at(-1)).toBe("root@r1:/# cat /etc/bird/");
  await s.input("\t");
  expect((await screen(term)).at(-1)).toBe("root@r1:/# cat /etc/bird/bird.conf ");
  expect(client.calls.filter((c) => c.method === "complete").at(-1)?.args).toEqual(["r1", "t1.1", "cat /etc/bird/"]);
});

test("vi produces an openEditor effect; clear and Ctrl-C; local exit closes the tab", async () => {
  const { s, term, effects, exited } = setup();
  await s.input("ssh r1.city1\rvi /etc/bird/bird.conf\r");
  expect(effects).toEqual([{ kind: "openEditor", devId: "r1", path: "/etc/bird/bird.conf", readOnly: false }]);
  await s.input("clear\r");
  expect(await screen(term)).toEqual(["root@r1:/# "]);
  await s.input("half\x03");
  expect(await screen(term)).toEqual(["root@r1:/# half^C", "root@r1:/# "]);
  await s.input("\x04");
  expect((await screen(term)).at(-1)).toBe(LOCAL_PROMPT);
  expect(exited()).toBe(false);
  await s.input("exit\r");
  expect(exited()).toBe(true);
});

test("editing a line that wraps redraws in place", async () => {
  const { s, term } = setup(30);
  await s.input("ssh r1.city1\r");
  const long = "echo abcdefghijklmnopqrstuvwxyz0123456789";
  await s.input(long);
  expect((await screen(term)).slice(-2)).toEqual([`root@r1:/# ${long}`.slice(0, 30), `root@r1:/# ${long}`.slice(30)]);
  await s.input("\x01");
  expect(await cursor(term)).toEqual({ x: 11, y: (await screen(term)).length - 2 });
  await s.input("X");
  const lines = await screen(term);
  expect(lines.slice(-2).join("")).toBe(`root@r1:/# X${long}`);
  await s.input("\r");
  expect((await screen(term)).slice(-3, -1).join("")).toBe(`X${long}`);
});
