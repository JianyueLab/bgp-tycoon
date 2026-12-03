import { useEffect, useState } from "react";
import { useT } from "../i18n.tsx";
import type { SaveMeta, SaveStore } from "../save.ts";

/** Slot list: save the current game to a named slot, load or delete existing ones. */
export function Saves({ store, onSave, onLoad }: { store: SaveStore; onSave: (slot: string) => Promise<void>; onLoad: (slot: string) => Promise<void> }) {
  const t = useT();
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
          if (slot) void act(t("saves.saved", { slot }), () => onSave(slot));
        }}
      >
        <input aria-label={t("saves.slotName")} value={name} onChange={(e) => setName(e.target.value)} />
        <button type="submit">{t("saves.save")}</button>
      </form>
      <ul>
        {slots.map((s) => (
          <li key={s.slot}>
            <span>{t("saves.row", { slot: s.slot, day: s.day, date: new Date(s.savedAt).toLocaleString(t.locale === "en" ? "en-GB" : t.locale) })}</span>
            <button type="button" onClick={() => void act(t("saves.loaded", { slot: s.slot }), () => onLoad(s.slot))}>
              {t("saves.load")}
            </button>
            <button type="button" onClick={() => void act(t("saves.deleted", { slot: s.slot }), () => store.delete(s.slot))}>
              {t("saves.delete")}
            </button>
          </li>
        ))}
        {slots.length === 0 && <li>{t("saves.none")}</li>}
      </ul>
      <p role="status">{status}</p>
    </div>
  );
}
