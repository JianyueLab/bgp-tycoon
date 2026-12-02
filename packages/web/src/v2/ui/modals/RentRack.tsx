import { useState } from "preact/hooks";
import { RACK_MONTHLY, ROUTERS_PER_RACK } from "@bgp-tycoon/engine";
import { view, world } from "../../store.ts";
import { Cost, Field, Modal } from "./Modal.tsx";

export function RentRack() {
  const w = world.value;
  const v = view.value;
  const [city, setCity] = useState(() => (w ? (w.datacenters[w.routers.find((r) => r.asn === w.playerAsn)?.datacenter ?? 0]?.city ?? 0) : 0));
  const dcs = w ? w.datacenters.filter((d) => d.city === city) : [];
  const [picked, setPicked] = useState<number | null>(null);
  if (!w || !v) return null;
  const dc = dcs.find((d) => d.id === picked) ?? dcs[0];
  const racks = (id: number) => v.assets.racks.filter((r) => r.datacenter === id).length;
  return (
    <Modal title="Rent rack" action={dc ? { type: "rentRack", datacenter: dc.id } : null} confirm="Rent">
      <p class="dim">A rack holds {ROUTERS_PER_RACK} routers.</p>
      <Field label="City">
        <select
          name="city"
          value={city}
          onChange={(e) => {
            setCity(Number(e.currentTarget.value));
            setPicked(null);
          }}
        >
          {w.cities.map((c) => (
            <option value={c.id}>{c.name}</option>
          ))}
        </select>
      </Field>
      <Field label="Datacenter">
        <select name="datacenter" value={dc?.id} onChange={(e) => setPicked(Number(e.currentTarget.value))}>
          {dcs.map((d) => (
            <option value={d.id}>
              {d.name}
              {racks(d.id) > 0 ? ` (${racks(d.id)} rented)` : ""}
            </option>
          ))}
        </select>
      </Field>
      <Cost quote={{ setup: 0, monthly: RACK_MONTHLY }} />
    </Modal>
  );
}
