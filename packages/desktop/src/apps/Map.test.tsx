import "../test/dom.ts";
import { afterEach, expect, test } from "bun:test";
import { act, cleanup, fireEvent, render, waitFor, within } from "@testing-library/react";
import type { MapView } from "../rpc.ts";
import { VIEW } from "../test/map.ts";
import { directClient, testGame } from "../test/util.ts";
import { MapApp } from "./Map.tsx";

afterEach(cleanup);
const ui = () => within(document.body);

function setup(load: () => Promise<MapView>) {
  const calls: string[] = [];
  const props = { onDcim: (d: string) => calls.push(`dcim ${d}`), onSsh: (h: string) => calls.push(`ssh ${h}`), onMonitor: (d: string) => calls.push(`monitor ${d}`) };
  const client = { mapView: load };
  const r = render(<MapApp client={client} view={0} {...props} />);
  return { ...r, calls, refresh: (n: number) => r.rerender(<MapApp client={client} view={n} {...props} />) };
}

test("city view of a new game: sites, devices and the cabled upstream link", async () => {
  const { container } = setup(() => directClient(testGame()).mapView());
  const city = await waitFor(() => ui().getByRole("group", { name: "City map" }));
  for (const site of ["City1 Datacenter", "City1-IX", "Upstream A", "Upstream B"]) within(city).getByRole("img", { name: site });
  within(city).getByRole("button", { name: "r1.city1" });
  within(city).getByRole("button", { name: "border1.upstream-a" });
  // Unconfigured: the link is up (lit) but carries nothing.
  expect([...container.querySelectorAll(".map-link")].map((l) => l.getAttribute("data-load"))).toEqual(["idle"]);
  expect(container.querySelector(".map-site.ix")!.classList.contains("dark")).toBe(true);
});

test("clicking your router offers DCIM, ssh and Monitor; other routers offer none", async () => {
  const { calls } = setup(async () => structuredClone(VIEW));
  const r1 = await waitFor(() => ui().getByRole("button", { name: "r1.city1" }));
  await act(async () => fireEvent.click(r1));
  const menu = ui().getByRole("menu", { name: "r1.city1" });
  expect(within(menu).getAllByRole("menuitem").map((b) => b.textContent)).toEqual(["DCIM", "ssh", "Monitor", "Close"]);
  await act(async () => fireEvent.click(within(menu).getByRole("menuitem", { name: "DCIM" })));
  expect(ui().queryByRole("menu")).toBeNull();
  for (const item of ["ssh", "Monitor"]) {
    await act(async () => fireEvent.click(ui().getByRole("button", { name: "r1.city1" })));
    await act(async () => fireEvent.click(ui().getByRole("menuitem", { name: item })));
  }
  expect(calls).toEqual(["dcim r1", "ssh r1.city1", "monitor r1"]);
  await act(async () => fireEvent.click(ui().getByRole("button", { name: "border1.upstream-a" })));
  const other = ui().getByRole("menu", { name: "border1.upstream-a" });
  expect(within(other).getAllByRole("menuitem").map((b) => b.textContent)).toEqual(["Close"]);
  within(other).getByText(/Operated by Upstream A/);
  await act(async () => fireEvent.keyDown(other, { key: "Escape" }));
  expect(ui().queryByRole("menu")).toBeNull();
});

test("links are coloured by utilisation and carry traffic dots in each direction", async () => {
  const { container } = setup(async () => structuredClone(VIEW));
  await waitFor(() => ui().getByRole("group", { name: "City map" }));
  const links = [...container.querySelectorAll(".map-link")];
  expect(links.map((l) => l.getAttribute("data-load"))).toEqual(["low", "down"]);
  // 16% one way, 38% the other: one dot and two.
  expect(links[0]!.querySelectorAll(".map-dot").length).toBe(3);
  expect(links[1]!.querySelectorAll(".map-dot").length).toBe(0);
  expect(links[0]!.querySelector("title")!.textContent).toBe("r1 eth1 ↔ upa eth1: 160 Mbps → / ← 380 Mbps of 1 Gbps (38%)");
});

test("logical view: session edges coloured by state and labelled with prefix counts", async () => {
  const { container } = setup(async () => structuredClone(VIEW));
  const tab = await waitFor(() => ui().getByRole("tab", { name: "Logical" }));
  await act(async () => fireEvent.click(tab));
  const map = ui().getByRole("group", { name: "Logical map" });
  const edges = [...map.querySelectorAll(".map-session")];
  expect(edges.map((e) => [e.getAttribute("data-state"), e.querySelector("text")!.textContent])).toEqual([
    ["partial", "↓18 ↑1"],
    ["up", "↓3 ↑18"],
  ]);
  within(map).getByText("r1.city1 · AS64512");
  expect(container.querySelector(".map-note")!.textContent).toBe("No router at the neighbour address: r1 lost (198.51.100.0, Idle)");
  // The device menu works here too.
  await act(async () => fireEvent.keyDown(within(map).getByRole("button", { name: "r2.city1" }), { key: "Enter" }));
  ui().getByRole("menu", { name: "r2.city1" });
});

test("the map reloads when the game view changes", async () => {
  let day = 9;
  const { refresh } = setup(async () => ({ ...structuredClone(VIEW), day }));
  await waitFor(() => ui().getByText("Day 9 · AS64512"));
  day = 10;
  refresh(1);
  await waitFor(() => ui().getByText("Day 10 · AS64512"));
});
