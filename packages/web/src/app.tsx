import { effect } from "@preact/signals";
import { render } from "preact";
import { useEffect, useState } from "preact/hooks";
import { bindKeys } from "./keys.ts";
import { idbStore, memoryStore } from "./save/idb.ts";
import * as store from "./store.ts";
import { Layout } from "./ui/Layout.tsx";
import { Start } from "./ui/Start.tsx";
import { bindViewKeys } from "./ui/uiState.ts";
import "./ui/game.css";

const MIN_WIDTH = 960;
const TOAST_MS = 4000;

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
        store.saves.value = s;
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

/** Starts the game: worker, dev hook and UI. */
export function mountApp(root: HTMLElement): void {
  store.connect(new Worker(new URL("./worker/sim.worker.ts", import.meta.url), { type: "module" }));
  if (import.meta.env.DEV) Object.assign(window, { __bgp: store });
  render(<App />, root);
}
