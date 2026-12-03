import "../test/dom.ts";
import { afterEach, expect, test } from "bun:test";
import { act, cleanup, fireEvent, render, waitFor, within } from "@testing-library/react";
import { directClient, testGame } from "../test/util.ts";
import { Catalogue } from "./Catalogue.tsx";

afterEach(cleanup);
const ui = () => within(document.body);

test("lists the catalogue by group; ordering charges cash and lists the order with its delivery day", async () => {
  const game = testGame();
  const client = directClient(game);
  const cash = game.view().cash;
  const r = render(<Catalogue client={client} view={game.view()} />);
  const table = await waitFor(() => ui().getByRole("table", { name: "Catalogue" }));
  await waitFor(() => expect(within(table).getAllByRole("spinbutton").length).toBe(game.catalogue().length));
  expect([...table.querySelectorAll("tr.group")].map((t) => t.textContent)).toEqual(["Devices", "Optics", "Patch cables"]);
  expect(ui().getByText("No orders yet.")).toBeTruthy();
  const order = ui().getByRole("button", { name: "Order" }) as HTMLButtonElement;
  expect(order.disabled).toBe(true);
  fireEvent.change(ui().getByLabelText("Quantity of r-small router (1U, 8×SFP+)"), { target: { value: "1" } });
  fireEvent.change(ui().getByLabelText("Quantity of SFP+-10G-LR"), { target: { value: "3" } });
  expect(ui().getByText("Total $6,180")).toBeTruthy();
  await act(async () => fireEvent.click(order));
  expect(ui().getByRole("status").textContent).toBe("Order o1 placed: $6,180, delivery to City1 Datacenter on day 4.");
  expect(game.view().cash).toBe(cash - 6180);
  r.rerender(<Catalogue client={client} view={game.view()} />);
  const orders = await waitFor(() => ui().getByRole("table", { name: "Orders" }));
  expect(within(orders).getAllByRole("row")[1]!.textContent).toBe("o1City1 Datacenter1 × r-small router (1U, 8×SFP+) and 3 × SFP+-10G-LR$6,180Due day 4");
  // Cleared after ordering: empty, showing the 0 placeholder.
  const cleared = ui().getByLabelText("Quantity of SFP+-10G-LR") as HTMLInputElement;
  expect([cleared.value, cleared.placeholder]).toEqual(["", "0"]);
});

test("a refused order shows the error", async () => {
  const game = testGame();
  const client = directClient(game);
  client.order = async () => {
    throw new Error("order lines are invalid");
  };
  render(<Catalogue client={client} view={game.view()} />);
  fireEvent.change(await waitFor(() => ui().getByLabelText("Quantity of SFP+-10G-SR")), { target: { value: "1" } });
  await act(async () => fireEvent.click(ui().getByRole("button", { name: "Order" })));
  expect(ui().getByRole("status").textContent).toBe("Order failed: order lines are invalid");
});
