import "../test/dom.ts";
import { afterEach, expect, test } from "bun:test";
import { act, cleanup, fireEvent, render, waitFor, within } from "@testing-library/react";
import { tx } from "@bgp-tycoon/i18n";
import type { BusinessView, Customer, ServiceTicket } from "../rpc.ts";
import { slaText, Tickets, workingDaysLeft } from "./Tickets.tsx";
import { translator } from "../i18n.tsx";

const en = translator("en");

afterEach(cleanup);
const ui = () => within(document.body);
const rows = () => within(ui().getByRole("table", { name: "Tickets" })).getAllByRole("row").slice(1);

const customer = (over: Partial<Customer> = {}): Customer => ({
  id: "c1", name: "Brightlane Hosting", kind: "hosting", asn: 65011, prefix4: "198.19.1.0/24", prefix6: "2001:db8:c001::/48", demandMbps: 200,
  device: "cust-c1", contract: "C-3", state: "provisioning", stage: "xcOrdered", link4: "10.255.1.0/31", link6: "fd00:c:1::/127", peer4: "10.255.1.1", peer6: "fd00:c:1::1",
  filtered: null, misannounce: null, reputationEffect: 0, ...over,
});
const ticket = (over: Partial<ServiceTicket>): ServiceTicket => ({
  id: "T-1", type: "provisioning", priority: "normal", subject: tx("ticket.provision.subject", { name: "Brightlane Hosting", port: 1000, asn: 65011 }), body: tx("ticket.provision.body", { name: "Brightlane Hosting", port: 1000, due: 12 }), customer: "c1", devices: ["cust-c1"],
  opened: 3, dueDay: 12, state: "open", breached: false, resolvedDay: null, template: null, options: [], waitUntil: null, log: [{ day: 3, text: tx("ticket.log.opened") }], ...over,
});
const biz = (customers: Customer[]): BusinessView => ({ reputation: 0.55, securityMarks: 1, story: 2, customers, enquiries: [], market: [] });

function setup(tickets: ServiceTicket[], props: { ticket?: string } = {}) {
  const actions: [string, string][] = [];
  const client = {
    ticketsView: async () => structuredClone(tickets),
    businessView: async () => biz([customer()]),
    ticketAction: async (id: string, option: string) => {
      actions.push([id, option]);
      const t = tickets.find((x) => x.id === id)!;
      t.options.find((o) => o.id === option)!.tried = true;
      if (option === "rebalance") return { correct: true, text: tx("fault.peak-loss.fixed") };
      t.state = "waiting";
      t.waitUntil = 11;
      return { correct: false, text: tx("ticket.result.wrong", { option: tx("fault.peak-loss.restart.label"), name: "Brightlane Hosting", day: 11 }) };
    },
  };
  const r = render(<Tickets client={client} view={{ day: 8 }} {...props} />);
  return { ...r, actions, refresh: (day: number) => r.rerender(<Tickets client={client} view={{ day }} {...props} />) };
}

test("SLA countdown counts working days only", () => {
  // Day 8 is a Monday: Tuesday 9 to Friday 12 are four working days.
  expect(workingDaysLeft(8, 12)).toBe(4);
  // Friday 5 to Monday 8: only Monday counts.
  expect(workingDaysLeft(5, 8)).toBe(1);
  expect(slaText(en, { state: "open", dueDay: 12, breached: false, resolvedDay: null }, 8)).toBe("4 working days left (day 12)");
  expect(slaText(en, { state: "open", dueDay: 9, breached: false, resolvedDay: null }, 8)).toBe("1 working day left (day 9)");
  expect(slaText(en, { state: "waiting", dueDay: 8, breached: false, resolvedDay: null }, 8)).toBe("due today (day 8)");
  expect(slaText(en, { state: "open", dueDay: 5, breached: true, resolvedDay: null }, 8)).toBe("SLA breached (due day 5)");
  // Due Friday 5, now Saturday 6: not breached until Monday's morning, but no longer "due today".
  expect(slaText(en, { state: "open", dueDay: 5, breached: false, resolvedDay: null }, 6)).toBe("past due (day 5): breached next working day");
  expect(slaText(en, { state: "resolved", dueDay: 5, breached: true, resolvedDay: 7 }, 8)).toBe("resolved day 7 (SLA breached)");
});

