import "../test/dom.ts";
import { afterEach, expect, test } from "bun:test";
import { act, cleanup, fireEvent, render, waitFor, within } from "@testing-library/react";
import { m2Done } from "../../../game/src/playkit.ts";
import type { Client, DcView, GameApi } from "../rpc.ts";
import { directClient, testGame } from "../test/util.ts";
import { Dcim } from "./Dcim.tsx";

afterEach(cleanup);
const ui = () => within(document.body);
const status = () => ui().getByRole("status").textContent;

function setup(game: GameApi = testGame(), client: Pick<Client, "dcView" | "dcAct"> = directClient(game)) {
  const help: string[] = [];
  const props = { client, onHelp: (slug: string, anchor?: string) => help.push(`${slug}#${anchor ?? ""}`) };
  const r = render(<Dcim {...props} view={game.view()} />);
  /** Re-renders with the current game view, as the desktop does after every change. */
  const refresh = () => act(async () => r.rerender(<Dcim {...props} view={game.view()} />));
  return { ...r, game, help, refresh };
}

/** Presses on `from`, moves the pointer, releases on `to`. */
async function dragTo(from: Element, to: Element) {
  await act(async () => {
    fireEvent.pointerDown(from, { button: 0, clientX: 10, clientY: 10 });
    fireEvent.pointerMove(window, { clientX: 60, clientY: 60 });
    fireEvent.pointerUp(to, { clientX: 60, clientY: 60 });
  });
}

const click = (el: Element) => act(async () => fireEvent.click(el));

test("floor plan → rack elevation → front panel; a port shows its optic and link state", async () => {
  const { help } = setup();
  const floor = await waitFor(() => ui().getByRole("group", { name: "Floor plan" }));
  expect(within(floor).getAllByRole("button").map((b) => b.getAttribute("aria-label"))).toEqual(["Rack 1", "Rack 2"]);
  expect(floor.textContent).toContain("p1");
  await click(within(floor).getByRole("button", { name: "Rack 1" }));
  const elevation = ui().getByRole("group", { name: "Rack 1 elevation" });
  // U1 is at the bottom: U1's slot sits below U42's.
  const y = (u: number) => Number(within(elevation).getByLabelText(`U${u} free`).getAttribute("y"));
  expect(y(1)).toBeGreaterThan(y(42));
  expect(ui().getAllByRole("meter").map((m) => m.getAttribute("aria-label"))).toEqual(["Feed A", "Feed B"]);
  expect(ui().getByRole("group", { name: "Panel p1" })).toBeTruthy();
  await click(within(elevation).getByRole("button", { name: "r1 U20" }));
  expect(ui().getByRole("navigation", { name: "Location" }).textContent).toBe("Floor › Rack 1 › r1");
  await click(ui().getByRole("button", { name: "r1 eth1" }));
  const details = ui().getByLabelText("Details");
  expect(details.textContent).toContain("Optic: SFP+-10G-LR");
  expect(details.querySelector(".badge.up")!.textContent).toMatch(/^up, -\d+\.\d dBm$/);
  expect(details.textContent).toContain("Far end: upstream:A (xc-upa)");
  await click(within(details).getByRole("button", { name: "?" }));
  expect(help).toEqual(["dc-cabling#link-state"]);
});

