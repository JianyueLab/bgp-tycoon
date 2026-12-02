import { effect, signal } from "@preact/signals";
import { render } from "preact";
import { useEffect, useState } from "preact/hooks";
import type { Difficulty } from "@bgp-tycoon/engine";
import { money } from "../format.ts";
import { bindKeys } from "../keys.ts";
import { AUTOSAVE_ID, idbStore, memoryStore, type SaveStore, type SlotMeta } from "./save/idb.ts";
import * as store from "./store.ts";
import { Layout } from "./ui/Layout.tsx";
import { bindViewKeys } from "./ui/uiState.ts";
import "./ui/v2.css";

const MIN_WIDTH = 960;
const TOAST_MS = 4000;

const DIFFICULTIES: readonly { id: Difficulty; label: string; text: string }[] = [
  { id: "easy", label: "Easy", text: "Every config change is written for you; you watch and learn." },
  { id: "normal", label: "Normal", text: "New assets append commented config snippets; you review and apply them." },
  { id: "hard", label: "Hard", text: "Nothing is written for you: every protocol and filter is yours." },
];

/** The save store: IndexedDB, or memory when the browser refuses it (private mode). */
const saves = signal<SaveStore | null>(null);

function Game() {
  useEffect(() => {
    const unbindSpeed = bindKeys(window, { getSpeed: () => store.speed.peek(), setSpeed: store.setSpeed });
    const unbindView = bindViewKeys(window);
    // Keep a valid router selected: the home router at start, the first one after the selected router is sold.
    const stopSelect = effect(() => {
      const w = store.world.value;
      const id = store.selectedRouter.peek();
      if (!w) return;
      if (id === null || w.routers[id]?.asn !== w.playerAsn) store.selectedRouter.value = w.routers.find((r) => r.asn === w.playerAsn)?.id ?? null;
    });
    return () => {
      stopSelect();
      unbindView();
      unbindSpeed();
    };
  }, []);
  return <Layout />;
}

/** Minimal start: new game and Continue from a stored slot. */
function Start() {
  const [seed, setSeed] = useState(() => Math.random().toString(36).slice(2, 10));
  const [difficulty, setDifficulty] = useState<Difficulty>("normal");
  const [slots, setSlots] = useState<SlotMeta[]>([]);
  const [error, setError] = useState<string | null>(null);
  const s = saves.value;
  useEffect(() => {
    if (s) s.list().then(setSlots, (e: unknown) => setError(String(e)));
  }, [s]);
  const continueSlot = async (id: string) => {
    const rec = await s?.get(id);
    if (rec) store.loadGame(rec.save);
    else setError(`Save ${id} is gone`);
  };
  return (
    <main class="start v2-start">
      <h1>BGP Tycoon</h1>
      <section>
        <h2>New game</h2>
        <label>
          Seed <input name="seed" value={seed} onInput={(e) => setSeed(e.currentTarget.value)} />
        </label>
        {DIFFICULTIES.map((d) => (
          <label class="difficulty">
            <input type="radio" name="difficulty" checked={difficulty === d.id} onChange={() => setDifficulty(d.id)} /> {d.label}
            <span class="dim"> {d.text}</span>
          </label>
        ))}
        <button type="button" disabled={seed.trim() === ""} onClick={() => store.newGame(seed.trim(), difficulty)}>
          Start
        </button>
      </section>
      {slots.length > 0 ? (
        <section>
          <h2>Continue</h2>
          {slots.map((m) => (
            <p>
              <button type="button" onClick={() => continueSlot(m.id)}>
                {m.id === AUTOSAVE_ID ? "Autosave" : m.name}
              </button>{" "}
              <span class="dim">
                day {m.day} · {money(m.cash)} · {m.difficulty} · seed {m.seed}
              </span>
            </p>
          ))}
        </section>
      ) : null}
      {error ? <p class="error">{error}</p> : null}
    </main>
  );
}

function ErrorToast() {
  const [text, setText] = useState<string | null>(null);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stop = effect(() => {
      const e = store.workerError.value;
      if (!e) return;
      setText(e.text);
      clearTimeout(timer);
      timer = setTimeout(() => setText(null), TOAST_MS);
    });
    return () => {
      stop();
      clearTimeout(timer);
    };
  }, []);
  return text ? (
    <div class="toast" role="alert">
      {text}
    </div>
  ) : null;
}

export function App() {
  const [width, setWidth] = useState(window.innerWidth);
  useEffect(() => {
    const onResize = () => setWidth(window.innerWidth);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  const narrow = width < MIN_WIDTH;
  useEffect(() => {
    if (narrow && store.world.peek() && store.speed.peek() !== 0) store.setSpeed(0);
  }, [narrow]);
  useEffect(() => {
    let stopAutosave = () => {};
    let alive = true;
    idbStore()
      .catch(() => memoryStore())
      .then((s) => {
        if (!alive) return;
        saves.value = s;
        stopAutosave = store.startAutosave(s);
      });
    // Page hide: pause and write the current state to the autosave slot.
    const onVisibility = () => {
      if (document.visibilityState !== "hidden" || !store.world.peek()) return;
      if (store.speed.peek() !== 0) store.setSpeed(0);
      store.requestSnapshot();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      alive = false;
      document.removeEventListener("visibilitychange", onVisibility);
      stopAutosave();
    };
  }, []);
  if (narrow)
    return (
      <main class="notice">
        <p>Desktop browser required.</p>
        <p class="dim">BGP Tycoon needs a window at least {MIN_WIDTH} pixels wide.</p>
      </main>
    );
  return (
    <>
      {store.world.value ? <Game /> : <Start />}
      <ErrorToast />
    </>
  );
}

/** Starts the v2 game: worker, dev hook and UI. */
export function mountV2(root: HTMLElement): void {
  store.connect(new Worker(new URL("./worker/sim.worker.ts", import.meta.url), { type: "module" }));
  if (import.meta.env.DEV) Object.assign(window, { __bgp2: { ...store, saves } });
  render(<App />, root);
}
