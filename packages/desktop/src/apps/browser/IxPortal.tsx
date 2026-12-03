import type { MessageKey } from "@bgp-tycoon/i18n";
import { portSpec } from "@bgp-tycoon/game/dc";
import { useState } from "react";
import { useT, type Translator } from "../../i18n.tsx";
import type { Client, DcView, IxRequestView, IxSpeed, IxView, View } from "../../rpc.ts";
import { errorText, useLoad } from "../useLoad.ts";
import { Site } from "./Site.tsx";

export type IxClient = Pick<Client, "ixView" | "ixApplyPort" | "ixRequestPeering" | "dcView">;

const SECTIONS = ["Members", "Route servers", "Ports", "Peering requests"] as const;
type Section = (typeof SECTIONS)[number];
const SECTION_TEXT: Record<Section, MessageKey> = { Members: "ix.members", "Route servers": "ix.routeServers", Ports: "ix.ports", "Peering requests": "ix.requests" };

/** Ports for an IX port: on racked player routers, of `type`, with no optic and no cable in them. Routers without one are left out. */
export function freePorts(dc: DcView, players: readonly string[], type: string): { dev: string; ports: string[] }[] {
  const cabled = new Set(dc.dc.cables.flatMap((c) => [c.a, c.b]).flatMap((e) => (e.kind === "port" ? [`${e.dev}:${e.port}`] : [])));
  return dc.dc.devices
    .filter((d) => d.rack !== null && players.includes(d.id))
    .map((d) => ({ dev: d.id, ports: d.ports.filter((p) => p.optic === null && !cabled.has(`${d.id}:${p.name}`) && portSpec(d.model, p.name)?.type === type).map((p) => p.name) }))
    .filter((r) => r.ports.length > 0);
}

/** A request's status, with the member's reason when it declined. */
function requestStatus(t: Translator, r: IxRequestView): string {
  const status = t("ix.status", { status: r.status });
  return r.reason ? t("ix.statusReason", { status, reason: t.text(r.reason) }) : status;
}

