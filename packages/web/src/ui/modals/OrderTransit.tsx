import { useState } from "preact/hooks";
import { CAPACITY_STEP_MBPS, MAX_LINK_MBPS } from "@bgp-tycoon/engine";
import { world } from "../../store.ts";
import { playerRouters, related, transitQuote } from "../quote.ts";
import { Cost, Field, Modal } from "./Modal.tsx";

export function OrderTransit() {
  const w = world.value;
  const [routerId, setRouter] = useState<number | null>(null);
  const [providerAsn, setProvider] = useState<number | null>(null);
  const [mbps, setMbps] = useState(1000);
  if (!w) return null;
  const routers = playerRouters(w);
  const r = routers.find((x) => x.id === routerId) ?? routers[0];
  const valid = Number.isSafeInteger(mbps) && mbps >= CAPACITY_STEP_MBPS && mbps <= MAX_LINK_MBPS && mbps % CAPACITY_STEP_MBPS === 0;
  // Providers with a router in the city of `r`, priced at a valid capacity so the list does not flicker while typing.
  const providers = r ? w.ases.filter((a) => !related(w, w.playerAsn, a.asn) && transitQuote(w, a, r, CAPACITY_STEP_MBPS) !== null) : [];
  const p = providers.find((a) => a.asn === providerAsn) ?? providers[0];
  const q = p && r && valid ? transitQuote(w, p, r, mbps) : null;
  return (
    <Modal title="Order transit" action={q && p && r ? { type: "orderTransit", provider: p.asn, router: r.id, mbps } : null} confirm="Order">
      <Field label="Router">
        <select
          name="router"
          value={r?.id}
          onChange={(e) => {
            setRouter(Number(e.currentTarget.value));
            setProvider(null);
          }}
        >
          {routers.map((x) => (
            <option value={x.id}>{x.hostname}</option>
          ))}
        </select>
      </Field>
      {p ? (
        <Field label="Provider">
          <select name="provider" value={p.asn} onChange={(e) => setProvider(Number(e.currentTarget.value))}>
            {providers.map((a) => (
              <option value={a.asn}>
                AS{a.asn} {a.name} ({a.kind === "tier1" ? "tier 1" : "tier 2"})
              </option>
            ))}
          </select>
        </Field>
      ) : (
        <p class="error">No transit provider in this city that you do not already buy from.</p>
      )}
      <Field label="Capacity (Mbps)">
        <input name="mbps" type="number" min={CAPACITY_STEP_MBPS} max={MAX_LINK_MBPS} step={CAPACITY_STEP_MBPS} value={mbps} onInput={(e) => setMbps(Number(e.currentTarget.value))} />
      </Field>
      {!valid ? <p class="error">Capacity: {CAPACITY_STEP_MBPS}–{MAX_LINK_MBPS} Mbps in steps of {CAPACITY_STEP_MBPS}.</p> : null}
      {q ? <Cost quote={q} note={`billed on a ${q.commitMbps} Mbps commit, plus the ${q.kind} circuit`} /> : null}
    </Modal>
  );
}
