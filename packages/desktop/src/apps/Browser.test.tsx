import "../test/dom.ts";
import { afterEach, expect, test } from "bun:test";
import { decodeState, encodeState, transferOwnership, unlockAcquisition, unlockSecondCity } from "@bgp-tycoon/game";
import { act, cleanup, fireEvent, render, waitFor, within } from "@testing-library/react";
import { directClient, N, testGame, UP, UP_B } from "../test/util.ts";
import { Browser, normalizeAddress } from "./Browser.tsx";
import { parseAsns } from "./browser/RirPortal.tsx";

afterEach(cleanup);
const ui = () => within(document.body);
const rows = (name: string) => within(ui().getByRole("table", { name })).getAllByRole("row").slice(1);
const LONG = "Hosting platform expansion: 180 customer VMs need public addresses this quarter.";

/** Types `address` into the address bar and presses Go. */
async function visit(address: string) {
  fireEvent.change(ui().getByRole("textbox", { name: "Address" }), { target: { value: address } });
  await act(async () => fireEvent.click(ui().getByRole("button", { name: "Go" })));
}
const section = (name: string) => act(async () => fireEvent.click(ui().getByRole("button", { name })));

test("addresses: scheme, path, case and trailing dot are dropped", () => {
  expect(normalizeAddress(" HTTPS://Portal.RIR.example/ROAs?x=1 ")).toBe("portal.rir.example");
  expect(normalizeAddress("portal.rir.example.")).toBe("portal.rir.example");
  expect(normalizeAddress("")).toBe("about:home");
  expect(parseAsns("AS65001, 65002 as65003")).toEqual([65001, 65002, 65003]);
  expect(parseAsns("")).toEqual([]);
  expect(parseAsns("AS-FOO")).toBeNull();
});

test("bookmarks list the three kinds of site; an unknown address is not found; Back returns", async () => {
  const game = testGame();
  render(<Browser client={directClient(game)} view={game.view()} />);
  const list = await waitFor(() => {
    const items = within(ui().getByRole("article", { name: "Bookmarks" })).getAllByRole("listitem");
    expect(items.length).toBe(4);
    return items;
  });
  expect(list.map((li) => li.querySelector("button")!.textContent)).toEqual(["portal.rir.example", `portal.${UP.domain}`, `portal.${UP_B.domain}`, `my.${N.ix.domain}`]);
  await visit("www.example.com");
  expect(ui().getByRole("article", { name: "Server not found" }).textContent).toContain("www.example.com");
  await act(async () => fireEvent.click(ui().getByRole("button", { name: "Back" })));
  expect(ui().getByRole("article", { name: "Bookmarks" })).toBeTruthy();
  expect((ui().getByRole("button", { name: "Back" }) as HTMLButtonElement).disabled).toBe(true);
});

test("RIR portal: apply, then the application is listed in review; refusals show the RIR's message", async () => {
  const game = testGame();
  const client = directClient(game);
  const r = render(<Browser client={client} view={game.view()} url="portal.rir.example" />);
  const allocations = await waitFor(() => rows("Allocations"));
  expect(allocations.map((row) => row.textContent)).toEqual([`${N.prefix4}openingyesyes`, `${N.prefix6}openingyesyes`]);
  expect(ui().getByText("No applications.")).toBeTruthy();
  const form = ui().getByRole("form", { name: "Apply for addresses" });
  fireEvent.change(within(form).getByRole("textbox"), { target: { value: LONG } });
  expect(form.textContent).toContain(`${LONG.length} characters (at least 40)`);
  await act(async () => fireEvent.click(within(form).getByRole("button", { name: "Submit application" })));
  expect(ui().getByRole("status").textContent).toBe("Application submitted. We will answer by mail.");
  expect(client.calls.find((c) => c.method === "rirApply")!.args).toEqual([4, 24, LONG]);
  r.rerender(<Browser client={client} view={game.view()} url="portal.rir.example" />);
  await waitFor(() => expect(rows("Applications")[0]!.textContent).toMatch(/^rir1IPv4 \/24day 1in review, answer by day \d+$/));

  await section("IRR objects");
  const create = ui().getByRole("form", { name: "Create route object" });
  fireEvent.change(within(create).getAllByRole("textbox")[0]!, { target: { value: "10.0.0.0/24" } });
  await act(async () => fireEvent.click(within(create).getByRole("button", { name: "Create route object" })));
  expect(ui().getByRole("status").textContent).toBe("10.0.0.0/24 is not inside your allocations");
  expect(ui().getByRole("status").classList.contains("error")).toBe(true);
});

