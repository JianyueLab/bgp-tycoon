import { afterAll, afterEach, beforeAll, expect, test } from "bun:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";
import type { Route } from "@bgp-tycoon/sim";
import type { FromWorker, ToWorker } from "../../protocol.ts";
import { connect, view, world, type WorkerLike } from "../../store.ts";
import { playedGame, type Played } from "../model/fixture.ts";
import { toast } from "../Toast.tsx";
import { restoreUi, tutorialUi } from "../uiState.ts";

beforeAll(() => GlobalRegistrator.register());
afterAll(() => GlobalRegistrator.unregister());

// Imported after happy-dom registers so preact sees `document`.
const { render } = await import("preact");
const { act: flush } = await import("preact/test-utils");
const { Policy } = await import("./Policy.tsx");
const { LookingGlass } = await import("./LookingGlass.tsx");
const { Traceroute } = await import("../bottom/Traceroute.tsx");

let root: HTMLElement;
afterEach(() => {
  render(null, root);
  root.remove();
});

function fake(onQuery?: (q: Extract<ToWorker, { type: "query" }>, reply: (m: FromWorker) => void) => void, refuse?: string) {
  const sent: ToWorker[] = [];
  const w: WorkerLike = {
    onmessage: null,
    postMessage(m) {
      sent.push(m);
      const reply = (r: FromWorker) => w.onmessage?.({ data: r } as MessageEvent<FromWorker>);
      if (m.type === "query") onQuery?.(m, reply);
      if (m.type === "action")
        reply(refuse === undefined ? { type: "actionResult", reqId: m.reqId, ok: true } : { type: "actionResult", reqId: m.reqId, ok: false, error: refuse });
    },
  };
  connect(w);
  return sent;
}

let game: Played | null = null;
function mount(el: preact.JSX.Element, unlocked = { rov: false, roa: false, blackhole: false }) {
  game ??= playedGame();
  world.value = game.world;
  view.value = { ...game.view, unlocked };
  root = document.createElement("div");
  document.body.append(root);
  flush(() => render(el, root));
}

const tick = () => new Promise<void>((r) => setTimeout(r, 0));

