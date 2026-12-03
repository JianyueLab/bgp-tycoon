import type { MessageKey } from "@bgp-tycoon/i18n";
import { useState } from "react";
import { useT, type Translator } from "../../i18n.tsx";
import type { CarrierRouteView, CarrierView, CircuitEndView, CircuitRoute, CircuitView, Client, View } from "../../rpc.ts";
import { errorText } from "../useLoad.ts";
import { Site } from "./Site.tsx";

const SECTIONS = ["Order", "Circuits"] as const;
type Section = (typeof SECTIONS)[number];
const SECTION_TEXT: Record<Section, MessageKey> = { Order: "carrier.order", Circuits: "carrier.circuits" };

const endText = (t: Translator, e: CircuitEndView) => t("carrier.endRow", { dc: e.dc, xc: e.xc, panel: e.panel ?? "-", port: e.port ?? 0 });

function statusText(t: Translator, c: CircuitView): string {
  if (c.delivered === null) return t("carrier.status.ordered", { day: c.dueDay });
  return c.cut ? t("carrier.status.cut") : t("carrier.status.inService", { day: c.delivered });
}

/** One route the carrier sells: its two datacenters and distance, and the price list with an order button per speed. */
function RouteQuotes({ name, r, onOrder }: { name: string; r: CarrierRouteView; onOrder: (speed: CarrierRouteView["quotes"][number]["speed"]) => void }) {
  const t = useT();
  return (
    <>
      <dl className="site-facts">
        <dt>{t("carrier.route")}</dt>
        <dd>{t("carrier.routeRow", { a: r.aEnd, b: r.bEnd, km: r.distanceKm })}</dd>
      </dl>
      <table className="grid" aria-label={t("carrier.quoteLabel", { name, a: r.aEnd, b: r.bEnd })}>
        <thead>
          <tr>
            <th>{t("carrier.speed")}</th>
            <th>{t("carrier.handoff")}</th>
            <th className="num">{t("carrier.routeKm")}</th>
            <th className="num">{t("carrier.rtt")}</th>
            <th className="num">{t("carrier.setup")}</th>
            <th className="num">{t("carrier.monthly")}</th>
            <th>{t("carrier.lead")}</th>
            <th>{t("carrier.term")}</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {r.quotes.map((q) => (
            <tr key={q.speed}>
              <td>{q.speed}</td>
              <td>{q.port}</td>
              <td className="num">{t("carrier.kmRow", { km: q.km })}</td>
              <td className="num">{t("carrier.rttRow", { ms: q.rttMs })}</td>
              <td className="num">{t.money(q.setup)}</td>
              <td className="num">{t.money(q.monthly)}</td>
              <td>{t("carrier.leadRow", { days: q.leadDays })}</td>
              <td>{t("carrier.termRow", { months: q.termMonths })}</td>
              <td>
                <button type="button" onClick={() => onOrder(q.speed)}>
                  {t("carrier.orderButton", { speed: q.speed })}
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

/** `portal.<carrier>.net` (M6): a long-haul carrier's routes between the player's datacenters with their price lists, orders and circuits. */
export function CarrierPortal({ client, view, carrier }: { client: Pick<Client, "carrierOrder">; view: View | null; carrier: CarrierView }) {
  const t = useT();
  const [section, setSection] = useState<Section>("Order");
  const [status, setStatus] = useState<{ text: string; error: boolean; day: number | undefined } | null>(null);

  const order = async (speed: CarrierRouteView["quotes"][number]["speed"], route: CircuitRoute) => {
    try {
      const views = await client.carrierOrder(carrier.short, speed, route);
      const c = views.find((v) => v.short === carrier.short)?.circuits.at(-1);
      setStatus({ text: c ? t("carrier.ordered", { circuit: c.id, day: c.dueDay }) : "", error: false, day: view?.day });
    } catch (e) {
      setStatus({ text: errorText(t, e), error: true, day: view?.day });
    }
  };

  return (
    <Site
      name={carrier.name}
      tagline={t("carrier.tagline")}
      theme="carrier"
      sections={SECTIONS}
      label={(s) => t(SECTION_TEXT[s])}
      section={section}
      onSection={(s) => (setSection(s), setStatus(null))}
    >
      {status && status.day === view?.day && (
        <p className={`site-status${status.error ? " error" : ""}`} role="status">
          {status.text}
        </p>
      )}
      {section === "Order" && (
        <>
          {carrier.routes.map((r) => (
            <RouteQuotes key={r.route} name={carrier.name} r={r} onOrder={(speed) => void order(speed, r.route)} />
          ))}
          <p className="muted">{t("carrier.orderNote")}</p>
        </>
      )}
      {section === "Circuits" &&
        (carrier.circuits.length === 0 ? (
          <p className="muted">{t("carrier.noCircuits")}</p>
        ) : (
          <table className="grid" aria-label={t("carrier.circuitsLabel", { name: carrier.name })}>
            <thead>
              <tr>
                <th>{t("carrier.circuit")}</th>
                <th>{t("carrier.speed")}</th>
                <th className="num">{t("carrier.rtt")}</th>
                <th className="num">{t("carrier.monthly")}</th>
                <th>{t("carrier.status")}</th>
                <th>{t("carrier.ends")}</th>
              </tr>
            </thead>
            <tbody>
              {carrier.circuits.map((c) => (
                <tr key={c.id}>
                  <td>{c.id}</td>
                  <td>{c.speed}</td>
                  <td className="num">{t("carrier.rttRow", { ms: c.rttMs })}</td>
                  <td className="num">{t.money(c.monthly)}</td>
                  <td>{statusText(t, c)}</td>
                  <td>
                    {endText(t, c.a)}
                    <br />
                    {endText(t, c.b)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ))}
    </Site>
  );
}
