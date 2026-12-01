import { useEffect, useState } from "preact/hooks";
import { dateLabel } from "../../calendar.ts";
import { mbps, percent } from "../../format.ts";
import { view, world } from "../../store.ts";
import { customerRows, lockText } from "../model/customers.ts";
import { perform } from "../Toast.tsx";
import { Bar } from "./Peers.tsx";

function PriceInput({ price }: { price: number }) {
  const [text, setText] = useState(String(price));
  useEffect(() => setText(String(price)), [price]);
  const apply = (raw: string) => {
    const n = Number(raw);
    if (!Number.isInteger(n) || n <= 0) return setText(String(price));
    if (n !== price)
      void perform({ type: "setPrice", pricePerMbps: n }).then((ok) => {
        if (!ok) setText(String(price));
      });
  };
  return (
    <input
      aria-label="Price"
      type="number"
      // The sim's setPrice range; values outside it are refused with a toast.
      min={50}
      max={5000}
      step={1}
      value={text}
      onInput={(e) => setText(e.currentTarget.value)}
      onBlur={(e) => apply(e.currentTarget.value)}
      onKeyDown={(e) => {
        if (e.key === "Enter") apply(e.currentTarget.value);
      }}
    />
  );
}

export function Customers() {
  const w = world.value;
  const v = view.value;
  if (!w || !v) return null;
  const rows = customerRows(w, v);
  const bhLock = v.unlocked.blackhole ? undefined : lockText("blackhole");
  return (
    <div class="panel customers">
      <div class="row-line">
        <label>
          Price <PriceInput price={v.playerPrice} /> ¢/Mbps/month
        </label>
      </div>
      <p class="dim">
        Market {v.marketPrice}¢/Mbps · reach {percent(v.reach)}
      </p>
      {rows.length === 0 ? (
        <p class="dim">No customers yet. They sign when your reach and price are attractive.</p>
      ) : (
        // One block per customer: a nine-column table does not fit the 360 px panel.
        rows.map((r) => (
          <div class="link-row customer" key={r.asn}>
            <div>
              AS{r.asn} {r.name} · {r.cityName} · since {dateLabel(r.since)}
            </div>
            <div class="row-line">
              <span>
                {mbps(r.load)} of {mbps(r.commit)} commit · {percent(r.util)}
              </span>
            </div>
            <div class="row-line">
              <span class="dim">Happy</span>
              <Bar permille={r.satisfaction} label={`Satisfaction ${percent(r.satisfaction)}`} />
            </div>
            <div class="row-line">
              <label>
                <input
                  type="checkbox"
                  aria-label={`Prefix filter AS${r.asn}`}
                  checked={r.filtered}
                  onChange={() => perform({ type: "setCustomerFilter", link: r.link, enabled: !r.filtered })}
                />{" "}
                Prefix filter
              </label>
              <label title={bhLock ?? "Blackhole"}>
                <input
                  type="checkbox"
                  aria-label={`Blackhole AS${r.asn}`}
                  disabled={!!bhLock}
                  checked={r.blackholed}
                  onChange={() => perform({ type: "setBlackhole", customer: r.asn, enabled: !r.blackholed })}
                />{" "}
                Blackhole
              </label>
            </div>
          </div>
        ))
      )}
      {bhLock && <p class="dim">Blackhole: {bhLock}</p>}
    </div>
  );
}
