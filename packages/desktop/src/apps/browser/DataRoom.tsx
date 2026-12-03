import type { MessageKey } from "@bgp-tycoon/i18n";
import { useState } from "react";
import { useT } from "../../i18n.tsx";
import type { DataRoomView } from "../../rpc.ts";
import { Site } from "./Site.tsx";

const SECTIONS = ["Overview", "Financials", "Customers", "Contracts", "Network", "Resources"] as const;
type Section = (typeof SECTIONS)[number];
const SECTION_TEXT: Record<Section, MessageKey> = {
  Overview: "dataroom.overview",
  Financials: "dataroom.financials",
  Customers: "dataroom.customers",
  Contracts: "dataroom.contracts",
  Network: "dataroom.network",
  Resources: "dataroom.resources",
};

const speed = (mbps: number) => (mbps >= 1000 ? `${mbps / 1000} Gbps` : `${mbps} Mbps`);

/**
 * `dataroom.<target>.net` (M7): the acquisition target's data room for due diligence: twelve months of financials,
 * the customer list with contracts, the upstream contract, the network diagram and router logins, registry objects.
 */
export function DataRoom({ room }: { room: DataRoomView }) {
  const t = useT();
  const [section, setSection] = useState<Section>("Overview");
  const last = room.months.at(-1)!;
  return (
    <Site name={room.name} tagline={t("dataroom.tagline")} theme="dataroom" sections={SECTIONS} label={(s) => t(SECTION_TEXT[s])} section={section} onSection={setSection}>
      {section === "Overview" && (
        <>
          <p>{t("dataroom.intro", { name: room.name, city: room.city, asn: room.asn, prefix4: room.prefix4, prefix6: room.prefix6, customers: room.customers.length, dc: room.dc })}</p>
          <p>{t("dataroom.lastMonth", { revenue: last.revenue, costs: last.costs, margin: last.margin })}</p>
          <p className="muted">{room.owned === null ? t("dataroom.opened", { day: room.opened }) : t("dataroom.owned", { day: room.owned })}</p>
        </>
      )}
      {section === "Financials" && (
        <>
          <p className="muted">{t("dataroom.financialsNote")}</p>
          <table className="grid" aria-label={t("dataroom.financials")}>
            <thead>
              <tr>
                <th>{t("dataroom.month")}</th>
                <th>{t("dataroom.revenue")}</th>
                <th>{t("dataroom.transit")}</th>
                <th>{t("dataroom.colocation")}</th>
                <th>{t("dataroom.staff")}</th>
                <th>{t("dataroom.other")}</th>
                <th>{t("dataroom.costs")}</th>
                <th>{t("dataroom.margin")}</th>
              </tr>
            </thead>
            <tbody>
              {room.months.map((m) => (
                <tr key={m.ago}>
                  <td>{t("dataroom.monthsAgo", { n: m.ago })}</td>
                  {[m.revenue, m.transit, m.colocation, m.staff, m.other, m.costs, m.margin].map((x, i) => (
                    <td key={i} className="num">
                      {t.money(x)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
      {section === "Customers" && (
        <table className="grid" aria-label={t("dataroom.customers")}>
          <thead>
            <tr>
              <th>{t("dataroom.customer")}</th>
              <th>ASN</th>
              <th>{t("dataroom.prefixes")}</th>
              <th>{t("dataroom.router")}</th>
              <th>{t("dataroom.contract")}</th>
              <th>{t("dataroom.portSpeed")}</th>
              <th>{t("dataroom.commit")}</th>
              <th>{t("dataroom.rates")}</th>
              <th>{t("dataroom.monthsLeft")}</th>
              <th>{t("dataroom.overdue")}</th>
            </tr>
          </thead>
          <tbody>
            {room.customers.map((c) => (
              <tr key={c.contract}>
                <td>{c.name}</td>
                <td>AS{c.asn}</td>
                <td>
                  {c.prefix4} {c.prefix6}
                </td>
                <td>
                  {c.router.split(".").slice(0, 2).join(".")} {c.port}
                </td>
                <td>{c.contract}</td>
                <td>{speed(c.portMbps)}</td>
                <td>{c.commitMbps} Mbps</td>
                <td>{t("dataroom.ratePair", { commit: c.commitRate, burst: c.burstRate })}</td>
                <td className="num">{c.monthsLeft}</td>
                <td className="num">{c.overdue > 0 ? t.money(c.overdue) : t("dataroom.none")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {section === "Contracts" && (
        <>
          <h4>{t("dataroom.upstreamTitle")}</h4>
          <dl className="site-facts">
            <dt>{t("dataroom.supplier")}</dt>
            <dd>
              {room.upstream.name} (AS{room.upstream.asn})
            </dd>
            <dt>{t("dataroom.contract")}</dt>
            <dd>{room.upstream.contract}</dd>
            <dt>{t("dataroom.circuit")}</dt>
            <dd>{room.upstream.circuit}</dd>
            <dt>{t("dataroom.portSpeed")}</dt>
            <dd>{speed(room.upstream.portMbps)}</dd>
            <dt>{t("dataroom.commit")}</dt>
            <dd>{room.upstream.commitMbps} Mbps</dd>
            <dt>{t("dataroom.rates")}</dt>
            <dd>{t("dataroom.ratePair", { commit: room.upstream.commitRate, burst: room.upstream.burstRate })}</dd>
            <dt>{t("dataroom.term")}</dt>
            <dd>{t("dataroom.termMonths", { n: room.upstream.termMonths })}</dd>
            <dt>{t("dataroom.monthsLeft")}</dt>
            <dd>{room.upstream.monthsLeft}</dd>
          </dl>
        </>
      )}
      {section === "Network" && (
        <>
          <h4>{t("dataroom.diagram")}</h4>
          <pre className="dataroom-diagram" aria-label={t("dataroom.diagram")}>
            {room.diagram.join("\n")}
          </pre>
          <h4>{t("dataroom.routersTitle")}</h4>
          <table className="grid" aria-label={t("dataroom.routersTitle")}>
            <thead>
              <tr>
                <th>{t("dataroom.router")}</th>
                <th>{t("dataroom.login")}</th>
              </tr>
            </thead>
            <tbody>
              {room.routers.map((r) => (
                <tr key={r.hostname}>
                  <td>{r.hostname}</td>
                  <td>{r.user}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="muted">{t("dataroom.loginNote")}</p>
        </>
      )}
      {section === "Resources" && (
        <>
          <h4>{t("dataroom.roasTitle")}</h4>
          {room.roas.length === 0 ? (
            <p className="muted">{t("dataroom.noRoas")}</p>
          ) : (
            <table className="grid" aria-label={t("dataroom.roasTitle")}>
              <thead>
                <tr>
                  <th>{t("rir.prefix")}</th>
                  <th>{t("rir.maxLength")}</th>
                  <th>{t("rir.originAs")}</th>
                </tr>
              </thead>
              <tbody>
                {room.roas.map((r) => (
                  <tr key={`${r.prefix} ${r.maxLen}`}>
                    <td>{r.prefix}</td>
                    <td>/{r.maxLen}</td>
                    <td>AS{r.asn}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <h4>{t("dataroom.routesTitle")}</h4>
          <table className="grid" aria-label={t("dataroom.routesTitle")}>
            <thead>
              <tr>
                <th>{t("rir.prefix")}</th>
                <th>{t("rir.originAs")}</th>
              </tr>
            </thead>
            <tbody>
              {room.routes.map((r) => (
                <tr key={r.prefix}>
                  <td>{r.prefix}</td>
                  <td>AS{r.origin}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </Site>
  );
}
