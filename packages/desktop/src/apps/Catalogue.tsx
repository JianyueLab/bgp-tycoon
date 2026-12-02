import { useState } from "react";
import type { CatalogueEntry, Client, OrderLine } from "../rpc.ts";
import { formatCash } from "../wm/MenuBar.tsx";
import { errorText, useLoad } from "./useLoad.ts";
import { useT } from "../i18n.tsx";

const GROUPS: { kind: CatalogueEntry["item"]["kind"]; title: string }[] = [
  { kind: "device", title: "Devices" },
  { kind: "optic", title: "Optics" },
  { kind: "cable", title: "Patch cables" },
];

const itemKey = (e: CatalogueEntry) => JSON.stringify(e.item);

/** Catalogue app: the supplier price list, an order form per datacenter, and orders with their delivery day. */
export function Catalogue({ client, view }: { client: Pick<Client, "catalogue" | "dcView" | "order">; view: unknown }) {
  const t = useT();
  const entries = useLoad(() => client.catalogue()).data ?? [];
  const dc = useLoad(() => client.dcView(), view);
  const datacenters = dc.data?.dc.datacenters ?? [];
  const [site, setSite] = useState<string | null>(null);
  const [qty, setQty] = useState<Record<string, number>>({});
  const [status, setStatus] = useState<{ text: string; error: boolean } | null>(null);
  const dest = site ?? datacenters[0]?.id ?? "";
  const lines: OrderLine[] = entries.filter((e) => (qty[itemKey(e)] ?? 0) > 0).map((e) => ({ item: e.item, qty: qty[itemKey(e)]! }));
  const total = entries.reduce((s, e) => s + e.priceUsd * (qty[itemKey(e)] ?? 0), 0);
  const dcName = (id: string) => datacenters.find((d) => d.id === id)?.name ?? id;

  const order = async () => {
    try {
      const o = await client.order(dest, lines);
      setQty({});
      setStatus({ text: `Order ${o.id} placed: ${formatCash(o.total)}, delivery to ${dcName(o.dc)} on day ${o.dueDay}.`, error: false });
    } catch (e) {
      setStatus({ text: `Order failed: ${errorText(e)}`, error: true });
    }
  };

  return (
    <div className="catalogue app-col">
      <div className="app-toolbar">
        <label>
          Deliver to{" "}
          <select value={dest} onChange={(e) => setSite(e.target.value)}>
            {datacenters.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </label>
        <span className="app-spacer" />
        <span>Total {formatCash(total)}</span>
        <button type="button" disabled={lines.length === 0 || !dest} onClick={() => void order()}>
          Order
        </button>
      </div>
      {status && (
        <p className={`app-status${status.error ? " error" : ""}`} role="status">
          {status.text}
        </p>
      )}
      <div className="app-scroll">
        <table className="grid" aria-label="Catalogue">
          <thead>
            <tr>
              <th>Item</th>
              <th className="num">Price</th>
              <th className="num">Qty</th>
            </tr>
          </thead>
          {GROUPS.map((g) => (
            <tbody key={g.kind}>
              <tr className="group">
                <th colSpan={3}>{g.title}</th>
              </tr>
              {entries
                .filter((e) => e.item.kind === g.kind)
                .map((e) => (
                  <tr key={itemKey(e)}>
                    <td>{t.text(e.name)}</td>
                    <td className="num">{formatCash(e.priceUsd)}</td>
                    <td className="num">
                      <input
                        type="number"
                        min={0}
                        aria-label={`Quantity of ${t.text(e.name)}`}
                        // Empty with a 0 placeholder: typing a number replaces it instead of turning 0 into 02.
                        placeholder="0"
                        value={qty[itemKey(e)] || ""}
                        onChange={(ev) => setQty({ ...qty, [itemKey(e)]: Math.max(0, Math.floor(Number(ev.target.value) || 0)) })}
                      />
                    </td>
                  </tr>
                ))}
            </tbody>
          ))}
        </table>
        <h3>Orders</h3>
        {(dc.data?.orders.length ?? 0) === 0 ? (
          <p className="muted">No orders yet.</p>
        ) : (
          <table className="grid" aria-label="Orders">
            <thead>
              <tr>
                <th>Order</th>
                <th>Datacenter</th>
                <th>Items</th>
                <th className="num">Total</th>
                <th>Delivery</th>
              </tr>
            </thead>
            <tbody>
              {[...(dc.data?.orders ?? [])].reverse().map((o) => (
                <tr key={o.id}>
                  <td>{o.id}</td>
                  <td>{dcName(o.dc)}</td>
                  <td>
                    {o.lines
                      .map((l) => {
                        const e = entries.find((x) => itemKey(x) === JSON.stringify(l.item));
                        return `${l.qty} × ${e ? t.text(e.name) : l.item.kind}`;
                      })
                      .join(", ")}
                  </td>
                  <td className="num">{formatCash(o.total)}</td>
                  <td>{o.delivered ? `Delivered day ${o.dueDay}` : `Due day ${o.dueDay}`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
