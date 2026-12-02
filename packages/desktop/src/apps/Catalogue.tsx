import type { MessageKey } from "@bgp-tycoon/i18n";
import { useState } from "react";
import type { CatalogueEntry, Client, OrderLine } from "../rpc.ts";
import { errorText, useLoad } from "./useLoad.ts";
import { useT } from "../i18n.tsx";

const GROUPS: { kind: CatalogueEntry["item"]["kind"]; title: MessageKey }[] = [
  { kind: "device", title: "catalogue.devices" },
  { kind: "optic", title: "catalogue.optics" },
  { kind: "cable", title: "catalogue.cables" },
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
      setStatus({ text: t("catalogue.placed", { order: o.id, total: o.total, dc: dcName(o.dc), day: o.dueDay }), error: false });
    } catch (e) {
      setStatus({ text: t("catalogue.failed", { error: errorText(t, e) }), error: true });
    }
  };

  return (
    <div className="catalogue app-col">
      <div className="app-toolbar">
        <label>
          {t("catalogue.deliverTo")}{" "}
          <select value={dest} onChange={(e) => setSite(e.target.value)}>
            {datacenters.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </label>
        <span className="app-spacer" />
        <span>{t("catalogue.total", { total })}</span>
        <button type="button" disabled={lines.length === 0 || !dest} onClick={() => void order()}>
          {t("catalogue.order")}
        </button>
      </div>
      {status && (
        <p className={`app-status${status.error ? " error" : ""}`} role="status">
          {status.text}
        </p>
      )}
      <div className="app-scroll">
        <table className="grid" aria-label={t("app.catalogue")}>
          <thead>
            <tr>
              <th>{t("catalogue.item")}</th>
              <th className="num">{t("catalogue.price")}</th>
              <th className="num">{t("catalogue.qty")}</th>
            </tr>
          </thead>
          {GROUPS.map((g) => (
            <tbody key={g.kind}>
              <tr className="group">
                <th colSpan={3}>{t(g.title)}</th>
              </tr>
              {entries
                .filter((e) => e.item.kind === g.kind)
                .map((e) => (
                  <tr key={itemKey(e)}>
                    <td>{t.text(e.name)}</td>
                    <td className="num">{t.money(e.priceUsd)}</td>
                    <td className="num">
                      <input
                        type="number"
                        min={0}
                        aria-label={t("catalogue.quantityOf", { item: e.name })}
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
        <h3>{t("catalogue.orders")}</h3>
        {(dc.data?.orders.length ?? 0) === 0 ? (
          <p className="muted">{t("catalogue.noOrders")}</p>
        ) : (
          <table className="grid" aria-label={t("catalogue.orders")}>
            <thead>
              <tr>
                <th>{t("catalogue.orderCol")}</th>
                <th>{t("catalogue.datacenter")}</th>
                <th>{t("catalogue.items")}</th>
                <th className="num">{t("catalogue.totalCol")}</th>
                <th>{t("catalogue.delivery")}</th>
              </tr>
            </thead>
            <tbody>
              {[...(dc.data?.orders ?? [])].reverse().map((o) => (
                <tr key={o.id}>
                  <td>{o.id}</td>
                  <td>{dcName(o.dc)}</td>
                  <td>
                    {t("catalogue.lines", {
                      lines: o.lines.map((l) => {
                        const e = entries.find((x) => itemKey(x) === JSON.stringify(l.item));
                        return t("catalogue.line", { qty: l.qty, item: e ? e.name : l.item.kind });
                      }),
                    })}
                  </td>
                  <td className="num">{t.money(o.total)}</td>
                  <td>{t(o.delivered ? "catalogue.delivered" : "catalogue.due", { day: o.dueDay })}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
