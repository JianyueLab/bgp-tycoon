/**
 * The Todo app: the player's own list (saved with the game) and system todos derived from the game each time they
 * are asked for, so they disappear as soon as the work is done.
 */
import { TextError, tx, type Text } from "@bgp-tycoon/i18n";
import { isWorkingDay } from "../calendar.ts";
import type { GameState } from "../state.ts";

/** What a todo opens: a mail message, a service ticket or a Monitor alert. */
export interface TodoLink {
  kind: "mail" | "ticket" | "alert";
  id: string;
}

export interface Todo {
  /** `TD-<n>`. */
  id: string;
  text: string;
  done: boolean;
  /** Game day it was written. */
  day: number;
  link: TodoLink | null;
}

/** The player's todos, in their order; stored in `GameState.todos`. */
export interface TodoState {
  next: number;
  items: Todo[];
}

export type SystemTodoKind = "story" | "ticket" | "delivery" | "alert" | "side";

/** A todo the game derives from its state; it cannot be deleted and goes away when the work is done. */
export interface SystemTodo {
  id: string;
  kind: SystemTodoKind;
  text: Text;
  /** Last day to do it, when there is one. */
  due: number | null;
  link: TodoLink | null;
}

export interface TodoView {
  mine: Todo[];
  system: SystemTodo[];
}

export const TODO_MAX = 200;
/** Fault and security tickets with at most this many working days left show up as system todos. */
export const SLA_SOON = 2;

export const emptyTodos = (): TodoState => ({ next: 1, items: [] });

/** Working days after `day` up to and including `due`. */
function workingDaysLeft(day: number, due: number): number {
  let n = 0;
  for (let d = day + 1; d <= due; d++) if (isWorkingDay(d)) n++;
  return n;
}

/** Whether the story step behind hint `id` is done. */
function stepDone(s: GameState, id: string): boolean {
  const scenario: Record<string, number> = { "upstream-a": 2, traceroute: 3, "prefer-b": 4, "r2-order": 6, "r2-core": 7, "move-b": 8, maintenance: 9 };
  const business: Record<string, number> = { "m3-quote": 1, "m3-deliver": 2, "m3-visible": 3 };
  const ix: Record<string, number> = { "ix-apply": 1, "ix-patch": 2, "ix-rs": 3, "ix-bilateral": 4, "ix-localpref": 5, "ix-share": 6 };
  if (id in scenario) return s.scenario.step > scenario[id]!;
  if (id in business) return s.business.story > business[id]!;
  if (id in ix) return s.ix.story > ix[id]!;
  return true;
}

/** Todos the game derives from its state now: story step, tickets near their SLA, deliveries, critical alerts, side stories. */
export function systemTodos(s: GameState): SystemTodo[] {
  const out: SystemTodo[] = [];
  // The newest story mail names the step in progress.
  const story = s.mail.findLast((m) => m.hint !== undefined);
  if (story && !stepDone(s, story.hint!)) out.push({ id: `story:${story.hint}`, kind: "story", text: tx("todo.sys.story", { subject: story.subject }), due: null, link: { kind: "mail", id: story.id } });
  for (const t of s.business.tickets) {
    if (t.type === "provisioning" || t.state === "resolved" || t.breached || workingDaysLeft(s.day, t.dueDay) > SLA_SOON) continue;
    out.push({ id: `ticket:${t.id}`, kind: "ticket", text: tx("todo.sys.ticket", { id: t.id, subject: t.subject, day: t.dueDay }), due: t.dueDay, link: { kind: "ticket", id: t.id } });
  }
  for (const c of s.business.customers) {
    if ((c.state !== "signed" && c.state !== "provisioning") || c.contract === null) continue;
    const contract = s.finance.contracts.find((k) => k.id === c.contract);
    if (!contract || contract.live !== null) continue;
    const ticket = s.business.tickets.findLast((t) => t.type === "provisioning" && t.customer === c.id && t.state !== "resolved");
    out.push({ id: `delivery:${c.id}`, kind: "delivery", text: tx("todo.sys.delivery", { name: c.name, day: contract.deliveryDue }), due: contract.deliveryDue, link: ticket ? { kind: "ticket", id: ticket.id } : null });
  }
  for (const a of s.monitor.alerts) {
    if (a.state !== "firing" || a.severity !== "critical") continue;
    out.push({ id: `alert:${a.id}`, kind: "alert", text: tx("todo.sys.alert", { detail: a.detail }), due: null, link: { kind: "alert", id: a.id } });
  }
  for (const st of s.side.stories) {
    if (st.state !== "active") continue;
    const offer = s.mail.find((m) => m.action?.kind === "sideStory" && m.action.story === st.id);
    if (!offer) continue;
    out.push({ id: `side:${st.id}`, kind: "side", text: tx("todo.sys.side", { subject: offer.subject }), due: st.deadline, link: { kind: "mail", id: offer.id } });
  }
  return out;
}

