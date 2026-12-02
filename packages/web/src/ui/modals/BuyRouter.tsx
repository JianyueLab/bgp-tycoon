import { useState } from "preact/hooks";
import type { RouterModelId } from "@bgp-tycoon/core";
import { ROUTER_MODELS } from "@bgp-tycoon/engine";
import { view, world } from "../../store.ts";
import { freeSlots, routerQuote } from "../quote.ts";
import { Cost, Field, Modal } from "./Modal.tsx";

const MODELS = Object.values(ROUTER_MODELS);

export function BuyRouter() {
  const w = world.value;
  const v = view.value;
  const [picked, setPicked] = useState<number | null>(null);
  const [model, setModel] = useState<RouterModelId>("small");
  if (!w || !v) return null;
  const dcs = w.datacenters.filter((d) => freeSlots(w, v.assets.racks, d.id) > 0);
  const dc = dcs.find((d) => d.id === picked) ?? dcs[0];
  const m = ROUTER_MODELS[model];
  return (
    <Modal title="Buy router" action={dc ? { type: "buyRouter", datacenter: dc.id, model } : null} confirm="Buy">
      {dc ? (
        <Field label="Datacenter">
          <select name="datacenter" value={dc.id} onChange={(e) => setPicked(Number(e.currentTarget.value))}>
            {dcs.map((d) => (
              <option value={d.id}>
                {d.name}, {w.cities[d.city]!.name} ({freeSlots(w, v.assets.racks, d.id)} free)
              </option>
            ))}
          </select>
        </Field>
      ) : (
        <p class="error">No free rack space: rent a rack first.</p>
      )}
      <Field label="Model">
        <select name="model" value={model} onChange={(e) => setModel(e.currentTarget.value as RouterModelId)}>
          {MODELS.map((x) => (
            <option value={x.id}>{x.id}</option>
          ))}
        </select>
      </Field>
      <p class="dim">
        {m.ports10g} × 10G, {m.ports100g} × {m.fastPortMbps / 1000}G · {m.maxRoutes.toLocaleString("en-US")} routes · {m.powerW} W
      </p>
      <Cost quote={routerQuote(model)} note="monthly is power" />
    </Modal>
  );
}
