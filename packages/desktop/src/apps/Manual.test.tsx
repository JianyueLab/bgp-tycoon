import "../test/dom.ts";
import { afterEach, expect, test } from "bun:test";
import { t } from "@bgp-tycoon/i18n";
import { page, SECTIONS } from "@bgp-tycoon/manual";
import { act, cleanup, fireEvent, render, within } from "@testing-library/react";
import { LocaleContext } from "../i18n.tsx";
import { Manual } from "./Manual.tsx";

afterEach(cleanup);
const ui = () => within(document.body);
const title = () => document.querySelector(".manual-page h1")?.textContent;

test("contents list every section; clicking a page shows it; Back returns", () => {
  render(<Manual />);
  expect(title()).toBe(page("getting-started")!.title);
  const nav = ui().getByRole("navigation", { name: "Contents" });
  expect([...nav.querySelectorAll("h3")].map((h) => h.textContent)).toEqual([...SECTIONS]);
  fireEvent.click(within(nav).getByRole("button", { name: "DCIM" }));
  expect(title()).toBe("DCIM");
  expect(within(nav).getByRole("button", { name: "DCIM" }).getAttribute("aria-current")).toBe("page");
  expect(document.querySelector(".manual-page .muted")!.textContent).toBe("man dcim");
  fireEvent.click(ui().getByRole("button", { name: "Back" }));
  expect(title()).toBe(page("getting-started")!.title);
  expect((ui().getByRole("button", { name: "Back" }) as HTMLButtonElement).disabled).toBe(true);
});

test("internal links open the linked page and anchor", () => {
  const scrolled: string[] = [];
  const orig = HTMLElement.prototype.scrollIntoView;
  HTMLElement.prototype.scrollIntoView = function (this: HTMLElement) {
    scrolled.push(this.getAttribute("data-anchor") ?? "");
  };
  try {
    render(<Manual slug="app-dcim" />);
    fireEvent.click(ui().getByRole("link", { name: "Cabling" }));
    expect(title()).toBe(page("dc-cabling")!.title);
    expect(scrolled).toEqual(["link-state"]);
  } finally {
    HTMLElement.prototype.scrollIntoView = orig;
  }
});

test("search lists matching pages with a snippet; picking one opens it", () => {
  render(<Manual />);
  fireEvent.change(ui().getByLabelText("Search the manual"), { target: { value: "remote hands" } });
  const results = ui().getByRole("navigation", { name: "Search results" });
  const first = within(results).getAllByRole("button")[0]!;
  expect(first.textContent).toBe(page("remote-hands")!.title);
  expect(results.querySelector("small")!.textContent!.toLowerCase()).toContain("remote");
  fireEvent.click(first);
  expect(title()).toBe(page("remote-hands")!.title);
  fireEvent.change(ui().getByLabelText("Search the manual"), { target: { value: "zzzz qqqq" } });
  expect(ui().getByText("No pages match.")).toBeTruthy();
});

test("a new nav value navigates to the requested page again", async () => {
  const r = render(<Manual slug="app-monitor" nav="1" />);
  expect(title()).toBe("Monitor");
  fireEvent.click(ui().getByRole("link", { name: "Transit" }));
  expect(title()).not.toBe("Monitor");
  await act(async () => r.rerender(<Manual slug="app-monitor" nav="2" />));
  expect(title()).toBe("Monitor");
});

test("pages follow the locale; an untranslated page shows the fallback notice", () => {
  const notice = () => document.querySelector(".manual-fallback");
  const r = render(<Manual />);
  expect(notice()).toBeNull();
  r.rerender(
    <LocaleContext value="ja">
      <Manual />
    </LocaleContext>,
  );
  const ja = page("getting-started", "ja")!;
  expect(title()).toBe(ja.title);
  expect(notice() !== null).toBe(ja.fallback);
  if (ja.fallback) expect(notice()!.textContent).toBe(t("ja", "manual.fallback"));
});
