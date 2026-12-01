import { signal } from "@preact/signals";
import type { Action } from "@bgp-tycoon/sim";
import { act } from "../store.ts";

const TOAST_MS = 3000;

export const toast = signal<{ id: number; text: string } | null>(null);
let nextId = 1;

/** Show `text` for 3 s; a newer toast replaces an older one. */
export function showToast(text: string): void {
  const id = nextId++;
  toast.value = { id, text };
  setTimeout(() => {
    if (toast.value?.id === id) toast.value = null;
  }, TOAST_MS);
}

/** Apply a player action; a refusal from the worker shows as a toast (decision 13). Resolves to whether it applied. */
export function perform(action: Action): Promise<boolean> {
  return act(action).then(
    () => true,
    (e: unknown) => {
      showToast(e instanceof Error ? e.message : String(e));
      return false;
    },
  );
}

export function Toast() {
  const t = toast.value;
  if (!t) return null;
  return (
    <div class="toast" role="alert">
      {t.text}
    </div>
  );
}
