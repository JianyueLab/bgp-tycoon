import { useEffect, useState } from "preact/hooks";
import { SLOTS, type SlotMeta } from "../../save/idb.ts";
import { saves, saveToSlot } from "../../store.ts";
import { SlotInfo } from "../Start.tsx";
import { Modal } from "./Modal.tsx";

/** Writes the running game to one of the manual slots. */
export function SaveGame() {
  const store = saves.value;
  const [metas, setMetas] = useState<SlotMeta[]>([]);
  const [status, setStatus] = useState<{ error: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const refresh = () => store?.list().then(setMetas, (e: unknown) => setStatus({ error: true, text: String(e) }));
  useEffect(() => void refresh(), [store]);
  const save = async (id: string, name: string) => {
    if (!store) return;
    setBusy(true);
    try {
      await saveToSlot(store, id, name);
      setStatus({ error: false, text: `Saved to ${name}.` });
      await refresh();
    } catch (e) {
      setStatus({ error: true, text: `Save failed: ${e instanceof Error ? e.message : String(e)}` });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal title="Save game">
      {store ? null : <p class="error">Saves are not available yet.</p>}
      <table class="slots">
        <tbody>
          {SLOTS.map((slot) => {
            const meta = metas.find((m) => m.id === slot.id);
            return (
              <tr>
                <td>{slot.name}</td>
                <td>{meta ? <SlotInfo meta={meta} /> : <span class="dim">Empty</span>}</td>
                <td>
                  <button type="button" class="primary" disabled={!store || busy} onClick={() => save(slot.id, slot.name)}>
                    {meta ? "Overwrite" : "Save here"}
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {status ? (
        <p class={status.error ? "error" : "dim"} role="status">
          {status.text}
        </p>
      ) : null}
    </Modal>
  );
}
