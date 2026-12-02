import { batch, signal } from "@preact/signals";
import type { ShowMe } from "../orientation.ts";
import type { MapMode } from "../render/map.ts";
import { recordOrientation } from "../store.ts";

export const mapMode = signal<MapMode>("world");

export type BottomTab = "config" | "terminal" | "log" | "bills" | "score";
export const bottomTab = signal<BottomTab>("config");

/** Shows a bottom tab because the player asked for it (tab, button, Show me); counts toward the orientation. */
export function openTab(tab: BottomTab): void {
  bottomTab.value = tab;
  recordOrientation({ kind: "tab", tab });
}

export type ModalId = "rack" | "router" | "circuit" | "ix" | "transit" | "peering" | "offers" | "save" | "resize" | "help";
/** The open modal (a build modal, Resize, Save or Help), null when none. */
export const modal = signal<ModalId | null>(null);

/** The top bar's open drop-down menu, null when none. */
export const openMenu = signal<"build" | "help" | null>(null);

/** Controls (`data-orient` names) the orientation's Show me points at; `seq` makes a repeated request a new value. */
export const highlight = signal<{ targets: string[]; seq: number } | null>(null);

/** Switches to what a step's Show me names (map view, bottom tab, Build menu) and highlights its targets. */
export function showMe(s: ShowMe): void {
  batch(() => {
    if (s.network) mapMode.value = "network";
    if (s.tab) openTab(s.tab);
    modal.value = null;
    openMenu.value = s.buildMenu ? "build" : null;
    highlight.value = { targets: s.targets, seq: (highlight.peek()?.seq ?? 0) + 1 };
  });
}

/** What the Resize modal changes: a transit contract (by provider) or a backbone circuit (by link id). */
export type ResizeTarget = { kind: "transit"; provider: number } | { kind: "circuit"; link: number };
export const resizeTarget = signal<ResizeTarget | null>(null);

/** Opens the Resize modal for `target`. */
export function openResize(target: ResizeTarget): void {
  resizeTarget.value = target;
  modal.value = "resize";
}

export function toggleMapMode(): void {
  mapMode.value = mapMode.value === "world" ? "network" : "world";
}

function isTyping(t: EventTarget | null): boolean {
  if (!t || !("tagName" in t)) return false;
  const el = t as HTMLElement;
  return el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable === true;
}

/** Tab toggles the map view and Escape closes the open modal; Tab is left alone while typing or in a modal. */
export function bindViewKeys(target: EventTarget): () => void {
  const onKey = (ev: Event) => {
    const e = ev as KeyboardEvent;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === "Escape" && modal.peek() !== null) {
      modal.value = null;
      return;
    }
    if (e.key !== "Tab" || isTyping(e.target) || modal.peek() !== null) return;
    e.preventDefault();
    toggleMapMode();
  };
  target.addEventListener("keydown", onKey);
  return () => target.removeEventListener("keydown", onKey);
}
