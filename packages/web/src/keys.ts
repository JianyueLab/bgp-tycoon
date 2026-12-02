import type { Speed } from "./protocol.ts";

export interface SpeedControl {
  getSpeed(): Speed;
  setSpeed(s: Speed): void;
}

const DIGIT_SPEED: Record<string, Speed> = { Digit1: 1, Digit2: 2, Digit3: 3, Numpad1: 1, Numpad2: 2, Numpad3: 3 };

function isTyping(t: EventTarget | null): boolean {
  if (!t || !("tagName" in t)) return false;
  const el = t as HTMLElement;
  return el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable === true;
}

/** Space toggles pause (resuming at the last running speed); 1/2/3 set speed. Returns an unbind function. */
export function bindKeys(target: EventTarget, ctl: SpeedControl): () => void {
  let resume: Speed = ctl.getSpeed() || 1;
  const onKey = (ev: Event) => {
    const e = ev as KeyboardEvent;
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || isTyping(e.target)) return;
    // Space activates a focused button or link; it must not also toggle the pause.
    if (e.code === "Space" && e.target instanceof Element && e.target.closest("button, a[href], [role=button]")) return;
    if (e.code === "Space") {
      e.preventDefault();
      const cur = ctl.getSpeed();
      if (cur === 0) ctl.setSpeed(resume);
      else {
        resume = cur;
        ctl.setSpeed(0);
      }
      return;
    }
    const s = DIGIT_SPEED[e.code];
    if (s !== undefined) {
      e.preventDefault();
      resume = s;
      ctl.setSpeed(s);
    }
  };
  target.addEventListener("keydown", onKey);
  return () => target.removeEventListener("keydown", onKey);
}
