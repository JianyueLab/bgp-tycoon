import "../test/dom.ts";
import { afterEach, expect, test } from "bun:test";
import { act, cleanup, fireEvent, render, waitFor, within } from "@testing-library/react";
import type { MapView } from "../rpc.ts";
import { host, N, R1, R2, UP, UP_B, VIEW } from "../test/map.ts";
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

test("city view of a new game: sites, devices, the cabled upstream link and the IX fabric", async () => {
  const { container } = setup(() => directClient(testGame()).mapView());
  const city = await waitFor(() => ui().getByRole("group", { name: "City map" }));
  for (const site of [N.dc.name, `${N.ix.name} (${N.ix.short})`, UP.name, UP_B.name]) within(city).getByRole("img", { name: site });
  within(city).getByRole("button", { name: host(R1) });
  within(city).getByRole("button", { name: UP.hostname });
  // Unconfigured: the upstream link and the IX fabric's ports are up (lit) but carry nothing; the IX stays dark without our port.
  expect([...container.querySelectorAll(".map-link")].map((l) => l.getAttribute("data-load"))).toEqual(Array(1 + 2 + N.ix.members.length).fill("idle"));
  within(city).getByRole("button", { name: `fabric.${N.ix.domain}` });
  expect(container.querySelector(".map-site.ix")!.classList.contains("dark")).toBe(true);
});

test("clicking your router offers DCIM, ssh and Monitor; other routers offer none", async () => {
  const { calls } = setup(async () => structuredClone(VIEW));
  const r1 = await waitFor(() => ui().getByRole("button", { name: host(R1) }));
  await act(async () => fireEvent.click(r1));
  const menu = ui().getByRole("menu", { name: host(R1) });
  expect(within(menu).getAllByRole("menuitem").map((b) => b.textContent)).toEqual(["DCIM", "ssh", "Monitor", "Close"]);
  await act(async () => fireEvent.click(within(menu).getByRole("menuitem", { name: "DCIM" })));
  expect(ui().queryByRole("menu")).toBeNull();
  for (const item of ["ssh", "Monitor"]) {
    await act(async () => fireEvent.click(ui().getByRole("button", { name: host(R1) })));
    await act(async () => fireEvent.click(ui().getByRole("menuitem", { name: item })));
  }
  expect(calls).toEqual([`dcim ${R1}`, `ssh ${host(R1)}`, `monitor ${R1}`]);
  await act(async () => fireEvent.click(ui().getByRole("button", { name: UP.hostname })));
  const other = ui().getByRole("menu", { name: UP.hostname });
  expect(within(other).getAllByRole("menuitem").map((b) => b.textContent)).toEqual(["Close"]);
  within(other).getByText(`Operated by ${UP.name}`, { exact: false });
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
  expect(links[0]!.querySelector("title")!.textContent).toBe(`${R1} eth1 ↔ ${UP.id} eth1: 160 Mbps → / ← 380 Mbps of 1 Gbps (38%)`);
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
  within(map).getByText(`${host(R1)} · AS${N.asn}`);
  expect(container.querySelector(".map-note")!.textContent).toBe(`No router at the neighbour address: ${R1} lost (${VIEW.sessions[4]!.peer}, Idle)`);
  // The device menu works here too.
  await act(async () => fireEvent.keyDown(within(map).getByRole("button", { name: host(R2) }), { key: "Enter" }));
  ui().getByRole("menu", { name: host(R2) });
});

test("the map reloads when the game view changes", async () => {
  let day = 9;
  const { refresh } = setup(async () => ({ ...structuredClone(VIEW), day }));
  await waitFor(() => ui().getByText(`Day 9 · AS${N.asn}`));
  day = 10;
  refresh(1);
  await waitFor(() => ui().getByText(`Day 10 · AS${N.asn}`));
});
