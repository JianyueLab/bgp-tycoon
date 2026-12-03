/** The Todo app's game side: the player's todos (saved) and system todos derived from the state. */
import { describe, expect, test } from "bun:test";
import { english, TextError, tx } from "@bgp-tycoon/i18n";
import { decodeState, encodeState } from "../codec.ts";
import { createGame, newState } from "../engine.ts";
import type { Customer, ServiceTicket } from "../business/types.ts";
import type { Contract } from "../finance/contracts.ts";
import type { Alert } from "../monitor/monitor.ts";
import type { SideStory } from "../side/types.ts";
import type { GameState } from "../state.ts";
import { addTodo, moveTodo, openTodos, removeTodo, setTodo, systemTodos, TODO_MAX } from "./index.ts";

const texts = (s: GameState) => systemTodos(s).map((t) => english(t.text));

describe("my todos", () => {
  test("add, check, reword, reorder and delete; ids are never reused", () => {
    const s = newState(1);
    const a = addTodo(s, "  Order optics  for br2 ", null);
    const b = addTodo(s, "Call the upstream", null);
    const c = addTodo(s, "Renew rack", null);
    expect(a).toEqual({ id: "TD-1", text: "Order optics for br2", done: false, day: 1, link: null });
    setTodo(s, b.id, { done: true });
    setTodo(s, c.id, { text: "Renew the rack contract" });
    moveTodo(s, c.id, 0);
    expect(s.todos.items.map((t) => [t.id, t.text, t.done])).toEqual([
      ["TD-3", "Renew the rack contract", false],
      ["TD-1", "Order optics for br2", false],
      ["TD-2", "Call the upstream", true],
    ]);
    moveTodo(s, c.id, 99);
    expect(s.todos.items.map((t) => t.id)).toEqual(["TD-1", "TD-2", "TD-3"]);
    removeTodo(s, a.id);
    expect(addTodo(s, "Another", null).id).toBe("TD-4");
  });

  test("empty, too long and unknown todos are refused", () => {
    const s = newState(1);
    expect(() => addTodo(s, "   ", null)).toThrow(TextError);
    expect(() => addTodo(s, "x".repeat(TODO_MAX + 1), null)).toThrow(TextError);
    expect(() => setTodo(s, "TD-9", { done: true })).toThrow(TextError);
    expect(() => removeTodo(s, "TD-9")).toThrow(TextError);
  });

  test("a link already on an open todo returns that todo; once it is done, a new one is added", () => {
    const s = newState(1);
    const first = addTodo(s, "Quote", { kind: "mail", id: "m1" });
    expect(addTodo(s, "Quote again", { kind: "mail", id: "m1" })).toEqual(first);
    expect(s.todos.items).toHaveLength(1);
    setTodo(s, first.id, { done: true });
    expect(addTodo(s, "Quote again", { kind: "mail", id: "m1" }).id).toBe("TD-2");
  });

  test("todos survive save and load; the codec rejects malformed ones", () => {
    const g = createGame();
    g.newGame(1);
    g.todoAdd("Check the A feed", { kind: "alert", id: "A-1" });
    const g2 = createGame();
    g2.load(g.save());
    expect(g2.todoView().mine).toEqual([{ id: "TD-1", text: "Check the A feed", done: false, day: 1, link: { kind: "alert", id: "A-1" } }]);
    const s = decodeState(g.save());
    Object.assign(s.todos.items[0]!, { link: { kind: "phone", id: "x" } });
    expect(() => decodeState(encodeState(s))).toThrow("a todo is malformed");
    const t = decodeState(g.save());
    t.todos.items.push({ ...t.todos.items[0]! });
    expect(() => decodeState(encodeState(t))).toThrow("a todo repeats");
    // An id the next new todo would get again.
    const u = decodeState(g.save());
    u.todos.next = 1;
    expect(() => decodeState(encodeState(u))).toThrow("a todo id is out of sequence");
  });
});

