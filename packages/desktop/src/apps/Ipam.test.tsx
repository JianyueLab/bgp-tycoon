import "../test/dom.ts";
import { afterEach, expect, test } from "bun:test";
import { act, cleanup, fireEvent, render, waitFor, within } from "@testing-library/react";
import { decodeState } from "@bgp-tycoon/game";
import { App } from "../App.tsx";
import type { IpamEntry, IpamInput, IpamView } from "../rpc.ts";
import { MemorySaveStore } from "../save.ts";
import { DEFAULT_SETTINGS } from "../settings.ts";
import { directClient, N, testGame } from "../test/util.ts";
import { Ipam } from "./Ipam.tsx";

afterEach(cleanup);

/** A fake IPAM back end: entries kept in memory, issues as given, import adds `imports`. */
function fake(initial: IpamEntry[], issues: IpamView["issues"] = [], imports: IpamEntry[] = []) {
  let entries = [...initial];
  let n = initial.length;
  const calls: string[] = [];
  return {
    calls,
    client: {
      ipamView: async (): Promise<IpamView> => ({ entries: [...entries], issues }),
      async ipamSave(e: IpamInput) {
        calls.push(`save ${e.id ?? "new"} ${e.prefix} ${e.purpose} ${e.assignedTo} ${e.status}`);
        if (e.prefix.includes("bad")) throw new Error("bad is not a network prefix");
        const saved = { ...e, id: e.id ?? `P-${++n}` } as IpamEntry;
        entries = e.id ? entries.map((x) => (x.id === e.id ? saved : x)) : [...entries, saved];
        return saved;
      },
      async ipamRemove(id: string) {
        calls.push(`remove ${id}`);
        entries = entries.filter((x) => x.id !== id);
      },
      async ipamImport() {
        entries = [...entries, ...imports];
        return imports.length;
      },
    },
  };
}

const LOOP: IpamEntry = { id: "P-1", prefix: "45.140.0.1/32", purpose: "loopback", assignedTo: "br1 lo", status: "assigned" };
const LAB: IpamEntry = { id: "P-2", prefix: "198.51.100.0/28", purpose: "other", assignedTo: "lab", status: "assigned" };

test("the table lists prefix, purpose, assigned to and status; the check flags rows and explains each finding", async () => {
  const f = fake([LOOP, LAB], [
    { kind: "unused", prefix: LAB.prefix, entries: [LAB.id], where: ["lab"] },
    { kind: "outside", prefix: LAB.prefix, entries: [LAB.id], where: [] },
    { kind: "unrecorded", prefix: "87.247.56.0/31", entries: [], where: ["br1 eth1 ↔ AS64500"] },
    { kind: "sameAddress", prefix: "87.247.56.1/32", entries: [], where: ["br1 eth1", "br1 lo"] },
  ]);
  const r = render(<Ipam client={f.client} view={{ day: 1 }} />);
  const table = await waitFor(() => r.getByRole("table", { name: "Prefixes" }));
  const rows = within(table).getAllByRole("row").map((row) => [...row.querySelectorAll("td")].slice(0, 5).map((c) => c.textContent));
  expect(rows.slice(1)).toEqual([
    ["45.140.0.1/32", "Loopback", "br1 lo", "Assigned", ""],
    ["198.51.100.0/28", "Other", "lab", "Assigned", "⚠ 2"],
  ]);
  expect(within(table).getAllByRole("row")[2]!.classList.contains("ipam-problem")).toBe(true);
  expect(r.container.textContent).toContain("4 problems");
  const check = r.getByRole("region", { name: "Consistency check" });
  expect([...check.querySelectorAll("li")].map((l) => l.textContent)).toEqual([
    "198.51.100.0/28 is assigned to lab, but nothing in the network uses it.",
    "198.51.100.0/28 is outside your RIR allocations.",
    "87.247.56.0/31 is used by br1 eth1 ↔ AS64500, but not recorded.",
    "87.247.56.1/32 is configured in two places: br1 eth1 and br1 lo.",
  ]);
});