test("RIR portal: with only a ROA for another origin the route object is RPKI invalid; the as-set saves", async () => {
  const game = testGame();
  const client = directClient(game);
  render(<Browser client={client} view={game.view()} url="portal.rir.example" />);
  await waitFor(() => rows("Allocations"));
  await section("ROAs");
  const form = ui().getByRole("form", { name: "Create ROA" });
  const [prefix, , asn] = within(form).getAllByRole("textbox");
  fireEvent.change(prefix!, { target: { value: `${N.prefix4}` } });
  fireEvent.change(asn!, { target: { value: "AS65000" } });
  await act(async () => fireEvent.click(within(form).getByRole("button", { name: "Create ROA" })));
  expect(ui().getByRole("status").textContent).toBe(`ROA for ${N.prefix4} created.`);
  await waitFor(() => expect(rows("ROAs").length).toBe(3));
  expect(rows("ROAs")[2]!.textContent).toBe(`${N.prefix4}/24AS65000youRemove`);
  // Your own ROA still covers the route, so it stays valid.
  await section("IRR objects");
  await waitFor(() => expect(rows("Route objects")[0]!.textContent).toBe(`route${N.prefix4}AS${N.asn}RPKI validyouRemove`));
  // Without it, only the AS65000 ROA covers the prefix: invalid.
  await section("ROAs");
  await act(async () => fireEvent.click(within(rows("ROAs")[0]!).getByRole("button", { name: "Remove" })));
  expect(ui().getByRole("status").textContent).toBe(`ROA for ${N.prefix4} removed.`);
  await section("IRR objects");
  await waitFor(() => expect(rows("Route objects")[0]!.textContent).toBe(`route${N.prefix4}AS${N.asn}RPKI invalidyouRemove`));
  expect(rows("Route objects")[1]!.textContent).toContain("route6");

  const asSet = ui().getByRole("form", { name: "as-set members" });
  fireEvent.change(within(asSet).getByRole("textbox"), { target: { value: "AS65002 AS65001" } });
  await act(async () => fireEvent.click(within(asSet).getByRole("button", { name: "Save as-set" })));
  expect(ui().getByRole("status").textContent).toBe(`AS${N.asn}:AS-CUSTOMERS saved.`);
  expect(game.registryView().asSet.members).toEqual([65001, 65002]);
  await waitFor(() => expect((within(asSet).getByRole("textbox") as HTMLInputElement).value).toBe("AS65001, AS65002"));
  fireEvent.change(within(asSet).getByRole("textbox"), { target: { value: "AS-FOO" } });
  await act(async () => fireEvent.click(within(asSet).getByRole("button", { name: "Save as-set" })));
  expect(ui().getByRole("status").textContent).toBe("Members must be AS numbers, e.g. AS65001, AS65002");
});

test("RIR portal: objects a customer maintains have no Remove button", async () => {
  const game = testGame();
  const s = decodeState(game.save());
  s.registry.routes.push({ prefix: "192.0.2.0/24", origin: 65001, holder: "cust1" });
  game.load(encodeState(s));
  render(<Browser client={directClient(game)} view={game.view()} url="portal.rir.example" />);
  await waitFor(() => rows("Allocations"));
  await section("IRR objects");
  const row = rows("Route objects")[2]!;
  expect(row.textContent).toBe("route192.0.2.0/24AS65001no ROAcust1");
  expect(within(row).queryByRole("button")).toBeNull();
});

test("supplier portal: port state, price list, and after a month its bill", async () => {
  const game = testGame();
  for (let i = 0; i < 28; i++) game.endDay();
  render(<Browser client={directClient(game)} view={game.view()} url={`https://portal.${UP.domain}/`} />);
  const site = await waitFor(() => ui().getByRole("article", { name: `${UP.name} (AS${UP.asn})` }));
  // The port state comes with the supplier list; contract and bill come from the finance view, which the portal
  // loads only after it opens, so wait for those.
  await waitFor(() => expect(site.textContent).toContain("C-1: 600 Mbps commit, term ends day 336"));
  expect(site.textContent).toContain("1000 Mbps, in service");
  expect(site.textContent).toContain("B-1, $1,110, 95th 0 Mbps");
  await section("Price list");
  expect(rows(`${UP.name} price list`).map((r) => r.textContent)).toContain("Commit rate$1.85 per Mbps per month");
  expect(rows(`${UP.name} price list`).at(-1)!.textContent).toBe("Monthly commit charge$1,110");
  await section("Bills");
  expect(rows(`${UP.name} bills`).map((r) => r.firstElementChild!.textContent)).toEqual(["B-1"]);
  await visit(`portal.${UP_B.domain}`);
  await waitFor(() => expect(ui().getByRole("article", { name: `${UP_B.name} (AS${UP_B.asn})` }).textContent).toContain("not yet cross-connected"));
  expect(ui().getByText("no active contract")).toBeTruthy();
});

