import { useState } from "preact/hooks";
import { CAPACITY_STEP_MBPS, MAX_LINK_MBPS } from "@bgp-tycoon/engine";
import { world } from "../../store.ts";
import { circuitQuote, playerRouters } from "../quote.ts";
import { Cost, Field, Modal } from "./Modal.tsx";

export function OrderCircuit() {
  const w = world.value;
  const [a, setA] = useState<number | null>(null);
  const [b, setB] = useState<number | null>(null);
  const [mbps, setMbps] = useState(10_000);
  if (!w) return null;
  const routers = playerRouters(w);
  const ra = routers.find((r) => r.id === a) ?? routers[0];
  const others = routers.filter((r) => r !== ra);
  const rb = others.find((r) => r.id === b) ?? others[0];
  const valid = Number.isSafeInteger(mbps) && mbps >= CAPACITY_STEP_MBPS && mbps <= MAX_LINK_MBPS && mbps % CAPACITY_STEP_MBPS === 0;
  const q = ra && rb && valid ? circuitQuote(w, ra, rb, mbps) : null;
  return (
    <Modal title="Order circuit" action={q && ra && rb ? { type: "orderCircuit", a: ra.id, b: rb.id, mbps } : null} confirm="Order">
      {!rb ? <p class="error">A circuit needs two of your routers: buy a second one first.</p> : null}
      <Field label="From">
        <select name="a" value={ra?.id} onChange={(e) => setA(Number(e.currentTarget.value))}>
          {routers.map((r) => (
            <option value={r.id}>{r.hostname}</option>
          ))}
        </select>
      </Field>
      <Field label="To">
        <select name="b" value={rb?.id} onChange={(e) => setB(Number(e.currentTarget.value))}>
          {others.map((r) => (
            <option value={r.id}>{r.hostname}</option>
          ))}
        </select>
      </Field>
      <Field label="Capacity (Mbps)">
        <input name="mbps" type="number" min={CAPACITY_STEP_MBPS} max={MAX_LINK_MBPS} step={CAPACITY_STEP_MBPS} value={mbps} onInput={(e) => setMbps(Number(e.currentTarget.value))} />
      </Field>
      {!valid ? <p class="error">Capacity: {CAPACITY_STEP_MBPS}–{MAX_LINK_MBPS} Mbps in steps of {CAPACITY_STEP_MBPS}.</p> : null}
      {q ? <Cost quote={q} note={q.kind === "longhaul" ? `long haul, ${Math.round(q.km)} km` : q.kind} /> : null}
    </Modal>
  );
}
