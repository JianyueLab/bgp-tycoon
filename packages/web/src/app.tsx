import { useEffect, useState } from "preact/hooks";
import { bindKeys } from "./keys.ts";
import { setSpeed, speed, world } from "./store.ts";
import { MapView } from "./ui/MapView.tsx";
import { Start } from "./ui/Start.tsx";
import { TopBar } from "./ui/TopBar.tsx";

const MIN_WIDTH = 960;

function Game() {
  useEffect(() => bindKeys(window, { getSpeed: () => speed.value, setSpeed }), []);
  return (
    <div class="game">
      <TopBar />
      <MapView />
    </div>
  );
}

export function App() {
  const [width, setWidth] = useState(window.innerWidth);
  useEffect(() => {
    const onResize = () => setWidth(window.innerWidth);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  if (width < MIN_WIDTH)
    return (
      <main class="notice">
        <p>Desktop browser required.</p>
        <p class="dim">BGP Tycoon needs a window at least {MIN_WIDTH} pixels wide.</p>
      </main>
    );
  return world.value ? <Game /> : <Start />;
}
