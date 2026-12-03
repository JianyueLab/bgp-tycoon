import "../test/dom.ts";
import { afterEach, expect, test } from "bun:test";
import { act, cleanup, fireEvent, render, waitFor, within } from "@testing-library/react";
import { tx } from "@bgp-tycoon/i18n";
import type { Alert, MonitorView, Sample } from "../rpc.ts";
import { directClient, testGame } from "../test/util.ts";
import { Monitor, percentile95, targetText } from "./Monitor.tsx";
import { translator } from "../i18n.tsx";

const en = translator("en");

afterEach(cleanup);
const ui = () => within(document.body);

const LINK = "r1:eth1|upa:eth1";
const sample = (day: number, ab: number, extra: Partial<Sample> = {}): Sample => ({
  day,
  links: { [LINK]: { ab, ba: ab / 2, capacity: 1000 } },
  sessions: { "bgp:r1:upstream_a": day >= 3 ? "Established" : "Active" },
  feeds: { "rack1:A": { w: 90, maxW: 3680, live: true }, "rack1:B": { w: 3000, maxW: 3680, live: true } },
  rx: { "r1:eth1": -1.3, "r1:eth2": -40 },
  ...extra,
});
const alert = (id: string, rule: Alert["rule"], severity: Alert["severity"], state: Alert["state"], since: number): Alert => ({
  id,
  rule,
  target: rule === "session-down" ? "bgp:r1:upstream_b" : "rack1:B",
  severity,
  detail: tx("common.verbatim", { text: "detail" }),
  since,
  state,
  resolvedDay: state === "resolved" ? since + 1 : null,
});

function setup(view: MonitorView) {
  const acked: string[] = [];
  const client = {
    monitorView: async () => structuredClone(view),
    ackAlert: async (id: string) => {
      acked.push(id);
      const a = view.alerts.find((x) => x.id === id)!;
      a.state = "acked";
    },
  };
  const r = render(<Monitor client={client} view={0} />);
  return { ...r, acked, refresh: (n: number) => r.rerender(<Monitor client={client} view={n} />) };
}

test("percentile95 drops the top 5% of samples", () => {
  expect(percentile95([])).toBe(0);
  expect(percentile95([5])).toBe(5);
  const values = Array.from({ length: 20 }, (_, i) => i + 1);
  expect(percentile95(values)).toBe(19);
  expect(percentile95([...values, 1000])).toBe(20);
});

test("alert targets read as ports, links, sessions and feeds", () => {
  expect(targetText(en, { rule: "optical-los", target: "r2:eth2" })).toBe("r2 eth2");
  expect(targetText(en, { rule: "optical-abnormal", target: "r1:eth3" })).toBe("r1 eth3");
  expect(targetText(en, { rule: "link-utilisation", target: LINK })).toBe("r1 eth1 ↔ upa eth1");
  expect(targetText(en, { rule: "session-down", target: "ospf:r1:eth3:v2" })).toBe("r1 OSPFv2 eth3");
  expect(targetText(en, { rule: "pdu-trip", target: "rack2:A" })).toBe("rack2 feed A");
  expect(targetText(en, { rule: "single-fed", target: "r2" })).toBe("r2");
});

test("alerts: active first, critical highlighted, Ack moves a firing alert to acked", async () => {
  const view: MonitorView = {
    samples: [sample(1, 100)],
    alerts: [alert("a1", "rack-power", "warning", "resolved", 1), alert("a2", "rack-power", "warning", "firing", 2), alert("a3", "session-down", "critical", "firing", 3)],
  };
  const { acked, refresh } = setup(view);
  const table = await waitFor(() => ui().getByRole("table", { name: "Alerts" }));
  const rows = within(table).getAllByRole("row").slice(1);
  expect(rows.map((r) => r.querySelector("td:nth-child(3)")!.textContent)).toEqual(["r1 BGP upstream_b", "rack1 feed B", "rack1 feed B"]);
  expect(rows.map((r) => r.querySelector("td:nth-child(2)")!.textContent)).toEqual(["Session down", "Rack power", "Rack power"]);
  expect(rows.map((r) => r.classList.contains("critical"))).toEqual([true, false, false]);
  expect(rows[2]!.textContent).toContain("resolved day 2");
  expect(ui().getByRole("tab", { name: /Alerts/ }).textContent).toBe("Alerts2");
  await act(async () => fireEvent.click(within(rows[0]!).getByRole("button", { name: "Ack" })));
  expect(acked).toEqual(["a3"]);
  refresh(1);
  await waitFor(() => expect(ui().getByRole("tab", { name: /Alerts/ }).textContent).toBe("Alerts1"));
  expect(within(ui().getByRole("table", { name: "Alerts" })).getAllByRole("row")[2]!.textContent).toContain("acked");
});

