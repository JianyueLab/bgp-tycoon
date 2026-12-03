import type { MessageKey } from "@bgp-tycoon/i18n";
import { useState } from "react";
import { useT } from "../../i18n.tsx";
import type { IxView } from "../../rpc.ts";
import { Site } from "./Site.tsx";

const SECTIONS = ["Members", "Route servers", "Ports", "Peering requests"] as const;
type Section = (typeof SECTIONS)[number];
const SECTION_TEXT: Record<Section, MessageKey> = { Members: "ix.members", "Route servers": "ix.routeServers", Ports: "ix.ports", "Peering requests": "ix.requests" };

/** `my.<ix>.net`: the IX member portal: members, route servers, port prices and peering requests (read-only). */
export function IxPortal({ ix }: { ix: IxView }) {
  const t = useT();
  const [section, setSection] = useState<Section>("Members");
  return (
    <Site
      name={t("ix.portal", { name: ix.name })}
      tagline={t(ix.member ? "ix.member" : "ix.guest")}
      theme="ix"
      sections={SECTIONS}
      label={(s) => t(SECTION_TEXT[s])}
      section={section}
      onSection={setSection}
    >
      {section === "Members" && (
        <table className="grid" aria-label={t("ix.members")}>
          <thead>
            <tr>
              <th>{t("ix.memberCol")}</th>
              <th>AS</th>
              <th>{t("ix.policy")}</th>
              <th>{t("ix.routeServer")}</th>
              <th>IPv4</th>
              <th>IPv6</th>
            </tr>
          </thead>
          <tbody>
            {ix.members.map((m) => (
              <tr key={m.asn}>
                <td>{m.name}</td>
                <td>AS{m.asn}</td>
                <td>{t("ix.policyValue", { policy: m.policy })}</td>
                <td>{t(m.routeServer ? "ix.yes" : "ix.no")}</td>
                <td>{m.v4}</td>
                <td>{m.v6}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {section === "Route servers" && (
        <>
          <table className="grid" aria-label={t("ix.routeServers")}>
            <thead>
              <tr>
                <th>{t("ix.routeServer")}</th>
                <th>AS</th>
                <th>IPv4</th>
                <th>IPv6</th>
              </tr>
            </thead>
            <tbody>
              {ix.routeServers.map((r) => (
                <tr key={r.name}>
                  <td>{r.name}</td>
                  <td>AS{r.asn}</td>
                  <td>{r.v4}</td>
                  <td>{r.v6}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p>{t("ix.rsText", { lan4: ix.peeringLan4, lan6: ix.peeringLan6 })}</p>
        </>
      )}
      {section === "Ports" && (
        <>
          <table className="grid" aria-label={t("ix.portPrices")}>
            <thead>
              <tr>
                <th>{t("ix.port")}</th>
                <th className="num">{t("ix.setup")}</th>
                <th className="num">{t("ix.monthly")}</th>
              </tr>
            </thead>
            <tbody>
              {ix.ports.map((p) => (
                <tr key={p.speed}>
                  <td>{p.speed}</td>
                  <td className="num">{t.money(p.setup)}</td>
                  <td className="num">{t.money(p.monthly)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="muted">{t("ix.portsNote", { name: ix.name })}</p>
        </>
      )}
      {section === "Peering requests" &&
        (ix.requests.length === 0 ? (
          <p className="muted">{t("ix.noRequests")}</p>
        ) : (
          <>
            <table className="grid" aria-label={t("ix.requests")}>
              <thead>
                <tr>
                  <th>{t("finance.day")}</th>
                  <th>{t("ix.from")}</th>
                  <th>AS</th>
                  <th>{t("finance.status")}</th>
                </tr>
              </thead>
              <tbody>
                {ix.requests.map((r, i) => (
                  <tr key={i}>
                    <td>{t("finance.dayN", { day: r.day })}</td>
                    <td>{r.name}</td>
                    <td>AS{r.asn}</td>
                    <td>{t(ix.member ? "ix.pending" : "ix.needsPort")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="muted">{t("ix.requestsNote")}</p>
          </>
        ))}
    </Site>
  );
}