test("the second router: install with a host name, feed PSUs, insert optics, cable through both panels", async () => {
  const game = testGame();
  game.order("city1", [
    { item: { kind: "device", model: "r-small" }, qty: 1 },
    { item: { kind: "optic", optic: "SFP+-10G-LR" }, qty: 3 },
    { item: { kind: "cable", fibre: "SMF", lengthM: 3 }, qty: 3 },
  ]);
  for (let i = 0; i < 3; i++) game.endDay();
  const { refresh } = setup(game);
  await click(await waitFor(() => ui().getByRole("button", { name: "Rack 2" })));
  const inventory = ui().getByRole("list", { name: "Inventory" });
  expect(within(inventory).getAllByRole("listitem").map((l) => l.textContent)).toEqual(["1 × r-small", "3 × SFP+-10G-LR", "3 × SMF patch cable, 3 m"]);

  await dragTo(within(inventory).getByText("1 × r-small"), ui().getByLabelText("U20 free"));
  const install = ui().getByRole("dialog", { name: "Install device" });
  const hostName = within(install).getByLabelText("Host name") as HTMLInputElement;
  expect(hostName.value).toBe("r2");
  // A refused action keeps the dialog open and shows the game's reason.
  fireEvent.change(hostName, { target: { value: "r1" } });
  await click(within(install).getByRole("button", { name: "Install" }));
  expect(status()).toBe("Install r-small as r1 in rack2 U20: r1 is already racked");
  expect(ui().getByRole("dialog", { name: "Install device" })).toBeTruthy();
  fireEvent.change(hostName, { target: { value: "r2" } });
  await click(within(install).getByRole("button", { name: "Install" }));
  expect(status()).toBe("Install r-small as r2 in rack2 U20: done.");
  await refresh();
  expect(ui().getByRole("navigation", { name: "Location" }).textContent).toBe("Floor › Rack 2 › r2");
  expect(game.view().devices.map((d) => d.id)).toEqual(["r1", "r2"]);

  for (const [psu, feed] of [[1, "A"], [2, "B"]] as const) {
    await click(ui().getByRole("button", { name: `r2 PSU ${psu}` }));
    await click(within(ui().getByLabelText("Details")).getByRole("button", { name: `Feed ${feed}` }));
    await refresh();
  }
  expect(ui().getByRole("button", { name: "r2 PSU 2" }).textContent).toContain("B");

  for (const dev of ["r2", "r1"]) {
    await click(ui().getByRole("button", { name: `${dev} eth3` }));
    await click(within(ui().getByLabelText("Details")).getByRole("button", { name: /^Insert SFP\+-10G-LR/ }));
    await refresh();
  }
  expect(status()).toBe("Insert SFP+-10G-LR into r1 eth3: done.");

  const cable = async (from: string, to: string) => {
    await dragTo(ui().getByRole("button", { name: from }), ui().getByRole("button", { name: to }));
    const dialog = ui().getByRole("dialog", { name: "Connect cable" });
    expect((within(dialog).getByLabelText("Cable") as HTMLSelectElement).value).toBe(JSON.stringify({ kind: "cable", fibre: "SMF", lengthM: 3 }));
    await click(within(dialog).getByRole("button", { name: "Connect" }));
    await refresh();
  };
  await cable("r1 eth3", "p1 port 5");
  await cable("p1 port 5", "p2 port 5");
  await cable("r2 eth3", "p2 port 5");
  await click(ui().getByRole("button", { name: "r2 eth3" }));
  expect(ui().getByLabelText("Details").textContent).toContain("Far end: r1 eth3");
  expect(ui().getByLabelText("Details").querySelector(".badge.up")).not.toBeNull();

  // The connection table finds the three cables by device and port; all three carry the lit link.
  fireEvent.change(ui().getByLabelText("Search connections"), { target: { value: "p2:5" } });
  let rows = within(ui().getByRole("table", { name: "Connections" })).getAllByRole("row").slice(1);
  expect(rows.map((r) => r.querySelector("td:nth-child(2)")!.textContent + " → " + r.querySelector("td:nth-child(3)")!.textContent)).toEqual(["p1 port 5 → p2 port 5", "r2 eth3 → p2 port 5"]);
  fireEvent.change(ui().getByLabelText("Search connections"), { target: { value: "eth3" } });
  rows = within(ui().getByRole("table", { name: "Connections" })).getAllByRole("row").slice(1);
  expect(rows.length).toBe(2);
  expect(rows.every((r) => r.querySelector(".badge.up"))).toBe(true);
  expect(game.dcView().links.find((l) => l.key === "r1:eth3|r2:eth3")?.up).toBe(true);
});

test("removing an optic and a cable return them to the inventory; no stock, no cable", async () => {
  const { refresh } = setup();
  await click(await waitFor(() => ui().getByRole("button", { name: "Rack 1" })));
  await click(ui().getByRole("button", { name: "r1 U20" }));
  await click(ui().getByRole("button", { name: "r1 eth1" }));
  await click(ui().getByRole("button", { name: "Remove optic" }));
  await refresh();
  expect(ui().getByRole("list", { name: "Inventory" }).textContent).toBe("1 × SFP+-10G-LR");
  await click(ui().getByRole("button", { name: "r1 eth1" }));
  expect(ui().getByLabelText("Details").querySelector(".badge.down")!.textContent).toBe("down: no optic, LOS");
  await click(within(ui().getByRole("table", { name: "Connections" })).getByRole("button", { name: "Remove" }));
  await refresh();
  expect(ui().getByRole("list", { name: "Inventory" }).textContent).toBe("1 × SFP+-10G-LR1 × SMF patch cable, 3 m");
  expect(ui().getByText("No cables.")).toBeTruthy();
  // The returned cable patches r1 eth1 to p1 port 3; then none is left for the next one.
  await dragTo(ui().getByRole("button", { name: "r1 eth1" }), ui().getByRole("button", { name: "p1 port 3" }));
  await click(ui().getByRole("button", { name: "Connect" }));
  await refresh();
  await dragTo(ui().getByRole("button", { name: "r1 eth2" }), ui().getByRole("button", { name: "p1 port 3" }));
  expect(ui().getByText("No patch cables in inventory. Order some in the Catalogue.")).toBeTruthy();
  await click(ui().getByRole("button", { name: "Cancel" }));
  expect(ui().queryByRole("dialog")).toBeNull();
});

