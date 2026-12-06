import { expect, test } from "bun:test";
import { createGame } from "@bgp-tycoon/game";
import { createClient, serve, type GameApi, type Port, type View } from "./rpc.ts";
import { host, R1, short } from "./test/util.ts";

function harness(game: GameApi = createGame()) {
  const ch = new MessageChannel();
  serve(ch.port1 as unknown as Port, game);
  const client = createClient(ch.port2 as unknown as Port);
  ch.port1.start();
  ch.port2.start();
  return { client, close: () => (ch.port1.close(), ch.port2.close()) };
}

/**
 * The rejection message of `p`, or null. Bun's `expect(p).rejects` waits for a pending promise without delivering
 * MessagePort messages, so a rejection that arrives over the channel would hang the test.
 */
const rejection = (p: Promise<unknown>) => p.then(() => null, (e: unknown) => (e instanceof Error ? e.message : String(e)));

test("RPC round trip with an in-process worker running the game; view pushed after changes", async () => {
  const { client, close } = harness();
  const views: View[] = [];
  client.onView((v) => views.push(v));
  const v = await client.newGame(1);
  expect(v.devices).toEqual([{ id: R1, hostname: host(R1) }]);
  expect(await client.shell(R1, "s1", "")).toEqual({ output: "", effects: [], prompt: `root@${short(R1)}:~# `, history: [] });
  expect(await client.shell(R1, "s1", "echo hello")).toEqual({ output: "hello", effects: [], prompt: `root@${short(R1)}:~# `, history: ["echo hello"] });
  expect((await client.shell(R1, "s1", "vi /etc/bird/bird.conf")).effects).toEqual([
    { kind: "openEditor", devId: R1, path: "/etc/bird/bird.conf", name: "/etc/bird/bird.conf", readOnly: false, editor: "vim", cwd: "/root" },
  ]);
  expect(await client.complete(R1, "s1", "cat /etc/b")).toEqual(["/etc/bird/"]);
  expect(await client.complete(R1, "s1", "bir")).toEqual(["birdc"]);
  await client.writeFile(R1, "/etc/systemd/network/10-eth1.network", "[Match]\nName=eth1\n");
  expect(await client.readFile(R1, "/etc/systemd/network/10-eth1.network")).toBe("[Match]\nName=eth1\n");
  expect(await client.readFile(R1, "/nope")).toBeNull();
  expect(await rejection(client.writeFile(R1, "/var/log/bird.log", "x"))).toContain("Read-only file system");
  const saved = await client.save();
  const next = await client.endDay();
  expect(next.day).toBe(2);
  expect(next.cash).toBeLessThan(v.cash);
  await Bun.sleep(0);
  expect(views.at(-1)?.day).toBe(2);
  expect(views.length).toBe(6);
  expect(v.unreadMail).toBe(2);
  await client.readMail("m1");
  await Bun.sleep(0);
  expect(views.at(-1)?.unreadMail).toBe(1);
  expect(views.at(-1)?.mail.find((m) => m.id === "m1")?.read).toBe(true);
  // Nothing is scheduled before the session with A is up, so Skip days runs all its days.
  expect((await client.skipDays(3)).day).toBe(5);
  await Bun.sleep(0);
  expect(views.at(-1)?.day).toBe(5);
  expect((await client.load(saved)).day).toBe(1);
  expect(await client.readFile(R1, "/etc/systemd/network/10-eth1.network")).toBe("[Match]\nName=eth1\n");
  close();
});

test("errors reject the call", async () => {
  const { client, close } = harness();
  expect(await rejection(client.view())).toBe("no game loaded");
  expect(await rejection(client.load("not json"))).not.toBeNull();
  close();
});

test("a worker error rejects pending calls and every later call", async () => {
  const target = new EventTarget();
  const sent: unknown[] = [];
  // A worker that never answers, like one that failed to load.
  const port = { postMessage: (m: unknown) => void sent.push(m), addEventListener: target.addEventListener.bind(target) } as unknown as Port;
  const client = createClient(port);
  const pending = rejection(client.view());
  target.dispatchEvent(new ErrorEvent("error", { message: "worker.ts failed to load" }));
  expect(await pending).toBe("the game stopped: worker.ts failed to load");
  expect(await rejection(client.newGame(1))).toBe("the game stopped: worker.ts failed to load");
  expect(sent.length).toBe(1);
});

test("an undecodable message breaks the client the same way", async () => {
  const target = new EventTarget();
  const client = createClient({ postMessage: () => {}, addEventListener: target.addEventListener.bind(target) } as unknown as Port);
  const pending = rejection(client.save());
  target.dispatchEvent(new Event("messageerror"));
  expect(await pending).toBe("the game sent a message that could not be read");
});

test("a failing view push does not fail the call", async () => {
  const game = createGame();
  game.newGame(1);
  let calls = 0;
  const original = console.error;
  console.error = () => {};
  const { client, close } = harness({ ...game, view: () => (calls++ > 0 ? game.view() : (() => { throw new Error("boom"); })()) });
  expect((await client.endDay()).day).toBe(2);
  expect((await client.view()).day).toBe(2);
  console.error = original;
  close();
});

test("the client exposes every method of the game engine (the tests' direct client takes them from the engine)", () => {
  const { client, close } = harness();
  const methods = Object.keys(client).filter((k) => k !== "onView");
  expect(new Set(methods)).toEqual(new Set(Object.keys(createGame())));
  close();
});
