import { useEffect, useState } from "react";
import type { SaveMeta, SaveStore } from "../save.ts";

/** Slot list: save the current game to a named slot, load or delete existing ones. */
export function Saves({ store, onSave, onLoad }: { store: SaveStore; onSave: (slot: string) => Promise<void>; onLoad: (slot: string) => Promise<void> }) {
  const [slots, setSlots] = useState<SaveMeta[]>([]);
  const [name, setName] = useState("slot1");
  const [status, setStatus] = useState("");
  const refresh = () => void store.list().then(setSlots, (e: unknown) => setStatus(String(e)));
  useEffect(refresh, [store]);

  const act = async (label: string, f: () => Promise<void>) => {
    try {
      await f();
      setStatus(label);
    } catch (e) {
      setStatus(e instanceof Error ? e.message : String(e));
    }
    refresh();
  };

  return (
    <div className="saves">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const slot = name.trim();
          if (slot) void act(`Saved to ${slot}`, () => onSave(slot));
        }}
      >
        <input aria-label="slot name" value={name} onChange={(e) => setName(e.target.value)} />
        <button type="submit">Save</button>
      </form>
      <ul>
        {slots.map((s) => (
          <li key={s.slot}>
            <span>
              {s.slot} — Day {s.day} — {new Date(s.savedAt).toLocaleString("en-GB")}
            </span>
            <button type="button" onClick={() => void act(`Loaded ${s.slot}`, () => onLoad(s.slot))}>
              Load
            </button>
            <button type="button" onClick={() => void act(`Deleted ${s.slot}`, () => store.delete(s.slot))}>
              Delete
            </button>
          </li>
        ))}
        {slots.length === 0 && <li>No saves yet.</li>}
      </ul>
      <p role="status">{status}</p>
    </div>
  );
}
