import { useState } from "preact/hooks";
import type { Offer } from "@bgp-tycoon/engine";
import { mbps, money } from "../../../format.ts";
import { view, world } from "../../store.ts";
import { asByAsn, cityOf, playerRouters } from "../quote.ts";
import { Modal, submit } from "./Modal.tsx";

function OfferRow({ offer }: { offer: Offer }) {
  const w = world.value!;
  const day = view.value?.day ?? 0;
  const routers = playerRouters(w).filter((r) => cityOf(w, r) === offer.city);
  const [routerId, setRouter] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const r = routers.find((x) => x.id === routerId) ?? routers[0];
  const run = async (action: Parameters<typeof submit>[0]) => setError(await submit(action));
  return (
    <tr>
      <td>
        AS{offer.asn} {asByAsn(w, offer.asn)?.name}
      </td>
      <td>{w.cities[offer.city]!.name}</td>
      <td>
        {mbps(offer.mbps)}, {offer.sessionType} routes
      </td>
      <td class="income">+{money(offer.mbps * offer.centsPerMbps)}/mo</td>
      <td class="dim">{offer.expires - day} d</td>
      <td>
        {r ? (
          <select name="router" value={r.id} onChange={(e) => setRouter(Number(e.currentTarget.value))}>
            {routers.map((x) => (
              <option value={x.id}>{x.hostname}</option>
            ))}
          </select>
        ) : (
          <span class="dim">no router in {w.cities[offer.city]!.name}</span>
        )}
      </td>
      <td class="actions">
        <button type="button" disabled={!r} onClick={() => r && run({ type: "acceptOffer", offer: offer.id, router: r.id })}>
          Accept
        </button>
        <button type="button" onClick={() => run({ type: "declineOffer", offer: offer.id })}>
          Decline
        </button>
        {error ? (
          <span class="error" role="alert">
            {error}
          </span>
        ) : null}
      </td>
    </tr>
  );
}

export function Offers() {
  const v = view.value;
  if (!v || !world.value) return null;
  return (
    <Modal title="Customer offers">
      {v.offers.length === 0 ? (
        <p class="dim">No open offers. Networks ask for service in cities where you have routers.</p>
      ) : (
        <>
          <p class="dim">The customer pays for its link. Setup $0; the price is monthly revenue.</p>
          <table class="offers">
            <tbody>
              {v.offers.map((o) => (
                <OfferRow key={o.id} offer={o} />
              ))}
            </tbody>
          </table>
        </>
      )}
    </Modal>
  );
}
