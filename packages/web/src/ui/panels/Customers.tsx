/** @jsxImportSource preact */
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
    if (n !== price) void perform({ type: "setPrice", pricePerMbps: n });
  };
  return (
    <input
      aria-label="Price"
      type="number"
      min={1}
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
        <table>
          <thead>
            <tr>
              <th>AS</th>
              <th>City</th>
              <th>Commit</th>
              <th>Load</th>
              <th>Util</th>
              <th>Happy</th>
              <th>Since</th>
              <th title="Prefix filter">Flt</th>
              <th title={bhLock ?? "Blackhole"}>BH</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.asn}>
                <td title={r.name}>AS{r.asn}</td>
                <td>{r.cityName}</td>
                <td>{mbps(r.commit)}</td>
                <td>{mbps(r.load)}</td>
                <td>{percent(r.util)}</td>
                <td>
                  <Bar permille={r.satisfaction} label={`Satisfaction ${percent(r.satisfaction)}`} />
                </td>
                <td>{dateLabel(r.since)}</td>
                <td>
                  <input
                    type="checkbox"
                    aria-label={`Prefix filter AS${r.asn}`}
                    checked={r.filtered}
                    onChange={() => perform({ type: "setCustomerFilter", link: r.link, enabled: !r.filtered })}
                  />
                </td>
                <td>
                  <input
                    type="checkbox"
                    aria-label={`Blackhole AS${r.asn}`}
                    title={bhLock ?? "Blackhole"}
                    disabled={!!bhLock}
                    checked={r.blackholed}
                    onChange={() => perform({ type: "setBlackhole", customer: r.asn, enabled: !r.blackholed })}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {bhLock && <p class="dim">Blackhole: {bhLock}</p>}
    </div>
  );
}