/** Type into a box the way a user does: the value changes and an input event fires. */
function typeInto(input: HTMLInputElement, text: string): void {
  flush(() => {
    input.value = text;
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
const enter = (input: HTMLInputElement) => flush(() => void input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
const actionsOf = (sent: ToWorker[]) => sent.filter((m) => m.type === "action").map((m) => (m as Extract<ToWorker, { type: "action" }>).action);

test("Policy sends setSessionPolicy with only the changed field on Enter", () => {
  const sent = fake();
  mount(<Policy />);
  const link = game!.transitLink;
  const input = root.querySelector<HTMLInputElement>(`input[name="prepend-${link}"]`)!;
  typeInto(input, "2");
  enter(input);
  // Unchanged value on another field sends nothing.
  enter(root.querySelector<HTMLInputElement>(`input[name="med-${link}"]`)!);
  expect(actionsOf(sent)).toEqual([{ type: "setSessionPolicy", link, prepend: 2 }]);
});

test("Policy applies on blur, and a new view mid-edit keeps what was typed", () => {
  const sent = fake();
  mount(<Policy />);
  const link = game!.transitLink;
  const input = root.querySelector<HTMLInputElement>(`input[name="med-${link}"]`)!;
  typeInto(input, "37");
  // A tick: a fresh view object with the same session values.
  flush(() => {
    view.value = { ...view.value!, tick: view.value!.tick + 1 };
  });
  expect(input.value).toBe("37");
  flush(() => void input.dispatchEvent(new Event("blur")));
  expect(actionsOf(sent)).toEqual([{ type: "setSessionPolicy", link, med: 37 }]);
});

test("ROV toggle is disabled with the unlock text while locked", () => {
  fake();
  mount(<Policy />);
  const rov = root.querySelector<HTMLInputElement>('input[name="rov"]')!;
  expect(rov.disabled).toBe(true);
  expect(root.textContent).toContain("Unlocks in year 3 or after the first hijack");
  expect(root.querySelector<HTMLButtonElement>('button[name="roa"]')!.disabled).toBe(true);
});

test("ROV toggle sends setRov once unlocked", () => {
  const sent = fake();
  mount(<Policy />, { rov: true, roa: true, blackhole: false });
  const rov = root.querySelector<HTMLInputElement>('input[name="rov"]')!;
  expect(rov.disabled).toBe(false);
  rov.checked = true;
  rov.dispatchEvent(new Event("change", { bubbles: true }));
  root.querySelector<HTMLButtonElement>('button[name="roa"]')!.click();
  const actions = sent.filter((m) => m.type === "action").map((m) => (m as Extract<ToWorker, { type: "action" }>).action);
  expect(actions).toEqual([{ type: "setRov", enabled: true }, { type: "createRoa" }]);
});

test("A refused Policy action shows as a toast", async () => {
  fake(undefined, "ROV is locked");
  mount(<Policy />, { rov: true, roa: false, blackhole: false });
  const rov = root.querySelector<HTMLInputElement>('input[name="rov"]')!;
  rov.checked = true;
  rov.dispatchEvent(new Event("change", { bubbles: true }));
  await flush(tick);
  expect(toast.value?.text).toBe("ROV is locked");
  expect(root.querySelector(".error")).toBeNull();
});

test("A refused session value shows a toast and the box returns to the current value", async () => {
  fake(undefined, "Prepend must be an integer 0..5, got 9");
  mount(<Policy />);
  const input = root.querySelector<HTMLInputElement>(`input[name="prepend-${game!.transitLink}"]`)!;
  const before = input.value;
  typeInto(input, "9");
  enter(input);
  await flush(tick);
  expect(toast.value?.text).toBe("Prepend must be an integer 0..5, got 9");
  expect(input.value).toBe(before);
});

test("Looking glass queries the player AS and renders the best row first", async () => {
  restoreUi(undefined);
  let asked: unknown = null;
  fake((m, reply) => {
    asked = m.query;
    const q = m.query as { prefix: number };
    const worse: Route = { prefix: q.prefix, path: [game!.provider, 1], via: game!.transitLink, from: game!.provider, rel: "provider", localPref: 50, med: 0 };
    const better: Route = { prefix: q.prefix, path: [game!.peer], via: game!.peerLink, from: game!.peer, rel: "peer", localPref: 100, med: 0 };
    reply({ type: "queryResult", reqId: m.reqId, result: [worse, better] });
  });
  mount(<LookingGlass />);
  await flush(tick);
  expect((asked as { asn: number }).asn).toBe(game!.world.playerAsn);
  const rows = [...root.querySelectorAll("tbody tr")];
  expect(rows).toHaveLength(2);
  expect(rows[0]!.className).toBe("best");
  expect(rows[0]!.textContent).toStartWith("*1");
  expect(rows[0]!.textContent).toContain(`AS${game!.peer}`);
  expect(rows[0]!.querySelector("td[title]")!.getAttribute("title")).toContain("AS");
  expect(tutorialUi.value.lookingGlassOwn).toBe(true);
});

test("Looking glass queries again when routing changes, not on every view", async () => {
  let queries = 0;
  fake((m, reply) => {
    queries++;
    reply({ type: "queryResult", reqId: m.reqId, result: [] });
  });
  mount(<LookingGlass />);
  await flush(tick);
  expect(queries).toBe(1);
  flush(() => {
    view.value = { ...view.value!, tick: view.value!.tick + 1 };
  });
  await flush(tick);
  expect(queries).toBe(1);
  flush(() => {
    view.value = { ...view.value!, routingVersion: view.value!.routingVersion + 1 };
  });
  await flush(tick);
  expect(queries).toBe(2);
});

test("Traceroute prints one line per hop and the outcome", async () => {
  restoreUi(undefined);
  fake((m, reply) => {
    reply({ type: "queryResult", reqId: m.reqId, result: { outcome: "delivered", hops: [{ asn: game!.world.playerAsn, city: game!.city, latencyMs: 3000 }] } });
  });
  mount(<Traceroute />);
  flush(() => root.querySelector<HTMLButtonElement>('button[type="submit"]')!.click());
  await flush(tick);
  const text = root.querySelector("pre")!.textContent!;
  expect(text).toMatch(/^1  AS\d+ .+  3\.0 ms\ndelivered$/);
  expect(tutorialUi.value.traceroute).toBe(true);
});
