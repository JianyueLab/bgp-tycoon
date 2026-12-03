import "../test/dom.ts";
import { afterEach, expect, test } from "bun:test";
import { cleanup, fireEvent, render } from "@testing-library/react";
import type { View } from "../rpc.ts";
import { Taskbar } from "./Taskbar.tsx";

afterEach(cleanup);

const view: View = { company: "Acme Net", day: 7, cash: 0, alert: false, unreadMail: 0, devices: [], mail: [], gameOver: false, guided: false, openTodos: 0, remindersDue: [], ending: null };
const due = [
  { id: "R-1", day: 7, note: "renew C-2" },
  { id: "R-2", day: 7, note: "order optics" },
];

test("no reminders today: no notice in the tray", () => {
  const r = render(<Taskbar windows={[]} focused={null} onWindow={() => {}} menu={[]} view={view} />);
  expect(r.queryByRole("button", { name: /reminder/ })).toBeNull();
  expect(r.queryByRole("status")).toBeNull();
});

test("reminders due today: tray icon and balloon open Calendar; closing the balloon keeps the icon until a new reminder", () => {
  const opened: number[] = [];
  const bar = (v: View) => <Taskbar windows={[]} focused={null} onWindow={() => {}} menu={[]} view={v} onReminders={() => opened.push(v.day)} />;
  const r = render(bar({ ...view, remindersDue: due }));
  const balloon = r.getByRole("status", { name: "Reminders for today" });
  expect(balloon.textContent).toContain("renew C-2");
  expect(balloon.textContent).toContain("order optics");
  fireEvent.click(r.getByRole("button", { name: "2 reminders for today" }));
  fireEvent.click(r.getByText("renew C-2"));
  expect(opened).toEqual([7, 7]);
  fireEvent.click(r.getByRole("button", { name: "Close" }));
  expect(r.queryByRole("status")).toBeNull();
  expect(r.getByRole("button", { name: "2 reminders for today" })).toBeDefined();
  r.rerender(bar({ ...view, remindersDue: [...due, { id: "R-3", day: 7, note: "call Dana" }] }));
  expect(r.getByRole("status").textContent).toContain("call Dana");
});
