import { effect } from "@preact/signals";
import { useEffect, useState } from "preact/hooks";
import { bindKeys } from "./keys.ts";
import { createSaver } from "./save.ts";
import { setSpeed, speed, workerError, world } from "./store.ts";
import { Layout } from "./ui/Layout.tsx";
import { Start } from "./ui/Start.tsx";
import { showToast } from "./ui/Toast.tsx";
import { restoreUi, startUiTracking, uiSnapshot, type UiSnapshot } from "./ui/uiState.ts";

const MIN_WIDTH = 960;

const saver = createSaver({ getUi: uiSnapshot, restoreUi: (s) => restoreUi(s as UiSnapshot | undefined) });

function Game() {
  useEffect(() => bindKeys(window, { getSpeed: () => speed.value, setSpeed }), []);
  return <Layout />;
}

/** Pause a running game; the player resumes with Space. */
function pause(): void {
  if (world.peek() && speed.peek() !== 0) setSpeed(0);
}

export function App() {
  const [width, setWidth] = useState(window.innerWidth);
  useEffect(() => {
    const onResize = () => setWidth(window.innerWidth);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  const narrow = width < MIN_WIDTH;
  // The game is hidden behind the notice, so it must not run on.
  useEffect(() => {
    if (narrow) pause();
  }, [narrow]);
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === "hidden") pause();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);
  useEffect(() => {
    const stopTracking = startUiTracking();
    const stopSaving = saver.start();
    const stopErrors = effect(() => {
      const e = workerError.value;
      if (e) showToast(e.text);
    });
    return () => {
      stopErrors();
      stopSaving();
      stopTracking();
    };
  }, []);
  if (narrow)
    return (
      <main class="notice">
        <p>Desktop browser required.</p>
        <p class="dim">BGP Tycoon needs a window at least {MIN_WIDTH} pixels wide.</p>
      </main>
    );
  return world.value ? <Game /> : <Start onContinue={saver.continueGame} />;
}
