import "../../test/dom.ts";
import { expect, test } from "bun:test";
import { Terminal } from "@xterm/xterm";
import { cursor, directClient, host, R1, screen, short, testGame } from "../../test/util.ts";
import { LOCAL_PROMPT, TermSession, type EditRequest } from "./session.ts";

function setup(cols = 80) {
  const game = testGame();
  const client = directClient(game);
  const term = new Terminal({ cols, rows: 24, convertEol: true });
  term.open(document.body.appendChild(document.createElement("div")));
  const titles: string[] = [];
  /** Files the session asked to edit; `done` quits that editor. `edited` resolves with the first. */
  const edits: { file: EditRequest; done: () => void }[] = [];
  const edited = Promise.withResolvers<{ file: EditRequest; done: () => void }>();
  let exited = false;
  const s = new TermSession(client, () => game.view().devices, "t1", { write: (d) => term.write(d), cols: () => term.cols, rows: () => term.rows }, {
    onTitle: (t) => titles.push(t),
    onExit: () => (exited = true),
    onEdit: (file) => {
      const { promise, resolve } = Promise.withResolvers<void>();
      edits.push({ file, done: resolve });
      edited.resolve({ file, done: resolve });
      return promise;
    },
  });
  s.start();
  return { s, term, game, client, titles, edits, edited: edited.promise, exited: () => exited };
}

const P = `root@${short(R1)}:~# `;
const last = async (term: Terminal) => (await screen(term)).at(-1);

