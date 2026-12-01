import type { FromWorker, ToWorker } from "../protocol.ts";
import { TICKS_PER_SECOND } from "../protocol.ts";
import { createHandler } from "./handler.ts";

const handler = createHandler((m: FromWorker) => self.postMessage(m));
let timer: ReturnType<typeof setInterval> | null = null;
let timerSpeed = 0;

/** Run `tick()` every 1000 / ticksPerSecond ms while unpaused; restart when the speed changes. */
function syncTimer(): void {
  if (handler.speed === timerSpeed) return;
  timerSpeed = handler.speed;
  if (timer !== null) clearInterval(timer);
  timer = null;
  const tps = TICKS_PER_SECOND[handler.speed];
  if (tps > 0)
    timer = setInterval(() => {
      handler.tick();
      syncTimer();
    }, 1000 / tps);
}

self.onmessage = (ev: MessageEvent<ToWorker>) => {
  handler.onMessage(ev.data);
  syncTimer();
};