describe("system todos", () => {
  test("the story step in progress links to the newest story mail and goes away once the step is done", () => {
    const s = newState(1);
    const story = s.mail.findLast((m) => m.hint !== undefined)!;
    expect(systemTodos(s)).toEqual([{ id: "story:upstream-a", kind: "story", text: tx("todo.sys.story", { subject: story.subject }), due: null, link: { kind: "mail", id: story.id } }]);
    s.scenario.step = 3;
    expect(systemTodos(s)).toEqual([]);
  });

  test("fault tickets near their SLA, deliveries, critical alerts and side stories; each disappears when done", () => {
    const s = newState(1);
    s.scenario.step = 3;
    s.day = 10;
    const ticket = { id: "T-4", type: "fault", subject: tx("common.verbatim", { text: "Packet loss" }), state: "open", breached: false, dueDay: 11, customer: "c1" } as ServiceTicket;
    const later = { ...ticket, id: "T-5", dueDay: 20 };
    const provisioning = { ...ticket, id: "T-6", type: "provisioning", dueDay: 11 } as ServiceTicket;
    s.business.tickets.push(ticket, later, provisioning);
    s.business.customers.push({ id: "c1", name: "Hostly", state: "provisioning", contract: "C-9" } as Customer);
    s.finance.contracts.push({ id: "C-9", live: null, deliveryDue: 18 } as Contract);
    s.monitor.alerts.push({ id: "A-1", severity: "critical", state: "firing", detail: tx("common.verbatim", { text: "PSU lost power" }) } as Alert, {
      id: "A-2",
      severity: "warning",
      state: "firing",
      detail: tx("common.verbatim", { text: "busy" }),
    } as Alert);
    s.mail.push({ id: "m99", thread: "side", day: 9, from: tx("common.verbatim", { text: "x" }), to: "noc", subject: tx("common.verbatim", { text: "Downloads hang" }), body: tx("common.verbatim", { text: "" }), read: false, action: { kind: "sideStory", story: "slow-internet" } });
    s.side.stories.push({ id: "slow-internet", state: "active", deadline: 16 } as SideStory);
    expect(texts(s)).toEqual(["T-4 Packet loss: SLA ends day 11", "Deliver Hostly by day 18", "Critical alert: PSU lost power", "Reply: Downloads hang"]);
    expect(systemTodos(s).map((t) => [t.link, t.due])).toEqual([
      [{ kind: "ticket", id: "T-4" }, 11],
      [{ kind: "ticket", id: "T-6" }, 18],
      [{ kind: "alert", id: "A-1" }, null],
      [{ kind: "mail", id: "m99" }, 16],
    ]);
    addTodo(s, "Mine", null);
    expect(openTodos(s)).toBe(5);

    ticket.state = "resolved";
    s.business.customers[0]!.state = "live";
    s.monitor.alerts[0]!.state = "acked";
    s.side.stories[0]!.state = "declined";
    expect(texts(s)).toEqual([]);
    setTodo(s, "TD-1", { done: true });
    expect(openTodos(s)).toBe(0);
  });

  test("a ticket with more than two working days left waits; over a weekend the count skips Saturday and Sunday", () => {
    const s = newState(1);
    s.scenario.step = 3;
    // Day 5 is a Friday: day 10 (Wednesday) is three working days away, day 9 (Tuesday) two.
    s.day = 5;
    const base = { type: "fault", subject: tx("common.verbatim", { text: "Loss" }), state: "open", breached: false, customer: "c1" };
    s.business.tickets.push({ ...base, id: "T-1", dueDay: 10 } as ServiceTicket, { ...base, id: "T-2", dueDay: 9 } as ServiceTicket);
    expect(systemTodos(s).map((t) => t.id)).toEqual(["ticket:T-2"]);
  });

  test("the engine's view counts open todos for the tray", () => {
    const g = createGame();
    const v = g.newGame(1);
    expect(v.openTodos).toBe(1);
    g.todoAdd("Write runbook", null);
    expect(g.view().openTodos).toBe(2);
  });
});
