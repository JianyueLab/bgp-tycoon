import type { FunctionComponent } from "preact";
import { view } from "../store.ts";
import { BuyRouter } from "./modals/BuyRouter.tsx";
import { JoinIx } from "./modals/JoinIx.tsx";
import { Offers } from "./modals/Offers.tsx";
import { OrderCircuit } from "./modals/OrderCircuit.tsx";
import { OrderTransit } from "./modals/OrderTransit.tsx";
import { RentRack } from "./modals/RentRack.tsx";
import { RequestPeering } from "./modals/RequestPeering.tsx";
import { Resize } from "./modals/Resize.tsx";
import { modal, openMenu, resizeTarget, type ModalId } from "./uiState.ts";

const ENTRIES: readonly { id: ModalId; label: string; body: FunctionComponent }[] = [
  { id: "rack", label: "Rent rack", body: RentRack },
  { id: "router", label: "Buy router", body: BuyRouter },
  { id: "circuit", label: "Order circuit", body: OrderCircuit },
  { id: "ix", label: "Join IX", body: JoinIx },
  { id: "transit", label: "Order transit", body: OrderTransit },
  { id: "peering", label: "Request peering", body: RequestPeering },
  { id: "offers", label: "Offers", body: Offers },
];

export function BuildMenu() {
  const open = openMenu.value === "build";
  const offers = view.value?.offers.length ?? 0;
  return (
    <div class="build-menu">
      <button type="button" aria-expanded={open} data-orient="build" onClick={() => (openMenu.value = open ? null : "build")}>
        Build ▾{offers > 0 ? <span class="badge">{offers}</span> : null}
      </button>
      {open ? (
        <ul role="menu">
          {ENTRIES.map((e) => (
            <li>
              <button
                type="button"
                role="menuitem"
                data-orient={`build-${e.id}`}
                onClick={() => {
                  openMenu.value = null;
                  modal.value = e.id;
                }}
              >
                {e.label}
                {e.id === "offers" && offers > 0 ? ` (${offers})` : ""}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

/** The open build or Resize modal; keyed so reopening starts from fresh choices. */
export function BuildModal() {
  const id = modal.value;
  if (id === "resize") return <Resize key={JSON.stringify(resizeTarget.value)} />;
  const entry = ENTRIES.find((e) => e.id === id);
  if (!entry) return null;
  const Body = entry.body;
  return <Body key={id} />;
}