test("list filters by state and type; a provisioning ticket shows the checklist and the link", async () => {
  setup([
    ticket({ id: "T-3", type: "security", priority: "high", subject: tx("ticket.leak.subject", { asn: 65011, prefix: "192.0.2.0/25" }), state: "resolved", resolvedDay: 6 }),
    ticket({ id: "T-2", type: "fault", priority: "high", subject: tx("fault.peak-loss.subject"), dueDay: 7, breached: true }),
    ticket({ id: "T-1" }),
  ]);
  await waitFor(() => expect(rows().length).toBe(2));
  expect(rows().map((r) => r.firstElementChild!.textContent)).toEqual(["T-2", "T-1"]);
  expect(rows()[0]!.classList.contains("breached")).toBe(true);
  expect(ui().getByText("Reputation 55%, 1 security mark")).toBeTruthy();
  fireEvent.change(ui().getByRole("combobox", { name: "Show" }), { target: { value: "all" } });
  expect(rows().length).toBe(3);
  fireEvent.change(ui().getByRole("combobox", { name: "Type" }), { target: { value: "security" } });
  expect(rows().map((r) => r.textContent)).toEqual(["T-3securityhighRoute leak: AS65011 announces 192.0.2.0/25Brightlane Hostingresolvedresolved day 6"]);
  fireEvent.change(ui().getByRole("combobox", { name: "Type" }), { target: { value: "provisioning" } });
  fireEvent.click(ui().getByRole("button", { name: "T-1" }));
  const detail = ui().getByRole("article", { name: "Ticket T-1" });
  expect(detail.textContent).toContain("SLA: 4 working days left (day 12).");
  const steps = within(detail).getByRole("region", { name: "Provisioning" }).querySelectorAll("li");
  // The customer is at "cross-connect ordered": that step is done, cabling is next.
  expect([...steps].map((li) => li.className)).toEqual(["done", "done", "done", "current", "todo", "todo"]);
  expect(detail.textContent).toContain("customer router 10.255.1.1 and fd00:c:1::1, AS65011");
});

test("fault options show hints; a wrong option waits for the customer, the right one resolves", async () => {
  const fault = ticket({
    id: "T-2",
    type: "fault",
    priority: "high",
    subject: tx("fault.peak-loss.subject"),
    template: "peak-loss",
    options: [
      { id: "restart", label: tx("fault.peak-loss.restart.label"), hint: tx("fault.peak-loss.restart.hint"), tried: false },
      { id: "rebalance", label: tx("fault.peak-loss.rebalance.label"), hint: tx("fault.peak-loss.rebalance.hint"), tried: false },
    ],
  });
  const { actions, refresh } = setup([fault], { ticket: "T-2" });
  const options = await waitFor(() => within(ui().getByRole("region", { name: "Options" })).getAllByRole("listitem"));
  expect(options[1]!.textContent).toContain("Hint: Loss that comes only at the evening peak");
  await act(async () => fireEvent.click(within(options[0]!).getByRole("button", { name: "Do this" })));
  expect(ui().getByRole("status").textContent).toBe("You tried: Restart BIRD on the customer's router. Brightlane Hosting will report back on day 11.");
  refresh(9);
  await waitFor(() => expect(ui().getByRole("article", { name: "Ticket T-2" }).textContent).toContain("Waiting for the customer until day 11."));
  // The answer was news yesterday; the log keeps it.
  expect(ui().queryByRole("status")).toBeNull();
  const again = within(ui().getByRole("region", { name: "Options" })).getAllByRole("button") as HTMLButtonElement[];
  expect(again.map((b) => [b.textContent, b.disabled])).toEqual([
    ["Tried", true],
    ["Do this", true],
  ]);
  fault.state = "open";
  fault.waitUntil = null;
  refresh(11);
  await waitFor(() => expect((within(ui().getByRole("region", { name: "Options" })).getAllByRole("button")[1] as HTMLButtonElement).disabled).toBe(false));
  await act(async () => fireEvent.click(within(ui().getByRole("region", { name: "Options" })).getByRole("button", { name: "Do this" })));
  expect(actions).toEqual([
    ["T-2", "restart"],
    ["T-2", "rebalance"],
  ]);
  expect(ui().getByRole("status").textContent).toBe("Since your change last night the evening loss is gone. Thanks!");
});

test("no tickets yet", async () => {
  setup([]);
  await waitFor(() => expect(ui().getByText(/No tickets yet/)).toBeTruthy());
});
