import { useState } from "preact/hooks";
import { mbps, money, percent } from "../../format.ts";
import { view, world } from "../../store.ts";
import { buyCities, MBPS_STEPS, peeringCandidates, peeringRows, transitOffers, transitRows } from "../model/peers.ts";
import { perform } from "../Toast.tsx";

/** A permille bar; amber above 80 %, red above 95 %. */
export function Bar({ permille, label }: { permille: number; label?: string }) {
  const p = Math.max(0, Math.min(1000, permille));
  const tone = p > 950 ? "hot" : p > 800 ? "warm" : "";
  return (
    <span class="bar" title={label ?? percent(permille)}>
      <span class={`fill ${tone}`} style={{ width: `${Math.round(p / 10)}%` }} />
    </span>
  );
}

function BuyTransit() {
  const w = world.value!;
  const v = view.value!;
  const offers = transitOffers(w, v);
  const [provider, setProvider] = useState<number | null>(null);
  const [city, setCity] = useState<number | null>(null);
  const [speed, setSpeed] = useState(1000);
  if (offers.length === 0) return <p class="dim">No transit providers in your PoP cities. Build a PoP where a tier-1 is present.</p>;
  const offer = offers.find((o) => o.asn === provider) ?? offers[0]!;
  const cities = buyCities(w, v, offer.asn);
  const cityId = city !== null && cities.includes(city) ? city : cities[0]!;
  return (
    <form
      class="buy-transit"
      aria-label="Buy transit"
      onSubmit={(e) => {
        e.preventDefault();
        void perform({ type: "buyTransit", provider: offer.asn, city: cityId, mbps: speed });
      }}
    >
      <select aria-label="Provider" value={offer.asn} onChange={(e) => setProvider(Number(e.currentTarget.value))}>
        {offers.map((o) => (
          <option value={o.asn}>
            AS{o.asn} {o.name} ({o.kind}, {o.price}¢/Mbps)
          </option>
        ))}
      </select>
      <select aria-label="City" value={cityId} onChange={(e) => setCity(Number(e.currentTarget.value))}>
        {cities.map((c) => (
          <option value={c}>{w.cities[c]?.name}</option>
        ))}
      </select>
      <select aria-label="Capacity" value={speed} onChange={(e) => setSpeed(Number(e.currentTarget.value))}>
        {MBPS_STEPS.map((m) => (
          <option value={m}>{mbps(m)}</option>
        ))}
      </select>
      <button type="submit">Buy transit</button>
    </form>
  );
}

function RequestPeering() {
  const w = world.value!;
  const v = view.value!;
  const cands = peeringCandidates(w, v);
  // Keyed by AS and IX, not index: the list re-sorts and shrinks as peerings come up.
  const [pick, setPick] = useState("");
  if (v.ixMemberships.length === 0) return <p class="dim">Join an IX to request peering.</p>;
  if (cands.length === 0) return <p class="dim">No more networks to peer with at your IXes.</p>;
  const c = cands.find((x) => `${x.asn}:${x.ix}` === pick) ?? cands[0]!;
  return (
    <form
      class="request-peering"
      aria-label="Request peering"
      onSubmit={(e) => {
        e.preventDefault();
        void perform({ type: "requestPeering", asn: c.asn, ix: c.ix });
      }}
    >
      <select aria-label="Peer" value={`${c.asn}:${c.ix}`} onChange={(e) => setPick(e.currentTarget.value)}>
        {cands.map((x) => (
          <option value={`${x.asn}:${x.ix}`}>
            AS{x.asn} {x.name} @ {x.ixName} ({x.policyLabel})
          </option>
        ))}
      </select>
      <button type="submit">Request peering</button>
    </form>
  );
}

export function Peers() {
  const w = world.value;
  const v = view.value;
  if (!w || !v) return null;
  const transit = transitRows(w, v);
  const peering = peeringRows(w, v);
  return (
    <div class="panel peers">
      <h3>Transit</h3>
      {transit.length === 0 && <p class="dim">No transit yet.</p>}
      {transit.map((r) => (
        <div class={`link-row ${r.status}`} key={r.link}>
          <div>
            AS{r.asn} {r.name} · {r.cityName} · {mbps(r.capacity)}
            {r.status === "down" ? " · down" : ""}
          </div>
          <div class="row-line">
            <Bar permille={r.util} label={`${mbps(r.load)} of ${mbps(r.capacity)}`} />
            <span title="max(commit, load) × price">{money(r.monthlyCost)}/mo</span>
          </div>
          <div class="row-line">
            {r.upgrades.length > 0 && (
              <select
                aria-label="Upgrade"
                value=""
                onChange={(e) => {
                  const m = Number(e.currentTarget.value);
                  if (m) void perform({ type: "upgradeLink", link: r.link, mbps: m });
                }}
              >
                <option value="">Upgrade…</option>
                {r.upgrades.map((m) => (
                  <option value={m}>{mbps(m)}</option>
                ))}
              </select>
            )}
            <button type="button" onClick={() => perform({ type: "cancelLink", link: r.link })}>
              Cancel
            </button>
          </div>
        </div>
      ))}
      <BuyTransit />
      <h3>Peering</h3>
      {peering.length === 0 && <p class="dim">No peers yet.</p>}
      {peering.map((r) => (
        <div class={`link-row ${r.status}`} key={r.link}>
          <div>
            AS{r.asn} {r.name} · {r.ixName}
            {r.status === "down" ? " · down" : ""}
          </div>
          <div class="row-line">
            <Bar permille={r.util} label={mbps(r.load)} />
            <button type="button" onClick={() => perform({ type: "cancelLink", link: r.link })}>
              Cancel
            </button>
          </div>
        </div>
      ))}
      <RequestPeering />
    </div>
  );
}