test("Add saves a new entry; Edit changes one; Delete removes one; a refused prefix shows the error", async () => {
  const f = fake([LOOP]);
  const r = render(<Ipam client={f.client} view={{ day: 1 }} />);
  await waitFor(() => r.getByRole("table", { name: "Prefixes" }));
  await act(async () => fireEvent.click(r.getByRole("button", { name: "Add" })));
  const form = r.getByRole("form", { name: "New entry" });
  fireEvent.change(within(form).getByLabelText("Prefix"), { target: { value: "10.9.0.0/24" } });
  fireEvent.change(within(form).getByLabelText("Purpose"), { target: { value: "other" } });
  fireEvent.change(within(form).getByLabelText("Assigned to"), { target: { value: "lab" } });
  fireEvent.change(within(form).getByLabelText("Status"), { target: { value: "reserved" } });
  await act(async () => fireEvent.click(within(form).getByRole("button", { name: "Save" })));
  expect(f.calls).toEqual(["save new 10.9.0.0/24 other lab reserved"]);
  await waitFor(() => expect(r.getByRole("table", { name: "Prefixes" }).textContent).toContain("10.9.0.0/24"));
  expect(r.queryByRole("form")).toBeNull();

  await act(async () => fireEvent.click(r.getByRole("button", { name: "Edit 45.140.0.1/32" })));
  const edit = r.getByRole("form", { name: "Edit 45.140.0.1/32" });
  expect((within(edit).getByLabelText("Assigned to") as HTMLInputElement).value).toBe("br1 lo");
  fireEvent.change(within(edit).getByLabelText("Prefix"), { target: { value: "bad/32" } });
  await act(async () => fireEvent.click(within(edit).getByRole("button", { name: "Save" })));
  expect(r.getByRole("status").textContent).toBe("bad is not a network prefix");
  expect(r.getByRole("form", { name: "Edit 45.140.0.1/32" })).toBeDefined();
  await act(async () => fireEvent.click(within(edit).getByRole("button", { name: "Cancel" })));

  const row = within(r.getByRole("table", { name: "Prefixes" })).getAllByRole("row")[1]!;
  await act(async () => fireEvent.click(within(row).getByRole("button", { name: "Delete" })));
  expect(f.calls.at(-1)).toBe("remove P-1");
  await waitFor(() => expect(r.getByRole("table", { name: "Prefixes" }).textContent).not.toContain("45.140.0.1/32"));
});

test("Import from network adds what the network uses and says how much", async () => {
  const f = fake([], [], [LOOP]);
  const r = render(<Ipam client={f.client} view={{ day: 1 }} />);
  await waitFor(() => expect(r.container.textContent).toContain("No prefixes recorded yet."));
  expect(r.container.textContent).toContain("The records match the network.");
  await act(async () => fireEvent.click(r.getByRole("button", { name: "Import from network" })));
  await waitFor(() => expect(r.getByRole("table", { name: "Prefixes" }).textContent).toContain("45.140.0.1/32"));
  expect(r.getByRole("status").textContent).toBe("1 prefix imported.");
  await act(async () => fireEvent.click(r.getByRole("button", { name: "Import from network" })));
  expect(r.getByRole("status").textContent).toBe("1 prefix imported.");
});

test("Start → Apps → IPAM opens it on the real game; an import is saved with the game; Help opens its manual page", async () => {
  const game = testGame();
  render(<App client={directClient(game)} store={new MemorySaveStore()} initialSettings={{ ...DEFAULT_SETTINGS, tourDone: true }} />);
  const ui = within(document.body);
  await act(async () => fireEvent.click(await waitFor(() => ui.getByRole("button", { name: /^NetOS/ }))));
  await act(async () => fireEvent.click(within(ui.getByRole("menu", { name: "Start menu" })).getByRole("menuitem", { name: /^Apps/ })));
  await act(async () => fireEvent.click(within(ui.getByRole("menu", { name: "Apps" })).getByRole("menuitem", { name: "IPAM" })));
  const win = ui.getByRole("dialog", { name: "IPAM" });
  await waitFor(() => expect(win.textContent).toContain("2 problems"));
  await act(async () => fireEvent.click(within(win).getByRole("button", { name: "Import from network" })));
  await waitFor(() => expect(win.textContent).toContain("2 prefixes imported."));
  expect(win.textContent).toContain("No problems");
  expect(decodeState(game.save()).ipam.entries.map((e) => [e.prefix, e.purpose])).toEqual([
    [N.prefix4, "allocation"],
    [N.prefix6, "allocation"],
  ]);
  await act(async () => fireEvent.click(within(win).getByRole("button", { name: "Help" })));
  await waitFor(() => expect(ui.getByRole("dialog", { name: "Manual" }).querySelector("h1")!.textContent).toBe("IPAM"));
});
