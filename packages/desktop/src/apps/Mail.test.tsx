import "../test/dom.ts";
import { afterEach, expect, test } from "bun:test";
import { cleanup, fireEvent, render, within } from "@testing-library/react";
import type { MailView } from "../rpc.ts";
import { Mail, reflow, threads } from "./Mail.tsx";

afterEach(cleanup);
const ui = () => within(document.body);

const msg = (id: string, thread: string, day: number, read: boolean, subject = id): MailView => ({
  id,
  thread,
  day,
  from: `Sender ${id} <${id}@example>`,
  to: "noc@example",
  subject,
  body: `body ${id}`,
  read,
});

test("threads group messages and sort by latest activity", () => {
  const ts = threads([msg("a1", "a", 1, true, "Alpha"), msg("b1", "b", 2, false, "Beta"), msg("a2", "a", 3, false, "Re: Alpha")]);
  expect(ts.map((t) => [t.id, t.subject, t.messages.length, t.unread, t.day])).toEqual([
    ["a", "Alpha", 2, 1, 3],
    ["b", "Beta", 1, 1, 2],
  ]);
  expect(threads([])).toEqual([]);
});

test("reflow joins hard-wrapped prose and list items; tables, commands and signatures stay", () => {
  const long = "x".repeat(70);
  const body = [
    `Hello, ${long}`,
    "rest of the paragraph.",
    "",
    `1. Order it ${long}`,
    "   for r2's eth2.",
    `2. Rack it ${long}`,
    "",
    "            IPv4               IPv6",
    "  Link net  198.51.100.0/31    2001:db8:ffff::/127",
    "",
    `Run this ${long}`,
    "  traceroute 192.0.2.1",
    "",
    "Thanks!",
    "Dana",
  ].join("\n");
  expect(reflow(body).split("\n")).toEqual([
    `Hello, ${long} rest of the paragraph.`,
    "",
    `1. Order it ${long} for r2's eth2.`,
    `2. Rack it ${long}`,
    "",
    "            IPv4               IPv6",
    "  Link net  198.51.100.0/31    2001:db8:ffff::/127",
    "",
    `Run this ${long}`,
    "  traceroute 192.0.2.1",
    "",
    "Thanks!",
    "Dana",
  ]);
});

test("list marks unread threads; opening a thread shows it and marks its unread messages read", () => {
  const read: string[] = [];
  const mail = [msg("a1", "a", 1, true, "Alpha"), msg("b1", "b", 1, false, "Beta"), msg("a2", "a", 2, false, "Re: Alpha")];
  const { container } = render(<Mail mail={mail} onRead={(id) => read.push(id)} />);
  expect(container.querySelector(".mail-header")!.textContent).toBe("Inbox — 2 threads, 2 unread");
  const rows = ui().getAllByRole("option");
  expect(rows.map((r) => r.textContent)).toEqual(["Sender a2Alpha (2)Day 2", "Sender b1BetaDay 1"]);
  expect(rows.map((r) => r.classList.contains("unread"))).toEqual([true, true]);
  expect(ui().getByText("Select a thread to read it.")).toBeTruthy();
  fireEvent.click(rows[0]!);
  expect(read).toEqual(["a2"]);
  const articles = container.querySelectorAll(".mail-message");
  expect([...articles].map((a) => a.querySelector("pre")!.textContent)).toEqual(["body a1", "body a2"]);
  expect(articles[0]!.textContent).toContain("From: Sender a1 <a1@example>");
});
