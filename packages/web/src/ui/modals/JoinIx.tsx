import { useState } from "preact/hooks";
import { IX_PORT_MONTHLY } from "@bgp-tycoon/engine";
import { world } from "../../store.ts";
import { cityOf, ixQuote, playerRouters } from "../quote.ts";
import { Term } from "../Term.tsx";
import { Cost, Field, Modal } from "./Modal.tsx";

const SPEEDS = Object.keys(IX_PORT_MONTHLY).map(Number);

export function JoinIx() {
  const w = world.value;
  const [ixId, setIx] = useState<number | null>(null);
  const [routerId, setRouter] = useState<number | null>(null);
  const [speed, setSpeed] = useState(SPEEDS[0]!);
  if (!w) return null;
  const mine = playerRouters(w);
  /** Routers in the IX city without a port there yet. */
  const candidates = (ix: number) => mine.filter((r) => cityOf(w, r) === w.ixes[ix]!.city && !w.ixMembers.some((m) => m.ix === ix && m.router === r.id));
  const ixes = w.ixes.filter((x) => candidates(x.id).length > 0);
  const ix = ixes.find((x) => x.id === ixId) ?? ixes[0];
  const routers = ix ? candidates(ix.id) : [];
  const r = routers.find((x) => x.id === routerId) ?? routers[0];
  const q = ix && r ? ixQuote(w, ix.id, r, speed) : null;
  return (
    <Modal title="Join IX" action={ix && r ? { type: "joinIx", ix: ix.id, router: r.id, speedMbps: speed } : null} confirm="Join">
      {!ix ? <p class="error">No IX in a city where you have a router without a port on it.</p> : null}
      <p class="dim">
        One port on the <Term id="ix" /> LAN reaches every member for <Term id="peering" />; a <Term id="route-server" /> passes on the routes of
        all its clients over one session.
      </p>
      <Field label={<Term id="ix" />}>
        <select
          name="ix"
          value={ix?.id}
          onChange={(e) => {
            setIx(Number(e.currentTarget.value));
            setRouter(null);
          }}
        >
          {ixes.map((x) => (
            <option value={x.id}>
              {x.name}, {w.cities[x.city]!.name}
              {x.routeServer ? " (route server)" : ""}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Router">
        <select name="router" value={r?.id} onChange={(e) => setRouter(Number(e.currentTarget.value))}>
          {routers.map((x) => (
            <option value={x.id}>{x.hostname}</option>
          ))}
        </select>
      </Field>
      <Field label="Port">
        <select name="speed" value={speed} onChange={(e) => setSpeed(Number(e.currentTarget.value))}>
          {SPEEDS.map((s) => (
            <option value={s}>{s / 1000}G</option>
          ))}
        </select>
      </Field>
      {q ? <Cost quote={q} note={q.metro ? "includes a metro hop to the IX datacenter" : "in the IX datacenter"} /> : null}
    </Modal>
  );
}
