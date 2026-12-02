import { useState } from "react";
import type { Client, SupplierView, View } from "../../rpc.ts";
import { formatCash } from "../../wm/MenuBar.tsx";
import { BillsTable, ContractsTable, formatRate } from "../Finance.tsx";
import { useLoad } from "../useLoad.ts";
import { Site } from "./Site.tsx";

const SECTIONS = ["Service", "Contracts", "Bills", "Price list"] as const;
type Section = (typeof SECTIONS)[number];

/** `portal.upstream-<x>.net`: a transit supplier's customer portal with the player's port, contracts, bills and price list. */
export function SupplierPortal({ client, view, supplier }: { client: Pick<Client, "financeView">; view: View | null; supplier: SupplierView }) {
  const { data, error } = useLoad(() => client.financeView(), view);
  const [section, setSection] = useState<Section>("Service");
  const contracts = data?.contracts.filter((c) => c.counterparty === supplier.name) ?? [];
  const bills = data?.bills.filter((b) => b.counterparty === supplier.name) ?? [];
  const q = supplier.quote;
  const active = contracts.find((c) => c.live !== null && (view?.day ?? 1) <= c.end);
  return (
    <Site name={`${supplier.name} (AS${supplier.asn})`} tagline="Customer portal" theme={`supplier-${supplier.label.toLowerCase()}`} sections={SECTIONS} section={section} onSection={setSection}>
      {error && (
        <p className="site-status error" role="status">
          {error}
        </p>
      )}
      {section === "Service" && (
        <dl className="site-facts">
          <dt>Port</dt>
          <dd>{supplier.cabled ? `${q.portMbps} Mbps, in service` : `${q.portMbps} Mbps, not yet cross-connected`}</dd>
          <dt>Contract</dt>
          <dd>{active ? `${active.id}: ${active.commitMbps} Mbps commit, term ends day ${active.end}` : "no active contract"}</dd>
          <dt>Last bill</dt>
          <dd>{bills.length ? `${bills.at(-1)!.id}, ${formatCash(bills.at(-1)!.total)}, 95th ${bills.at(-1)!.p95} Mbps` : "none yet"}</dd>
          <dt>Billing</dt>
          <dd>Monthly in arrears: commit plus burst above the commit at the 95th percentile, in the busier direction.</dd>
        </dl>
      )}
      {section === "Contracts" && <ContractsTable contracts={contracts} bills={bills} day={view?.day ?? 1} label={`${supplier.name} contracts`} />}
      {section === "Bills" && <BillsTable bills={bills} label={`${supplier.name} bills`} />}
      {section === "Price list" && (
        <>
          <table className="grid" aria-label={`${supplier.name} price list`}>
            <tbody>
              <tr>
                <th>Port</th>
                <td>{q.portMbps} Mbps</td>
              </tr>
              <tr>
                <th>Commit</th>
                <td>{q.commitMbps} Mbps</td>
              </tr>
              <tr>
                <th>Commit rate</th>
                <td>{formatRate(q.commitRate)} per Mbps per month</td>
              </tr>
              <tr>
                <th>Burst rate</th>
                <td>{formatRate(q.burstRate)} per Mbps above the commit</td>
              </tr>
              <tr>
                <th>Term</th>
                <td>{q.termMonths} months</td>
              </tr>
              <tr>
                <th>Monthly commit charge</th>
                <td>{formatCash(Math.round(q.commitMbps * q.commitRate))}</td>
              </tr>
            </tbody>
          </table>
          <p className="muted">New ports and commit changes are arranged with your account manager; this portal does not take orders yet.</p>
        </>
      )}
    </Site>
  );
}
