/** @jsxImportSource preact */
import { money } from "../format.ts";
import { selection, view, world } from "../store.ts";
import { cityModel } from "./model/city.ts";
import { perform } from "./Toast.tsx";

export function CityPanel() {
  const w = world.value;
  const v = view.value;
  const sel = selection.value;
  if (!w || !v || !sel || sel.kind !== "city" || !w.cities[sel.id]) return null;
  const c = cityModel(w, v, sel.id);
  return (
    <section class="city-panel" aria-label={`City ${c.name}`}>
      <header>
        <h2>{c.name}</h2>
        <button type="button" class="close" title="Close" onClick={() => (selection.value = null)}>
          ×
        </button>
      </header>
      <p class="dim">
        Population {c.population.toLocaleString("en-US")}
        {c.isHome ? " · home" : ""}
        {c.ix ? ` · IX ${c.ix.name}${c.ix.member ? " (member)" : ""}` : " · no IX"}
      </p>
      <div class="actions">
        {c.hasPop ? (
          <button type="button" disabled={!c.canClosePop} onClick={() => perform({ type: "closePop", city: c.id })}>
            Close PoP
          </button>
        ) : (
          <button type="button" disabled={!c.canBuildPop} onClick={() => perform({ type: "buildPop", city: c.id })}>
            Build PoP ({money(c.popCost)})
          </button>
        )}
        {c.ix &&
          (c.ix.member ? (
            <button type="button" disabled={!c.canLeaveIx} onClick={() => perform({ type: "leaveIx", ix: c.ix!.id })}>
              Leave IX
            </button>
          ) : (
            <button type="button" disabled={!c.canJoinIx} onClick={() => perform({ type: "joinIx", ix: c.ix!.id })}>
              Join IX
            </button>
          ))}
      </div>
      <ul class="as-list">
        {c.ases.map((a) => (
          <li key={a.asn}>
            <span class={`kind ${a.kind}`}>{a.kind}</span> AS{a.asn} {a.name}
          </li>
        ))}
      </ul>
    </section>
  );
}