function ApplyForm({ ix, dc, players, onSubmit }: { ix: IxView; dc: DcView; players: string[]; onSubmit: (dev: string, iface: string, speed: IxSpeed) => void }) {
  const t = useT();
  const [speed, setSpeed] = useState<IxSpeed>(ix.ports[0]!.speed);
  const [dev, setDev] = useState<string | null>(null);
  const [iface, setIface] = useState<string | null>(null);
  const type = ix.ports.find((p) => p.speed === speed)!.port;
  const options = freePorts(dc, players, type);
  const router = options.find((o) => o.dev === dev) ?? options[0];
  // The last free port by default: customers take ports from the first one up.
  const port = router && iface !== null && router.ports.includes(iface) ? iface : router?.ports.at(-1);
  return (
    <form
      className="site-form"
      aria-label={t("ix.applyTitle")}
      onSubmit={(e) => {
        e.preventDefault();
        if (router && port) onSubmit(router.dev, port, speed);
      }}
    >
      <label>
        {t("ix.speed")}{" "}
        <select value={speed} onChange={(e) => setSpeed(e.target.value as IxSpeed)}>
          {ix.ports.map((p) => (
            <option key={p.speed} value={p.speed}>
              {p.speed} ({p.port})
            </option>
          ))}
        </select>
      </label>
      <label>
        {t("ix.router")}{" "}
        <select value={router?.dev ?? ""} disabled={!router} onChange={(e) => (setDev(e.target.value), setIface(null))}>
          {options.map((o) => (
            <option key={o.dev} value={o.dev}>
              {o.dev}
            </option>
          ))}
        </select>
      </label>
      <label>
        {t("ix.port")}{" "}
        <select value={port ?? ""} disabled={!router} onChange={(e) => setIface(e.target.value)}>
          {router?.ports.map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </select>
      </label>
      <button type="submit" disabled={!router}>
        {t("ix.apply")}
      </button>
      {!router && <span className="muted">{t("ix.noFreePort", { type })}</span>}
    </form>
  );
}

/** `my.<ix>.net`: the IX member portal: members and peering requests, route servers, port prices and the port application. */
export function IxPortal({ client, view }: { client: IxClient; view: View | null }) {
  const t = useT();
  const { data: ix, error, reload } = useLoad(() => client.ixView(), view);
  const dc = useLoad(() => client.dcView(), view).data;
  const [section, setSection] = useState<Section>("Members");
  // An action's outcome, for the day it happened; another section or another day shows none.
  const [status, setStatus] = useState<{ text: string; error: boolean; day: number | undefined } | null>(null);

  /** Runs a portal action, reporting success or the exchange's refusal. */
  const run = async (done: string, f: () => Promise<unknown>) => {
    try {
      await f();
      setStatus({ text: done, error: false, day: view?.day });
      reload();
    } catch (e) {
      setStatus({ text: errorText(t, e), error: true, day: view?.day });
    }
  };

  if (!ix) return <p className={error ? "app-status error" : "muted"}>{error ?? t("common.loading")}</p>;
  const live = ix.port?.live != null;
  const latest = (asn: number) => ix.requests.findLast((r) => r.direction === "out" && r.asn === asn);
  const players = view?.devices.map((d) => d.id) ?? [];
  return (
    <Site
      name={t("ix.portal", { name: ix.name })}
      tagline={t(ix.member ? "ix.member" : "ix.guest")}
      theme="ix"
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
      {section === "Members" && (
        <>
          <table className="grid" aria-label={t("ix.members")}>
            <thead>
              <tr>
                <th>{t("ix.memberCol")}</th>
                <th>AS</th>
                <th>{t("ix.policy")}</th>
                <th>{t("ix.routeServer")}</th>
                <th>IPv4</th>
                <th>IPv6</th>
                <th>{t("ix.peering")}</th>
              </tr>
            </thead>
            <tbody>
              {ix.members.map((m) => {
                const r = latest(m.asn);
                const ask = !r || r.status === "declined";
                return (
                  <tr key={m.asn}>
                    <td>{m.name}</td>
                    <td>AS{m.asn}</td>
                    <td>{t("ix.policyValue", { policy: m.policy })}</td>
                    <td>{t(m.routeServer ? "ix.yes" : "ix.no")}</td>
                    <td>{m.v4}</td>
                    <td>{m.v6}</td>
                    <td>
                      {r && <span>{requestStatus(t, r)} </span>}
                      {ask && (
                        <button
                          type="button"
                          disabled={!live}
                          title={live ? undefined : t("ix.needsLive")}
                          aria-label={t("ix.requestFrom", { name: m.name })}
                          onClick={() => void run(t("ix.requested", { name: m.name }), () => client.ixRequestPeering(m.asn))}
                        >
                          {t(r ? "ix.requestAgain" : "ix.request")}
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="muted">{live ? t("ix.share", { pct: Math.round(ix.peeringShare * 100) }) : t("ix.needsLiveNote")}</p>
        </>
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
          {ix.port ? (
            <>
              <h4>{t("ix.yourPort")}</h4>
              <dl className="site-facts" aria-label={t("ix.yourPort")}>
                <dt>{t("ix.port")}</dt>
                <dd>
                  {ix.port.speed} · {ix.port.dev} {ix.port.iface}
                </dd>
                <dt>IPv4</dt>
                <dd>{ix.port.v4}</dd>
                <dt>IPv6</dt>
                <dd>{ix.port.v6}</dd>
                <dt>{t("ix.crossConnect")}</dt>
                <dd>{ix.port.xc}</dd>
                <dt>{t("ix.portState")}</dt>
                <dd>{ix.port.live === null ? t("ix.portWaiting", { xc: ix.port.xc, day: ix.port.applied }) : t("ix.portLive", { day: ix.port.live })}</dd>
              </dl>
            </>
          ) : (
            <>
              <h4>{t("ix.applyTitle")}</h4>
              {dc ? (
                <ApplyForm ix={ix} dc={dc} players={players} onSubmit={(dev, iface, speed) => void run(t("ix.applied", { speed, dev, iface }), () => client.ixApplyPort(dev, iface, speed))} />
              ) : (
                <p className="muted">{t("common.loading")}</p>
              )}
            </>
          )}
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
                  <th>{t("ix.memberCol")}</th>
                  <th>AS</th>
                  <th>{t("ix.kind")}</th>
                  <th>{t("finance.status")}</th>
                </tr>
              </thead>
              <tbody>
                {ix.requests.map((r, i) => (
                  <tr key={i}>
                    <td>{t("finance.dayN", { day: r.day })}</td>
                    <td>{r.name}</td>
                    <td>AS{r.asn}</td>
                    <td>{t("ix.direction", { direction: r.direction })}</td>
                    <td>{requestStatus(t, r)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!live && <p className="muted">{t("ix.requestsNote")}</p>}
          </>
        ))}
    </Site>
  );
}
