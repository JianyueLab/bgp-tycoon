import { afterAll, beforeAll, expect, test } from "bun:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";
import type { Speed } from "./protocol.ts";
import { bindKeys } from "./keys.ts";

beforeAll(() => GlobalRegistrator.register());
afterAll(() => GlobalRegistrator.unregister());

function press(code: string, target: EventTarget = window): KeyboardEvent {
  const ev = new KeyboardEvent("keydown", { code, key: code === "Space" ? " " : code.replace("Digit", ""), bubbles: true, cancelable: true });
  target.dispatchEvent(ev);
  return ev;
}

test("Space toggles pause and 1/2/3 set speed", () => {
  let speed = 1 as Speed;
  const calls: Speed[] = [];
  const unbind = bindKeys(window, {
    getSpeed: () => speed,
    setSpeed: (s) => {
      calls.push(s);
      speed = s;
    },
  });
  const space = press("Space");
  expect(space.defaultPrevented).toBe(true);
  expect(speed).toBe(0);
  press("Digit3");
  expect(speed).toBe(3);
  press("Space");
  expect(speed).toBe(0);
  press("Space"); // resumes at the last running speed
  expect(speed).toBe(3);
  press("Digit2");
  press("Digit1");
  expect(calls).toEqual([0, 3, 0, 3, 2, 1]);

  // Typing in a text field does not change speed.
  const input = document.createElement("input");
  document.body.appendChild(input);
  press("Digit3", input);
  press("Space", input);
  expect(speed).toBe(1);

  // Space on a focused button, link or role=button activates it and leaves the pause alone; digits still work.
  const button = document.createElement("button");
  const link = document.createElement("a");
  link.href = "#x";
  const role = document.createElement("div");
  role.setAttribute("role", "button");
  const inner = document.createElement("span");
  role.appendChild(inner);
  document.body.append(button, link, role);
  for (const el of [button, link, inner]) {
    const ev = press("Space", el);
    expect(ev.defaultPrevented).toBe(false);
  }
  expect(speed).toBe(1);
  press("Digit2", button);
  expect(speed).toBe(2);
  press("Digit1");

  unbind();
  press("Digit2");
  expect(speed).toBe(1);
});