test("a cancelled drag drops nothing and leaves no ghost", async () => {
  setup();
  await click(await waitFor(() => ui().getByRole("button", { name: "Rack 1" })));
  await click(ui().getByRole("button", { name: "r1 U20" }));
  await act(async () => {
    fireEvent.pointerDown(ui().getByRole("button", { name: "r1 eth3" }), { button: 0, clientX: 10, clientY: 10 });
    fireEvent.pointerMove(window, { clientX: 60, clientY: 60 });
  });
  expect(document.querySelector(".drag-ghost")).not.toBeNull();
  await act(async () => {
    fireEvent.pointerCancel(window);
    fireEvent.pointerUp(ui().getByRole("button", { name: "p1 port 5" }), { clientX: 60, clientY: 60 });
  });
  expect(document.querySelector(".drag-ghost")).toBeNull();
  expect(ui().queryByRole("dialog")).toBeNull();
});

test("a cross-connect move is a remote hands ticket listed under Remote hands", async () => {
  setup();
  await click(await waitFor(() => ui().getByRole("button", { name: "Rack 1" })));
  await click(ui().getByRole("button", { name: "p1 port 1" }));
  const details = ui().getByLabelText("Details");
  expect(details.textContent).toContain("Cross-connect xc-upa to upstream:A");
  fireEvent.change(within(details).getByLabelText("Move cross-connect to"), { target: { value: "p2:1" } });
  await click(within(details).getByRole("button", { name: "Order move (remote hands)" }));
  expect(status()).toMatch(/^Remote hands ticket rh1 opened: Move cross-connect xc-upa to p2 port 1\. Due day \d+\.$/);
  await click(ui().getByRole("tab", { name: "Remote hands" }));
  const row = within(ui().getByRole("table", { name: "Remote hands tickets" })).getAllByRole("row")[1]!;
  expect(row.textContent).toMatch(/^rh1Move cross-connect xc-upa to p2 port 1day \d+open$/);
});

test("a customer's circuit waits in the meet-me room until it is delivered onto a free panel port", async () => {
  const game = m2Done(1);
  game.endDay();
  game.quote("E-1", { portMbps: 1000, commitMbps: 200, commitRate: 6, burstRate: 7.8, termMonths: 12, deliveryDays: 15 });
  game.endDay();
  game.sendLoa(game.businessView().customers[0]!.contract!);
  const { refresh } = setup(game);
  await click(await waitFor(() => ui().getByRole("button", { name: "Rack 1" })));
  const cross = within(ui().getByRole("table", { name: "Cross-connects" })).getAllByRole("row").at(-1)!;
  expect(cross.textContent).toBe("xc-cust-c1customer:c1not yet: pick a free panel port");
  await click(ui().getByRole("button", { name: "p1 port 5" }));
  const details = ui().getByLabelText("Details");
  expect(details.textContent).toContain("Cross-connect xc-cust-c1 to customer:c1 is in the meet-me room.");
  await click(within(details).getByRole("button", { name: "Deliver xc-cust-c1 here (remote hands)" }));
  expect(status()).toMatch(/^Remote hands ticket (rh\d+) opened: Move cross-connect xc-cust-c1 to p1 port 5\. Due day \d+\.$/);
  await refresh();
  const rh = /ticket (rh\d+)/.exec(status()!)![1];
  expect(within(ui().getByLabelText("Details")).getByText(`Ordered (${rh}).`)).toBeTruthy();
  expect(within(ui().getByRole("table", { name: "Cross-connects" })).getAllByRole("row").at(-1)!.textContent).toBe(`xc-cust-c1customer:c1not yet (${rh} open)`);
});

test("a tripped feed shows in the floor plan and can be reset from the rack", async () => {
  const game = testGame();
  const real = directClient(game);
  const client: Pick<Client, "dcView" | "dcAct"> = {
    dcAct: real.dcAct,
    dcView: async (): Promise<DcView> => {
      const v = await real.dcView();
      v.power.feeds = v.power.feeds.map((f) => (f.rack === "rack1" && f.feed === "A" ? { ...f, live: false, tripped: true } : f));
      return v;
    },
  };
  setup(game, client);
  const rack1 = await waitFor(() => ui().getByRole("button", { name: "Rack 1" }));
  expect(rack1.classList.contains("tripped")).toBe(true);
  expect(rack1.textContent).toContain("A: TRIPPED");
  await click(rack1);
  await click(ui().getByRole("button", { name: "Reset feed A" }));
  expect(status()).toBe("Reset feed A in rack1: done.");
});
