import { useEffect, useState } from "preact/hooks";
import type { Difficulty } from "@bgp-tycoon/engine";
import { money } from "../format.ts";
import { AUTOSAVE_ID, exportSave, importSave, SLOTS, type SlotMeta } from "../save/idb.ts";
import { loadGame, newGame, saves } from "../store.ts";

export const DIFFICULTIES: readonly { id: Difficulty; label: string; text: string }[] = [
  { id: "easy", label: "Easy", text: "Every config change is written and applied for you; you watch and learn." },
  { id: "normal", label: "Normal", text: "New assets append commented config snippets to the draft; you review and apply them." },
  { id: "hard", label: "Hard", text: "Nothing is written for you: every protocol, session and filter is yours." },
];

const randomSeed = () => Math.random().toString(36).slice(2, 10);

/** Day, cash, score and difficulty of a save, then seed and when it was written. */
export function SlotInfo({ meta }: { meta: SlotMeta }) {
  const difficulty = DIFFICULTIES.find((d) => d.id === meta.difficulty)?.label ?? meta.difficulty;
  return (
    <span class="slot-info">
      Day {meta.day} · {money(meta.cash)} · Score {meta.score} · {difficulty}
      <span class="dim">
        {" "}
        · seed {meta.seed} · {new Date(meta.savedAt).toLocaleString()}
      </span>
    </span>
  );
}

function download(name: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

/** New game (seed, difficulty) and the save list: autosave and three slots with Continue, Export, Import, Delete. */
export function Start() {
  const [seed, setSeed] = useState(randomSeed);
  const [difficulty, setDifficulty] = useState<Difficulty>("normal");
  const [metas, setMetas] = useState<SlotMeta[]>([]);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const store = saves.value;
  const fail = (e: unknown) => setError(e instanceof Error ? e.message : String(e));
  const refresh = () => store?.list().then(setMetas, fail);
  useEffect(() => void refresh(), [store]);

  const continueSlot = async (id: string) => {
    try {
      const rec = await store?.get(id);
      if (rec) loadGame(rec.save, rec.ui);
      else setError(`Save ${id} is gone`);
    } catch (e) {
      fail(e);
    }
  };
  const exportSlot = async (meta: SlotMeta) => {
    try {
      const rec = await store?.get(meta.id);
      if (rec) download(`bgp-tycoon-${meta.seed}-day${meta.day}.json`, exportSave(rec));
    } catch (e) {
      fail(e);
    }
  };
  const importSlot = async (id: string, name: string, file: File | undefined) => {
    if (!store || !file) return;
    try {
      const rec = importSave(await file.text(), id);
      await store.put({ ...rec, meta: { ...rec.meta, name } });
      setError(null);
      await refresh();
    } catch (e) {
      fail(new Error(`Import failed: ${e instanceof Error ? e.message : String(e)}`));
    }
  };
  const deleteSlot = async (id: string) => {
    setConfirmDelete(null);
    await store?.delete(id).catch(fail);
    await refresh();
  };

  const rows = [{ id: AUTOSAVE_ID, name: "Autosave" }, ...SLOTS].filter((s) => s.id !== AUTOSAVE_ID || metas.some((m) => m.id === AUTOSAVE_ID));
  return (
    <main class="start">
      <h1>BGP Tycoon</h1>
      <section class="new-game">
        <h2>New game</h2>
        <label>
          Seed <input name="seed" value={seed} onInput={(e) => setSeed(e.currentTarget.value)} />
          <button type="button" class="secondary" onClick={() => setSeed(randomSeed())}>
            Random
          </button>
        </label>
        <fieldset>
          <legend>Difficulty</legend>
          {DIFFICULTIES.map((d) => (
            <label class="difficulty">
              <input type="radio" name="difficulty" value={d.id} checked={difficulty === d.id} onChange={() => setDifficulty(d.id)} /> {d.label}
              <span class="dim"> {d.text}</span>
            </label>
          ))}
        </fieldset>
        <button type="button" disabled={seed.trim() === ""} onClick={() => newGame(seed.trim(), difficulty)}>
          Start
        </button>
      </section>
      <section class="saves">
        <h2>Saves</h2>
        {store ? null : <p class="dim">Opening saves…</p>}
        <table class="slots">
          <tbody>
            {rows.map((slot) => {
              const meta = metas.find((m) => m.id === slot.id);
              return (
                <tr data-slot={slot.id}>
                  <td>{slot.name}</td>
                  <td>{meta ? <SlotInfo meta={meta} /> : <span class="dim">Empty</span>}</td>
                  <td>
                    <div class="slot-buttons">
                    {meta ? (
                      <>
                        <button type="button" onClick={() => continueSlot(slot.id)}>
                          Continue
                        </button>
                        <button type="button" class="secondary" onClick={() => exportSlot(meta)}>
                          Export
                        </button>
                      </>
                    ) : null}
                    {slot.id !== AUTOSAVE_ID ? (
                      <label class="import">
                        Import
                        <input
                          type="file"
                          accept=".json,application/json"
                          disabled={!store}
                          onChange={(e) => {
                            const input = e.currentTarget;
                            void importSlot(slot.id, slot.name, input.files?.[0]).then(() => (input.value = ""));
                          }}
                        />
                      </label>
                    ) : null}
                    {meta && confirmDelete === slot.id ? (
                      <>
                        <button type="button" class="danger" onClick={() => deleteSlot(slot.id)}>
                          Really delete
                        </button>
                        <button type="button" class="secondary" onClick={() => setConfirmDelete(null)}>
                          Keep
                        </button>
                      </>
                    ) : meta ? (
                      <button type="button" class="secondary" onClick={() => setConfirmDelete(slot.id)}>
                        Delete
                      </button>
                    ) : null}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>
      {error ? (
        <p class="error" role="alert">
          {error}
        </p>
      ) : null}
    </main>
  );
}