test("supplier portal: DDoS protection orders scrubbing for a prefix; a refusal shows the supplier's message", async () => {
  const game = testGame();
  const client = directClient(game);
  render(<Browser client={client} view={game.view()} url={`portal.${UP.domain}`} />);
  await waitFor(() => ui().getByRole("article", { name: `${UP.name} (AS${UP.asn})` }));
  await section("DDoS protection");
  await waitFor(() => expect(ui().getByText("$1,200 per prefix for 7 days")).toBeTruthy());
  expect(ui().getByText("No scrubbing orders.")).toBeTruthy();
  const form = ui().getByRole("form", { name: "Order scrubbing" });
  fireEvent.change(within(form).getByRole("textbox"), { target: { value: "8.8.8.0/24" } });
  await act(async () => fireEvent.click(within(form).getByRole("button", { name: "Order scrubbing" })));
  expect(ui().getByRole("status").textContent).toBe("8.8.8.0/24 is not in your or a live customer's IPv4 space");
  fireEvent.change(within(form).getByRole("textbox"), { target: { value: N.prefix4 } });
  await act(async () => fireEvent.click(within(form).getByRole("button", { name: "Order scrubbing" })));
  expect(ui().getByRole("status").textContent).toBe(`Scrubbing SCR-0001 ordered for ${N.prefix4}.`);
  expect(client.calls.findLast((c) => c.method === "orderScrubbing")!.args).toEqual([UP.id, N.prefix4]);
  const day = game.view().day;
  await waitFor(() => expect(within(ui().getByRole("list", { name: `${UP.name} scrubbing orders` })).getByRole("listitem").textContent).toBe(`SCR-0001: ${N.prefix4}, day ${day} to ${day + 6}`));
});

test("IX portal: members with policies, route servers and port prices", async () => {
  const game = testGame();
  render(<Browser client={directClient(game)} view={game.view()} url={`my.${N.ix.domain}`} />);
  await waitFor(() => rows("Members"));
  expect(rows("Members").map((r) => r.firstElementChild!.textContent)).toEqual([...N.ix.members].sort((a, b) => a.asn - b.asn).map((m) => m.name));
  expect(ui().getByRole("article", { name: `${N.ix.name} (${N.ix.short}) member portal` }).textContent).toContain("Guest: you have no port yet");
  await section("Route servers");
  const lan4 = N.ix.lan4.replace(/0\/24$/, "");
  const lan6 = N.ix.lan6.replace(/\/64$/, "");
  expect(rows("Route servers").map((r) => r.textContent)).toEqual([1, 2].map((k) => `rs${k}.${N.ix.domain}AS${N.ix.rsAsn}${lan4}${k}${lan6}fffc:${k}`));
  await section("Ports");
  expect(rows("Port prices").map((r) => r.textContent)).toEqual(["10G$500$400", "100G$1,000$1,800"]);
  await section("Peering requests");
  expect(ui().getByText("No peering requests.")).toBeTruthy();
});

test("IX portal: apply for a port, then request peering per member; declines show the reason and allow asking again", async () => {
  const game = testGame();
  const client = directClient(game);
  const r = render(<Browser client={client} view={game.view()} url={`my.${N.ix.domain}`} />);
  await waitFor(() => rows("Members"));
  await section("Ports");
  const form = await waitFor(() => ui().getByRole("form", { name: "Apply for a port" }));
  await act(async () => fireEvent.click(within(form).getByRole("button", { name: "Apply" })));
  expect(client.calls.find((c) => c.method === "ixApplyPort")!.args).toEqual([N.routers[0], "eth8", "10G"]);
  expect(ui().getByRole("status").textContent).toContain(`Applied for a 10G port on ${N.routers[0]} eth8`);
  await waitFor(() => ui().getByText("Your port"));
  // The port goes live and a selective member has declined: the members table shows it.
  const s = decodeState(game.save());
  s.ix.port!.live = s.day;
  const [, selective, , open] = N.ix.members as [(typeof N.ix.members)[number], (typeof N.ix.members)[number], unknown, (typeof N.ix.members)[number]];
  s.ix.requests.push({ asn: selective.asn, day: s.day, answerDay: s.day, status: "declined", reason: "small" });
  game.load(encodeState(s));
  r.rerender(<Browser client={client} view={game.view()} url={`my.${N.ix.domain}`} />);
  await section("Members");
  const row = await waitFor(() => rows("Members").find((x) => x.firstElementChild!.textContent === selective.name)!);
  await waitFor(() => expect(row.textContent).toContain("declined: your traffic is below their threshold"));
  within(row).getByRole("button", { name: `Request peering from ${selective.name}` });
  const openRow = rows("Members").find((x) => x.firstElementChild!.textContent === open.name)!;
  await act(async () => fireEvent.click(within(openRow).getByRole("button", { name: `Request peering from ${open.name}` })));
  expect(ui().getByRole("status").textContent).toBe(`Peering request sent to ${open.name}. They answer by mail within two working days.`);
  await waitFor(() => expect(rows("Members").find((x) => x.firstElementChild!.textContent === open.name)!.textContent).toContain("pending"));
  // The outcome belongs to that page and day: another section shows none, and with a live port no "need a port" note.
  await section("Peering requests");
  expect(ui().queryByRole("status")).toBeNull();
  expect(ui().queryByText(/you need a port on the exchange/)).toBeNull();
});

