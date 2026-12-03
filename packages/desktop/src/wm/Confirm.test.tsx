import "../test/dom.ts";
import { afterEach, expect, mock, test } from "bun:test";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { Confirm } from "./Confirm.tsx";

afterEach(cleanup);

test("the box keeps the keyboard: after a click beside it, Enter and Escape still answer, Tab cycles inside, Alt+W reaches nothing behind", () => {
  const onOk = mock(() => {});
  const onCancel = mock(() => {});
  const behind = mock((_: KeyboardEvent) => {});
  window.addEventListener("keydown", behind);
  const r = render(
    <Confirm title="End day" onOk={onOk} onCancel={onCancel}>
      <p>End day 1?</p>
    </Confirm>,
  );
  const backdrop = r.container.querySelector(".modal-backdrop")!;
  // The click beside the box does not take the focus away from OK.
  expect(fireEvent.mouseDown(backdrop)).toBe(false);
  fireEvent.keyDown(document.body, { key: "Escape" });
  expect(onCancel).toHaveBeenCalledTimes(1);
  fireEvent.keyDown(document.body, { key: "Enter" });
  expect(onOk).toHaveBeenCalledTimes(1);
  const [close, ok, cancel] = [...r.container.querySelectorAll("button")];
  expect(document.activeElement).toBe(ok!);
  fireEvent.keyDown(ok!, { key: "Tab" });
  expect(document.activeElement).toBe(cancel!);
  fireEvent.keyDown(cancel!, { key: "Tab" });
  expect(document.activeElement).toBe(close!);
  fireEvent.keyDown(close!, { key: "Tab", shiftKey: true });
  expect(document.activeElement).toBe(cancel!);
  fireEvent.keyDown(document.body, { altKey: true, code: "KeyW" });
  expect(behind).not.toHaveBeenCalled();
  window.removeEventListener("keydown", behind);
});