test("traffic: one chart per link with both directions and the 95th percentile line", async () => {
  const samples = Array.from({ length: 100 }, (_, i) => sample(i + 1, i === 99 ? 900 : 100 + i));
  setup({ samples, alerts: [] });
  fireEvent.click(await waitFor(() => ui().getByRole("tab", { name: "Traffic" })));
  const chart = ui().getByRole("img", { name: "Traffic r1 eth1 ↔ upa eth1" });
  // Only the last 90 days are drawn.
  expect(chart.querySelector(".series.ab")!.getAttribute("points")!.split(" ").length).toBe(90);
  expect(chart.querySelector(".series.ba")).not.toBeNull();
  const ab = samples.slice(10).map((s) => s.links[LINK]!.ab);
  expect(chart.querySelector(".series.p95")!.getAttribute("data-mbps")).toBe(String(percentile95(ab)));
  expect(document.querySelector(".chart figcaption")!.textContent).toContain("r1 eth1 → upa eth1 900 Mbps");
  expect(chart.textContent).toContain("day 11");
});

test("sessions, power bars and optics come from the latest sample", async () => {
  // bgp:r1:old was removed from the config after day 1; a lost OSPF neighbour still alerting stays listed as Down.
  const first = sample(1, 1, { sessions: { "bgp:r1:old": "Established", "bgp:r1:upstream_a": "Active", "ospf:r1:eth3:v2": "Full" } });
  const lost: Alert = { ...alert("a1", "session-down", "critical", "firing", 2), target: "ospf:r1:eth3:v2" };
  setup({ samples: [first, sample(2, 1), sample(3, 1), sample(4, 1)], alerts: [lost] });
  fireEvent.click(await waitFor(() => ui().getByRole("tab", { name: "Sessions" })));
  const sessions = within(ui().getByRole("table", { name: "Sessions" })).getAllByRole("row").slice(1);
  expect(sessions.map((r) => r.textContent)).toEqual(["BGPr1upstream_aEstablishedday 3", "OSPFr1eth3 v2Downday 2"]);
  fireEvent.click(ui().getByRole("tab", { name: "Power" }));
  const meters = within(ui().getByRole("region", { name: "Power rack1" })).getAllByRole("meter");
  expect(meters.map((m) => m.getAttribute("aria-valuenow"))).toEqual(["90", "3000"]);
  expect(meters[1]!.querySelector(".bar-fill.hot")).not.toBeNull();
  expect(ui().getByText("3000 W / 3680 W (82%)")).toBeTruthy();
  fireEvent.click(ui().getByRole("tab", { name: "Optics" }));
  const optics = within(ui().getByRole("table", { name: "Optics" })).getAllByRole("row").slice(1);
  expect(optics.map((r) => r.textContent)).toEqual(["r1 eth1-1.3 dBm", "r1 eth2LOS"]);
  expect(optics[1]!.classList.contains("los")).toBe(true);
});

test("with the real game: no samples on day 1, power after the first day ends", async () => {
  const game = testGame();
  const client = directClient(game);
  const r = render(<Monitor client={client} view={game.view()} />);
  await waitFor(() => expect(ui().getByText("No alerts.")).toBeTruthy());
  fireEvent.click(ui().getByRole("tab", { name: "Power" }));
  expect(ui().getByText(/No samples yet/)).toBeTruthy();
  r.rerender(<Monitor client={client} view={game.endDay()} />);
  await waitFor(() => expect(ui().getByRole("region", { name: "Power rack1" })).toBeTruthy());
  expect(ui().getByText("Last sample: day 2")).toBeTruthy();
});