test("carrier portals appear with the second city: price list, an order and the circuit", async () => {
  const game = testGame();
  const s = decodeState(game.save());
  const city = unlockSecondCity(s);
  game.load(encodeState(s));
  const client = directClient(game);
  const r = render(<Browser client={client} view={game.view()} />);
  const carriers = city.carriers.map((c) => `portal.${c.domain}`);
  await waitFor(() => expect(within(ui().getByRole("article", { name: "Bookmarks" })).getAllByRole("listitem").map((li) => li.querySelector("button")!.textContent).slice(-3)).toEqual(carriers));
  const carrier = city.carriers[0]!;
  await visit(carriers[0]!);
  const prices = await waitFor(() => rows(`${carrier.name} price list, ${s.names.dc.name} – ${city.names.dc.name}`));
  expect(prices.map((row) => row.firstElementChild!.textContent)).toEqual(["10G", "100G"]);
  expect(ui().getByText(`${s.names.dc.name} – ${city.names.dc.name}, ${city.names.distanceKm} km apart`)).toBeTruthy();
  await act(async () => fireEvent.click(within(prices[0]!).getByRole("button", { name: "Order 10G" })));
  expect(client.calls.find((c) => c.method === "carrierOrder")!.args).toEqual([carrier.short, "10G", "city"]);
  const circuit = decodeState(game.save()).city2!.circuits[0]!;
  expect(ui().getByRole("status").textContent).toBe(`Ordered ${circuit.id}: ready for service on day ${circuit.dueDay}.`);
  r.rerender(<Browser client={client} view={game.view()} url={carriers[0]} />);
  await section("Circuits");
  const row = await waitFor(() => rows(`Circuits with ${carrier.name}`)[0]!);
  expect(row.textContent).toContain(circuit.id);
  expect(row.textContent).toContain(`ordered, due day ${circuit.dueDay}`);
  expect(row.textContent).toContain(`${circuit.xcB} on ${city.names.panels[0]} port 24`);
});

test("the acquisition target's data room appears with chapter 7: financials, customers, contract, diagram", async () => {
  const game = testGame();
  const s = decodeState(game.save());
  const a = unlockAcquisition(s);
  game.load(encodeState(s));
  const client = directClient(game);
  render(<Browser client={client} view={game.view()} />);
  const site = `dataroom.${a.names.domain}`;
  await waitFor(() => expect(within(ui().getByRole("article", { name: "Bookmarks" })).getAllByRole("listitem").map((li) => li.querySelector("button")!.textContent).at(-1)).toBe(site));
  await visit(site);
  await waitFor(() => expect(ui().getByRole("article", { name: a.names.name }).textContent).toContain(`AS${a.names.asn}`));
  await section("Financials");
  expect(rows("Financials")).toHaveLength(12);
  expect(rows("Financials").at(-1)!.firstElementChild!.textContent).toBe("last month");
  await section("Customers");
  expect(rows("Customers").map((r) => r.firstElementChild!.textContent)).toEqual(a.customers.map((c) => c.name));
  await section("Contracts");
  expect(ui().getByText(a.upstream.contract)).toBeTruthy();
  await section("Network");
  expect(ui().getByLabelText("Network diagram").textContent).toContain(a.upstream.spec.name);
  expect(rows("Router access").map((r) => r.textContent)).toEqual(a.routers.map((r) => `${r.hostname}dd-audit`));
});

test("RIR portal lists the acquired ASN after the transfer and refuses its return while it is in use", async () => {
  const game = testGame();
  const s = decodeState(game.save());
  const a = unlockAcquisition(s);
  transferOwnership(s);
  game.load(encodeState(s));
  const client = directClient(game);
  render(<Browser client={client} view={game.view()} url="portal.rir.example" />);
  const asns = await waitFor(() => {
    const r = rows("Autonomous system numbers");
    expect(r).toHaveLength(2);
    return r;
  });
  expect(asns[0]!.textContent).toContain("your primary ASN");
  expect(asns[1]!.textContent).toContain(a.names.name);
  await act(async () => fireEvent.click(within(asns[1]!).getByRole("button", { name: "Return to registry" })));
  expect(ui().getByRole("status").textContent).toContain(`AS${a.names.asn} is still named by`);
});