export const todoView = (s: GameState): TodoView => structuredClone({ mine: s.todos.items, system: systemTodos(s) });

/** Player todos not yet checked, plus every system todo: the tray's count. */
export const openTodos = (s: GameState): number => s.todos.items.filter((t) => !t.done).length + systemTodos(s).length;

function cleanText(text: string): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean) throw new TextError(tx("error.todo.empty"));
  if (clean.length > TODO_MAX) throw new TextError(tx("error.todo.long", { max: TODO_MAX }));
  return clean;
}

function todoOf(s: GameState, id: string): Todo {
  const t = s.todos.items.find((x) => x.id === id);
  if (!t) throw new TextError(tx("error.todo.none", { id }));
  return t;
}

/** Adds a todo at the end; for a link that an open todo already has, returns that todo instead. */
export function addTodo(s: GameState, text: string, link: TodoLink | null): Todo {
  const clean = cleanText(text);
  const existing = link && s.todos.items.find((t) => !t.done && t.link?.kind === link.kind && t.link.id === link.id);
  if (existing) return structuredClone(existing);
  const todo: Todo = { id: `TD-${s.todos.next++}`, text: clean, done: false, day: s.day, link: link && { kind: link.kind, id: link.id } };
  s.todos.items.push(todo);
  return structuredClone(todo);
}

/** Checks, unchecks or rewords a todo. */
export function setTodo(s: GameState, id: string, patch: { text?: string; done?: boolean }): Todo {
  const t = todoOf(s, id);
  const text = patch.text === undefined ? t.text : cleanText(patch.text);
  t.text = text;
  if (patch.done !== undefined) t.done = patch.done;
  return structuredClone(t);
}

/** Moves a todo to position `index` (clamped) in the list. */
export function moveTodo(s: GameState, id: string, index: number): void {
  const t = todoOf(s, id);
  const items = s.todos.items.filter((x) => x !== t);
  items.splice(Math.max(0, Math.min(items.length, Math.trunc(index))), 0, t);
  s.todos.items = items;
}

export function removeTodo(s: GameState, id: string): void {
  const t = todoOf(s, id);
  s.todos.items = s.todos.items.filter((x) => x !== t);
}

const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);

/** What is wrong with saved todos, or null (for the save codec). */
export function todosProblem(v: unknown): string | null {
  const ok = (t: unknown) =>
    isObj(t) &&
    typeof t.id === "string" &&
    typeof t.text === "string" &&
    typeof t.done === "boolean" &&
    typeof t.day === "number" &&
    (t.link === null || (isObj(t.link) && ["mail", "ticket", "alert"].includes(t.link.kind as string) && typeof t.link.id === "string"));
  if (!isObj(v) || typeof v.next !== "number" || !Array.isArray(v.items) || !v.items.every(ok)) return "a todo is malformed";
  const ids = (v.items as Todo[]).map((t) => t.id);
  if (new Set(ids).size !== ids.length) return "a todo repeats";
  // New todos are numbered from `next`: an id at or past it would be handed out again.
  return ids.every((id) => /^TD-\d+$/.test(id) && Number(id.slice(3)) < (v.next as number)) ? null : "a todo id is out of sequence";
}
