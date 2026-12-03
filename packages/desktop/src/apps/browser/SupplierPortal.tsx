import type { MessageKey } from "@bgp-tycoon/i18n";
import { useState } from "react";
import { useT } from "../../i18n.tsx";
import type { Client, SupplierView, View } from "../../rpc.ts";
import { BillsTable, ContractsTable } from "../Finance.tsx";
import { errorText, useLoad } from "../useLoad.ts";
import { Site } from "./Site.tsx";

const SECTIONS = ["Service", "Contracts", "Bills", "Price list", "DDoS protection"] as const;
type Section = (typeof SECTIONS)[number];
const SECTION_TEXT: Record<Section, MessageKey> = { Service: "supplier.service", Contracts: "supplier.contracts", Bills: "supplier.bills", "Price list": "supplier.priceList", "DDoS protection": "supplier.ddos" };

export type SupplierClient = Pick<Client, "financeView" | "scrubbingView" | "orderScrubbing">;

/** The DDoS protection page: what scrubbing costs, an order form for a prefix, and this supplier's orders. */
function DdosProtection({ client, view, supplier }: { client: SupplierClient; view: View | null; supplier: SupplierView }) {
  const t = useT();
  const { data, error, reload } = useLoad(() => client.scrubbingView(), view);
  const [prefix, setPrefix] = useState("");
  const [status, setStatus] = useState<{ text: string; error: boolean } | null>(null);
  const orders = data?.orders.filter((o) => o.upstream === supplier.id) ?? [];
  return (
    <>
      {error && (
        <p className="site-status error" role="status">
          {error}
        </p>
      )}
      <p>{t("supplier.ddosText")}</p>
      {data && <p className="muted">{t("supplier.ddosPrice", { fee: data.fee, days: data.days })}</p>}
      <form
        className="site-form"
        aria-label={t("supplier.ddosOrder")}
        onSubmit={(e) => {
          e.preventDefault();
          void (async () => {
            try {
              const o = await client.orderScrubbing(supplier.id, prefix);
              setStatus({ text: t("supplier.ddosOrdered", { id: o.id, prefix: o.prefix }), error: false });
              setPrefix("");
              reload();
            } catch (err) {
              setStatus({ text: errorText(t, err), error: true });
            }
          })();
        }}
      >
        <label>
          {t("supplier.ddosPrefix")} <input value={prefix} onChange={(e) => setPrefix(e.target.value)} spellCheck={false} />
        </label>
        <button type="submit">{t("supplier.ddosOrder")}</button>
      </form>
      {status && (
        <p className={`site-status${status.error ? " error" : ""}`} role="status">
          {status.text}
        </p>
      )}
      {orders.length === 0 ? (
        <p className="muted">{t("supplier.ddosNone")}</p>
      ) : (
        <ul aria-label={t("supplier.ddosOrders", { name: supplier.name })}>
          {orders.map((o) => (
            <li key={o.id}>{t("supplier.ddosRow", { id: o.id, prefix: o.prefix, day: o.day, until: o.until })}</li>
          ))}
        </ul>
      )}
    </>
  );
}

/** `portal.upstream-<x>.net`: a transit supplier's customer portal with the player's port, contracts, bills, price list and DDoS protection. */
export function SupplierPortal({ client, view, supplier }: { client: SupplierClient; view: View | null; supplier: SupplierView }) {
  const t = useT();
  const { data, error } = useLoad(() => client.financeView(), view);
  const [section, setSection] = useState<Section>("Service");
  const contracts = data?.contracts.filter((c) => c.counterparty === supplier.name) ?? [];
  const bills = data?.bills.filter((b) => b.counterparty === supplier.name) ?? [];
  const q = supplier.quote;
  const active = contracts.find((c) => c.live !== null && (view?.day ?? 1) <= c.end);
  const last = bills.at(-1);
  return (
    <Site
      name={`${supplier.name} (AS${supplier.asn})`}
      tagline={t("supplier.tagline")}
      theme={`supplier-${supplier.label.toLowerCase()}`}
      sections={SECTIONS}
      label={(s) => t(SECTION_TEXT[s])}
      section={section}
      onSection={setSection}
    >
      {error && (
        <p className="site-status error" role="status">
          {error}
        </p>
      )}
      {section === "Service" && (
        <dl className="site-facts">
          <dt>{t("supplier.port")}</dt>
          <dd>{t(supplier.cabled ? "supplier.portUp" : "supplier.portDown", { mbps: q.portMbps })}</dd>
          <dt>{t("supplier.contract")}</dt>
          <dd>{active ? t("supplier.activeContract", { id: active.id, commit: active.commitMbps, end: active.end }) : t("supplier.noContract")}</dd>
          <dt>{t("supplier.lastBill")}</dt>
          <dd>{last ? t("supplier.lastBillRow", { id: last.id, total: last.total, p95: last.p95 }) : t("supplier.noneYet")}</dd>
          <dt>{t("supplier.billing")}</dt>
          <dd>{t("supplier.billingText")}</dd>
        </dl>
      )}
      {section === "Contracts" && <ContractsTable contracts={contracts} bills={bills} day={view?.day ?? 1} label={t("supplier.contractsLabel", { name: supplier.name })} />}
      {section === "Bills" && <BillsTable bills={bills} label={t("supplier.billsLabel", { name: supplier.name })} />}
      {section === "Price list" && (
        <>
          <table className="grid" aria-label={t("supplier.priceListLabel", { name: supplier.name })}>
            <tbody>
              <tr>
                <th>{t("supplier.port")}</th>
                <td>{t("finance.mbps", { n: q.portMbps })}</td>
              </tr>
              <tr>
                <th>{t("supplier.commit")}</th>
                <td>{t("finance.mbps", { n: q.commitMbps })}</td>
              </tr>
              <tr>
                <th>{t("supplier.commitRate")}</th>
                <td>{t("supplier.commitRateRow", { rate: q.commitRate })}</td>
              </tr>
              <tr>
                <th>{t("supplier.burstRate")}</th>
                <td>{t("supplier.burstRateRow", { rate: q.burstRate })}</td>
              </tr>
              <tr>
                <th>{t("supplier.term")}</th>
                <td>{t("supplier.termRow", { months: q.termMonths })}</td>
              </tr>
              <tr>
                <th>{t("supplier.monthly")}</th>
                <td>{t.money(Math.round(q.commitMbps * q.commitRate))}</td>
              </tr>
            </tbody>
          </table>
          <p className="muted">{t("supplier.noOrders")}</p>
        </>
      )}
      {section === "DDoS protection" && <DdosProtection client={client} view={view} supplier={supplier} />}
    </Site>
  );
}