test("man opens the pager on the alternate screen; space, b, / and n move; q returns to the prompt", async () => {
  const { s, term, edits } = setup();
  await s.input(`ssh ${R1}\r`);
  await s.input("man bird-filters\r");
  let lines = await screen(term);
  expect(term.buffer.active.type).toBe("alternate");
  const title = lines[0]!;
  expect(title).toBe("BIRD FILTERS, FUNCTIONS AND CONSTANTS");
  // The status line is cut at the terminal width.
  expect(lines[23]).toMatch(/^BIRD filters, functions and constants lines 1-23\/\d+ — space next, b back/);
  await s.input(" ");
  expect((await screen(term))[23]).toMatch(/ lines 24-46\//);
  await s.input("b");
  expect((await screen(term))[0]).toBe(title);
  await s.input("/community");
  expect((await screen(term))[23]).toBe("/community");
  await s.input("\r");
  lines = await screen(term);
  expect(lines[0]).toMatch(/bgp_(large_)?community/);
  const range = (status: string) => / lines (\d+-\d+)\//.exec(status)?.[1];
  const found = range(lines[23]!);
  expect(found).not.toBe("1-23");
  await s.input("n");
  lines = await screen(term);
  expect(lines[0]).toMatch(/bgp_(large_)?community/);
  const next = range(lines[23]!);
  expect(next).not.toBe(found);
  await s.input("/no such words here\r");
  const status = (await screen(term))[23]!;
  expect(status).toStartWith("Pattern not found — ");
  expect(range(status)).toBe(next);
  await s.input("q");
  lines = await screen(term);
  expect(term.buffer.active.type).toBe("normal");
  expect(lines.slice(-2)).toEqual([`root@${short(R1)}:~# man bird-filters`, `root@${short(R1)}:~# `]);
  expect(edits).toEqual([]);
  // Keys go back to the shell.
  await s.input("pwd\r");
  expect((await screen(term)).slice(-2)).toEqual(["/root", `root@${short(R1)}:~# `]);
});

test("local shell: help, unknown commands, ssh errors", async () => {
  const { s, term } = setup();
  await s.input("help\r");
  await s.input("foo\r");
  await s.input("ssh nowhere\r");
  await s.input("ssh\r");
  const lines = await screen(term);
  expect(lines[1]).toBe(`${LOCAL_PROMPT}help`);
  expect(lines).toContain("  ssh <host>   log in to a device");
  expect(lines).toContain(`Devices: ${host(R1)}`);
  expect(lines).toContain("foo: command not found");
  expect(lines).toContain("ssh: Could not resolve hostname nowhere: Name or service not known");
  expect(lines).toContain("usage: ssh <host>");
  expect(lines.at(-1)).toBe(LOCAL_PROMPT);
});

test("ssh opens a device session with the device prompt; exit returns to the workstation", async () => {
  const { s, term, client, titles } = setup();
  await s.input(`ssh ${host(R1)}\r`);
  expect((await screen(term)).at(-1)).toBe(`root@${short(R1)}:~# `);
  expect(titles).toEqual([host(R1)]);
  await s.input("echo hi\r");
  expect(client.calls.filter((c) => c.method === "shell").map((c) => c.args)).toEqual([
    [R1, "t1.1", ""],
    [R1, "t1.1", "echo hi"],
  ]);
  await s.input("exit\r");
  const lines = await screen(term);
  expect(lines.slice(-4)).toEqual([`root@${short(R1)}:~# exit`, "logout", `Connection to ${host(R1)} closed.`, LOCAL_PROMPT]);
  expect(titles).toEqual([host(R1), "workstation"]);
  // A new login is a new session.
  await s.input(`ssh ${R1}\r`);
  expect(client.calls.at(-1)?.args).toEqual([R1, "t1.2", ""]);
});

test("history is kept per host: the workstation's and each device's, mirrored from the device", async () => {
  const { s, term } = setup();
  await s.input("help\r");
  await s.input(`ssh ${host(R1)}\r`);
  await s.input("echo one\r");
  await s.input("echo two\r");
  await s.input("dra\x1b[A");
  expect(await last(term)).toBe(`${P}echo two`);
  await s.input("\x1b[A\x1b[A\x1b[A");
  // The device's history holds only lines run on it.
  expect(await last(term)).toBe(`${P}echo one`);
  await s.input("\x1b[B\x1b[B");
  expect(await last(term)).toBe(`${P}dra`);
  // The device stores the expanded line, and so does the terminal.
  await s.input("\x15!!\r");
  expect((await screen(term)).slice(-3)).toEqual(["echo two", "two", P]);
  await s.input("\x1b[A");
  expect(await last(term)).toBe(`${P}echo two`);
  await s.input("\x15history -c\r");
  await s.input("\x1b[A");
  expect(await last(term)).toBe(P);
  await s.input("exit\r");
  await s.input("\x1b[A");
  expect(await last(term)).toBe(`${LOCAL_PROMPT}ssh ${host(R1)}`);
  // A new login sees the device's history again.
  await s.input(`\x15ssh ${host(R1)}\r`);
  await s.input("\x1b[A");
  expect(await last(term)).toBe(`${P}exit`);
});

test("two tabs on one device share its history: a line run in one is the other's Up, and history -c clears both", async () => {
  const { s, term, game, client } = setup();
  const term2 = new Terminal({ cols: 80, rows: 24, convertEol: true });
  term2.open(document.body.appendChild(document.createElement("div")));
  const noop = () => {};
  const io2 = { write: (d: string) => term2.write(d), cols: () => 80, rows: () => 24 };
  const s2 = new TermSession(client, () => game.view().devices, "t2", io2, { onTitle: noop, onExit: noop, onEdit: async () => {} });
  s2.start();
  await s.input(`ssh ${host(R1)}\r`);
  await s2.input(`ssh ${host(R1)}\r`);
  await s.input("echo fromtab1\r");
  await s2.input("echo fromtab2\r");
  await s2.input("\x1b[A\x1b[A");
  expect(await last(term2)).toBe(`${P}echo fromtab1`);
  await s2.input("\x15history -c\r");
  await s.input("pwd\r");
  await s.input("\x1b[A\x1b[A");
  expect(await last(term)).toBe(`${P}pwd`);
});

test("Ctrl+R searches the host's history backwards; again goes older; Ctrl+G restores, Esc keeps, Enter runs", async () => {
  const { s, term } = setup();
  await s.input(`ssh ${host(R1)}\r`);
  await s.input("echo alpha\r");
  await s.input("echo beta\r");
  await s.input("echo alps\r");
  await s.input("draft\x12al");
  expect(await last(term)).toBe("(reverse-i-search)`al': echo alps");
  await s.input("\x12");
  expect(await last(term)).toBe("(reverse-i-search)`al': echo alpha");
  await s.input("\x12");
  expect(await last(term)).toBe("(failed reverse-i-search)`al': echo alpha");
  await s.input("\x07");
  expect(await last(term)).toBe(`${P}draft`);
  await s.input("\x15\x12bet");
  await s.input("\x1b");
  expect(await last(term)).toBe(`${P}echo beta`);
  await s.input("\x05\x15\x12alps\r");
  expect((await screen(term)).slice(-2)).toEqual(["alps", P]);
});

test("Ctrl+U, Ctrl+K, Alt+Backspace and Alt+D fill one kill buffer that Ctrl+Y inserts; Alt+. inserts last words", async () => {
  const { s, term } = setup();
  await s.input(`ssh ${host(R1)}\r`);
  await s.input("cat /etc/hostname\r");
  await s.input("echo first\r");
  await s.input("echo one two\x1b\x7f");
  expect(await last(term)).toBe(`${P}echo one `);
  await s.input("\x01\x19");
  expect(await last(term)).toBe(`${P}twoecho one `);
  await s.input("\x01\x1bd");
  expect(await last(term)).toBe(`${P} one `);
  await s.input("\x05\x15ls \x1b.");
  expect(await last(term)).toBe(`${P}ls first`);
  await s.input("\x1b.");
  expect(await last(term)).toBe(`${P}ls /etc/hostname`);
  await s.input("\x1b.");
  expect(await last(term)).toBe(`${P}ls /etc/hostname`);
});

test("tab completion of commands and file paths in a device session", async () => {
  const { s, term, client } = setup();
  await s.input("ss\t");
  expect((await screen(term)).at(-1)).toBe(`${LOCAL_PROMPT}ssh `);
  await s.input(`${R1}\t\r`);
  expect((await screen(term)).at(-1)).toBe(`root@${short(R1)}:~# `);
  await s.input("bir\t");
  expect((await screen(term)).at(-1)).toBe(`root@${short(R1)}:~# birdc `);
  await s.input("\x15cat /etc/\t");
  // /etc has bird/, hostname, systemd/: no common prefix, so they are listed and the line is kept.
  const lines = await screen(term);
  expect(lines.slice(-2)).toEqual(["bird/     hostname  systemd/", `root@${short(R1)}:~# cat /etc/`]);
  await s.input("b\t");
  expect((await screen(term)).at(-1)).toBe(`root@${short(R1)}:~# cat /etc/bird/`);
  await s.input("\t");
  expect((await screen(term)).at(-1)).toBe(`root@${short(R1)}:~# cat /etc/bird/bird.conf `);
  expect(client.calls.filter((c) => c.method === "complete").at(-1)?.args).toEqual([R1, "t1.1", "cat /etc/bird/"]);
});

test("vi hands the file to the editor and the prompt waits until it is quit; clear and Ctrl-C; local exit closes the tab", async () => {
  const { s, term, edited, exited } = setup();
  await s.input(`ssh ${host(R1)}\r`);
  void s.input("vi /etc/bird/bird.conf\r");
  // Typed while the editor is open, it runs only after the editor is quit.
  const pwd = s.input("pwd\r");
  const { file, done } = await edited;
  expect(file).toEqual({ kind: "openEditor", devId: R1, path: "/etc/bird/bird.conf", name: "/etc/bird/bird.conf", readOnly: false, editor: "vim", cwd: "/root" });
  expect((await screen(term)).at(-1)).toBe(`root@${short(R1)}:~# vi /etc/bird/bird.conf`);
  done();
  await pwd;
  expect((await screen(term)).slice(-4, -1)).toEqual([`root@${short(R1)}:~# vi /etc/bird/bird.conf`, `root@${short(R1)}:~# pwd`, "/root"]);
  await s.input("clear\r");
  expect(await screen(term)).toEqual([`root@${short(R1)}:~# `]);
  await s.input("half\x03");
  expect(await screen(term)).toEqual([`root@${short(R1)}:~# half^C`, `root@${short(R1)}:~# `]);
  await s.input("\x04");
  expect((await screen(term)).at(-1)).toBe(LOCAL_PROMPT);
  expect(exited()).toBe(false);
  await s.input("exit\r");
  expect(exited()).toBe(true);
});

test("editing a line that wraps redraws in place", async () => {
  const { s, term } = setup(30);
  await s.input(`ssh ${host(R1)}\r`);
  const long = "echo abcdefghijklmnopqrstuvwxyz0123456789";
  await s.input(long);
  expect((await screen(term)).slice(-2)).toEqual([`root@${short(R1)}:~# ${long}`.slice(0, 30), `root@${short(R1)}:~# ${long}`.slice(30)]);
  await s.input("\x01");
  expect(await cursor(term)).toEqual({ x: `root@${short(R1)}:~# `.length, y: (await screen(term)).length - 2 });
  await s.input("X");
  const lines = await screen(term);
  expect(lines.slice(-2).join("")).toBe(`root@${short(R1)}:~# X${long}`);
  await s.input("\r");
  // The line sent is the edited one.
  expect((await screen(term)).at(-2)).toBe("bash: Xecho: command not found");
});

test("echo -n: the prompt follows on the same line", async () => {
  const { s, term } = setup();
  await s.input(`ssh ${host(R1)}\r`);
  await s.input("echo -n hi\r");
  expect((await screen(term)).at(-1)).toBe(`hiroot@${short(R1)}:~# `);
});

test("an editor or pager stops the line; the rest runs once it is closed", async () => {
  const { s, term, edited } = setup();
  await s.input(`ssh ${host(R1)}\r`);
  const line = s.input("vi /etc/hostname && echo after\r");
  const { done } = await edited;
  expect((await screen(term)).at(-1)).toBe(`root@${short(R1)}:~# vi /etc/hostname && echo after`);
  done();
  await line;
  expect((await screen(term)).slice(-2)).toEqual(["after", `root@${short(R1)}:~# `]);
  await s.input("man ls; echo paged\r");
  await screen(term);
  expect(term.buffer.active.type).toBe("alternate");
  await s.input("q");
  await screen(term);
  expect(term.buffer.active.type).toBe("normal");
  expect((await screen(term)).slice(-3)).toEqual([`root@${short(R1)}:~# man ls; echo paged`, "paged", `root@${short(R1)}:~# `]);
});

test("clear; pwd: the screen is cleared before the output", async () => {
  const { s, term } = setup();
  await s.input(`ssh ${host(R1)}\r`);
  await s.input("clear; pwd\r");
  expect(await screen(term)).toEqual(["/root", `root@${short(R1)}:~# `]);
});

test("ssh from a device nests sessions: the title follows; exit goes back one level and the rest of the line runs there", async () => {
  const { s, term, titles } = setup();
  await s.input(`ssh ${host(R1)}\r`);
  await s.input("cd /etc\r");
  await s.input(`ssh root@${short(R1)}; echo back\r`);
  expect(await last(term)).toBe(P);
  expect(titles).toEqual([host(R1), host(R1)]);
  await s.input("exit\r");
  expect((await screen(term)).slice(-5)).toEqual([`${P}exit`, "logout", `Connection to ${host(R1)} closed.`, "back", `root@${short(R1)}:/etc# `]);
  await s.input("ssh nowhere || echo $?\r");
  expect((await screen(term)).slice(-3)).toEqual(["ssh: Could not resolve hostname nowhere: Name or service not known", "255", `root@${short(R1)}:/etc# `]);
  await s.input("exit\r");
  expect(await last(term)).toBe(LOCAL_PROMPT);
  expect(titles.at(-1)).toBe("workstation");
});

test("cp -i asks on the terminal line: y answers, Ctrl+C declines and drops the rest of the line, anything else declines", async () => {
  const { s, term } = setup();
  await s.input(`ssh ${host(R1)}\r`);
  await s.input("echo a > a; echo b > b\r");
  await s.input("cp -i a b && echo copied\r");
  expect(await last(term)).toBe("cp: overwrite 'b'? ");
  // Typed at the question, Up and Tab do nothing.
  await s.input("\x1b[A\ty\r");
  expect((await screen(term)).slice(-3)).toEqual(["cp: overwrite 'b'? y", "copied", P]);
  await s.input("cp -i a b; echo next\r");
  await s.input("\x03");
  expect((await screen(term)).slice(-2)).toEqual(["cp: overwrite 'b'? ^C", P]);
  await s.input("cp -i a b; echo next\r");
  await s.input("nope\r");
  expect((await screen(term)).slice(-2)).toEqual(["next", P]);
});

test("close ends every level of the tab's device session", async () => {
  const { s, client } = setup();
  await s.input(`ssh ${host(R1)}\r`);
  await s.input(`ssh ${short(R1)}\r`);
  s.close();
  expect(client.calls.at(-1)).toEqual({ method: "shellClose", args: [R1, "t1.1"] });
});

test("workstation: history (the tab's, -c clears), ls lists the devices, ping, and ssh completes root@ and host names", async () => {
  const { s, term } = setup();
  await s.input("help\r");
  expect(await screen(term)).toContain("  ping <host>  check that a device answers");
  await s.input("history\r");
  expect((await screen(term)).slice(-3)).toEqual(["    1  help", "    2  history", LOCAL_PROMPT]);
  await s.input("history -c\r");
  await s.input("history\r");
  expect((await screen(term)).slice(-2)).toEqual(["    1  history", LOCAL_PROMPT]);
  await s.input("ls\r");
  expect((await screen(term)).slice(-2)).toEqual([host(R1), LOCAL_PROMPT]);
  await s.input("ls /etc\r");
  expect((await screen(term)).at(-2)).toBe("ls: cannot access '/etc': No such file or directory");
  await s.input(`ping ${short(R1)}\r`);
  expect((await screen(term)).at(-2)).toBe(`${short(R1)} is alive`);
  await s.input("ping nowhere\r");
  expect((await screen(term)).at(-2)).toBe("ping: nowhere: Name or service not known");
  await s.input("ping\r");
  expect((await screen(term)).at(-2)).toBe("ping: usage error: Destination address required");
  await s.input("ssh ro\t");
  expect(await last(term)).toBe(`${LOCAL_PROMPT}ssh root@`);
  await s.input("\t");
  expect(await last(term)).toBe(`${LOCAL_PROMPT}ssh root@${host(R1)} `);
});
