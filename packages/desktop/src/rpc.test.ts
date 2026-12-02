import { expect, test } from "bun:test";
import { createClient, serve, type Port, type View } from "./rpc.ts";
import { createStubGame } from "./stub-game.ts";

function harness() {
  const ch = new MessageChannel();
  serve(ch.port1 as unknown as Port, createStubGame());
  const client = createClient(ch.port2 as unknown as Port);
  ch.port1.start();
  ch.port2.start();
  return { client, close: () => (ch.port1.close(), ch.port2.close()) };
}

test("RPC round trip with an in-process worker; view pushed after changes", async () => {
  const { client, close } = harness();
  const views: View[] = [];
  client.onView((v) => views.push(v));
  const v = await client.newGame(42);
  expect(v.devices[0]?.hostname).toBe("r1.city1");
  expect(await client.shell("r1", "s1", "")).toEqual({ output: "", effects: [], prompt: "root@r1:/# " });
  expect(await client.shell("r1", "s1", "hello")).toEqual({ output: "hello", effects: [], prompt: "root@r1:/# " });
  expect((await client.shell("r1", "s1", "vi /etc/bird/bird.conf")).effects).toEqual([{ kind: "openEditor", devId: "r1", path: "/etc/bird/bird.conf", readOnly: false }]);
  expect(await client.complete("r1", "s1", "cat /etc/b")).toEqual(["/etc/bird/"]);
  expect(await client.complete("r1", "s1", "c")).toEqual(["cat", "clear"]);
  await client.writeFile("r1", "/etc/x", "y");
  expect(await client.readFile("r1", "/etc/x")).toBe("y");
  expect(await client.readFile("r1", "/nope")).toBeNull();
  const saved = await client.save();
  const next = await client.endDay();
  expect(next.day).toBe(2);
  await Bun.sleep(0);
  expect(views.at(-1)?.day).toBe(2);
  expect(views.length).toBe(6);
  expect(v.unreadMail).toBe(3);
  await client.readMail("m1");
  await Bun.sleep(0);
  expect(views.at(-1)?.unreadMail).toBe(2);
  expect(views.at(-1)?.mail.find((m) => m.id === "m1")?.read).toBe(true);
  expect((await client.load(saved)).day).toBe(1);
  close();
});

test("errors reject the call", async () => {
  const { client, close } = harness();
  await expect(client.load("not json")).rejects.toThrow();
  close();
});

test("a failing view push does not fail the call", async () => {
  const ch = new MessageChannel();
  const game = createStubGame();
  let calls = 0;
  const original = console.error;
  console.error = () => {};
  serve(ch.port1 as unknown as Port, { ...game, view: () => (calls++ > 0 ? game.view() : (() => { throw new Error("boom"); })()) });
  const client = createClient(ch.port2 as unknown as Port);
  expect((await client.endDay()).day).toBe(2);
  expect((await client.view()).day).toBe(2);
  console.error = original;
  ch.port1.close();
  ch.port2.close();
});
