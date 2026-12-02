import { useState } from "preact/hooks";
import { speedLabel } from "@bgp-tycoon/engine";
import { view, world } from "../../store.ts";
import { CircuitList } from "../Contracts.tsx";
import { circuitQuote, playerRouters, speedChoices } from "../quote.ts";
import { Cost, Field, Modal } from "./Modal.tsx";

export function OrderCircuit() {
  const w = world.value;
  const v = view.value;
  const [a, setA] = useState<number | null>(null);
  const [b, setB] = useState<number | null>(null);
  const [speed, setSpeed] = useState(10_000);
  if (!w) return null;
  const routers = playerRouters(w);
  const ra = routers.find((r) => r.id === a) ?? routers[0];
  const others = routers.filter((r) => r !== ra);
  const rb = others.find((r) => r.id === b) ?? others[0];
  // Speeds both ends have a port type for.
  const speeds = ra && rb ? speedChoices(w, [{ router: ra }, { router: rb }]) : [];
  const mbps = speeds.includes(speed) ? speed : (speeds.at(-1) ?? speed);
  const q = ra && rb ? circuitQuote(w, ra, rb, mbps) : null;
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
      <Field label="Speed">
        <select name="mbps" value={mbps} onChange={(e) => setSpeed(Number(e.currentTarget.value))}>
          {speeds.map((s) => (
            <option value={s}>{speedLabel(s)}</option>
          ))}
        </select>
      </Field>
      {q ? <Cost quote={q} note={q.kind === "longhaul" ? `long haul, ${Math.round(q.km)} km` : q.kind} /> : null}
      {v ? <CircuitList w={w} v={v} /> : null}
    </Modal>
  );
}
