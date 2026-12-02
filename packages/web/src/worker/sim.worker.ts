import type { FromWorker, ToWorker } from "../protocol.ts";
import { DAYS_PER_SECOND } from "../protocol.ts";
import { createHandler } from "./handler.ts";

const handler = createHandler((m: FromWorker) => self.postMessage(m));
let timer: ReturnType<typeof setInterval> | null = null;
let timerSpeed = 0;

/** Run `tick()` every 1000 / daysPerSecond ms while unpaused; restart when the speed changes. */
function syncTimer(): void {
  if (handler.speed === timerSpeed) return;
  timerSpeed = handler.speed;
  clearInterval(timer ?? undefined);
  timer = null;
  const dps = DAYS_PER_SECOND[handler.speed];
  if (dps > 0)
    timer = setInterval(() => {
      handler.tick();
      syncTimer();
    }, 1000 / dps);
}

self.onmessage = (ev: MessageEvent<ToWorker>) => {
  handler.onMessage(ev.data);
  syncTimer();
};
