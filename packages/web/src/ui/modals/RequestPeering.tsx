import { useState } from "preact/hooks";
import type { As, World } from "@bgp-tycoon/core";
import { PEERING_MIN_CUSTOMERS } from "@bgp-tycoon/engine";
import { view, world } from "../../store.ts";
import { playerRouters, pniQuote, related, sharedIxes, type Quote } from "../quote.ts";
import { Term } from "../Term.tsx";
import { Cost, Field, Modal } from "./Modal.tsx";

/** One way to reach a peer: over a shared IX (no extra cost) or a private interconnect from a player router. */
interface Via { key: string; label: string; via: { ix: number } | { pni: number }; quote: Quote }

function viasFor(w: World, as: As): Via[] {
  const ix = sharedIxes(w, as.asn).map((id): Via => ({ key: `ix${id}`, label: `${w.ixes[id]!.name} (bilateral session)`, via: { ix: id }, quote: { setup: 0, monthly: 0 } }));
  const pni = playerRouters(w).flatMap((r): Via[] => {
    const q = pniQuote(w, as.asn, r);
    return q ? [{ key: `pni${r.id}`, label: `Private interconnect from ${r.hostname} (${q.kind}, 10G)`, via: { pni: r.id }, quote: q }] : [];
  });
  return [...ix, ...pni];
}

export function RequestPeering() {
  const w = world.value;
  const v = view.value;
  const [asn, setAsn] = useState<number | null>(null);
  const [viaKey, setVia] = useState<string | null>(null);
  if (!w || !v) return null;
  const peers = w.ases
    .filter((a) => a.asn !== w.playerAsn && !related(w, w.playerAsn, a.asn))
    .map((a) => ({ as: a, vias: viasFor(w, a) }))
    .filter((x) => x.vias.length > 0);
  const peer = peers.find((x) => x.as.asn === asn) ?? peers[0];
  const via = peer?.vias.find((x) => x.key === viaKey) ?? peer?.vias[0];
  const need = peer ? PEERING_MIN_CUSTOMERS[peer.as.policy] : 0;
  const customers = v.assets.customers.length;
  return (
    <Modal title="Request peering" action={peer && via ? { type: "requestPeering", asn: peer.as.asn, via: via.via } : null} confirm="Request">
      {peer ? (
        <Field label="Network">
          <select
            name="asn"
            value={peer.as.asn}
            onChange={(e) => {
              setAsn(Number(e.currentTarget.value));
              setVia(null);
            }}
          >
            {peers.map((x) => (
              <option value={x.as.asn}>
                AS{x.as.asn} {x.as.name} ({x.as.kind}, {x.as.policy})
              </option>
            ))}
          </select>
        </Field>
      ) : (
        <p class="error">No network to peer with: join an IX or place a router in a city with other networks.</p>
      )}
      {peer && via ? (
        <>
          <Field
            label={
              <>
                Via (<Term id="ix" /> or <Term id="pni" />)
              </>
            }
          >
            <select name="via" value={via.key} onChange={(e) => setVia(e.currentTarget.value)}>
              {peer.vias.map((x) => (
                <option value={x.key}>{x.label}</option>
              ))}
            </select>
          </Field>
          <p class={customers >= need ? "dim" : "warning"}>
            {peer.as.policy === "open" ? "Open policy: accepts everyone." : `${peer.as.policy} policy: wants at least ${need} customers (you have ${customers}).`}
          </p>
          <Cost quote={via.quote} />
        </>
      ) : null}
    </Modal>
  );
}
