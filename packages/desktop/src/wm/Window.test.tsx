import "../test/dom.ts";
import { afterEach, expect, test } from "bun:test";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { initialWm, wmReducer, type WmAction } from "./state.ts";
import { Window } from "./Window.tsx";

afterEach(cleanup);

test("a window that becomes focused takes keyboard focus from the one it was opened from, so Alt+W closes it", () => {
  let s = wmReducer(initialWm, { type: "open", app: "mail", title: "Mail" });
  s = wmReducer(s, { type: "open", app: "manual", title: "Manual" });
  const [mail, manual] = s.windows;
  const actions: WmAction[] = [];
  const both = (focused: number) => (
    <>
      <Window win={mail!} z={1} focused={focused === mail!.id} dispatch={(a) => actions.push(a)} scale={1}>
        <button type="button">manual link</button>
      </Window>
      <Window win={manual!} z={2} focused={focused === manual!.id} dispatch={(a) => actions.push(a)} scale={1}>
        <p>page</p>
      </Window>
    </>
  );
  const { rerender } = render(both(mail!.id));
  screen.getByText("manual link").focus();
  rerender(both(manual!.id));
  const manualEl = screen.getByRole("dialog", { name: "Manual" });
  expect(manualEl.contains(document.activeElement)).toBe(true);
  fireEvent.keyDown(document.activeElement!, { altKey: true, code: "KeyW" });
  expect(actions).toEqual([{ type: "close", id: manual!.id }]);
});

test("a focused window whose app already has focus inside keeps it there", () => {
  const s = wmReducer(initialWm, { type: "open", app: "terminal", title: "Terminal" });
  const win = s.windows[0]!;
  const { rerender } = render(
    <Window win={win} z={1} focused={false} dispatch={() => {}} scale={1}>
      <input aria-label="prompt" />
    </Window>,
  );
  screen.getByLabelText("prompt").focus();
  rerender(
    <Window win={win} z={1} focused dispatch={() => {}} scale={1}>
      <input aria-label="prompt" />
    </Window>,
  );
  expect(document.activeElement).toBe(screen.getByLabelText("prompt"));
});
