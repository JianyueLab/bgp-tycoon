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
  expect(await client.shell("r1", "s1", "hello")).toEqual({ output: "hello\n", effects: [] });
  expect((await client.shell("r1", "s1", "vi /etc/bird/bird.conf")).effects).toEqual([{ kind: "openEditor", devId: "r1", path: "/etc/bird/bird.conf" }]);
  await client.writeFile("r1", "/etc/x", "y");
  expect(await client.readFile("r1", "/etc/x")).toBe("y");
  expect(await client.readFile("r1", "/nope")).toBeNull();
  const saved = await client.save();
  const next = await client.endDay();
  expect(next.day).toBe(2);
  await Bun.sleep(0);
  expect(views.at(-1)?.day).toBe(2);
  expect(views.length).toBe(5);
  expect((await client.load(saved)).day).toBe(1);
  close();
});

test("errors reject the call", async () => {
  const { client, close } = harness();
  await expect(client.load("not json")).rejects.toThrow();
  close();
});
