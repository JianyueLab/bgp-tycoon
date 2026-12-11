import type { MessageKey } from "@bgp-tycoon/i18n";
import { useState } from "react";
import type { Alert, Client, Sample, TodoLink } from "../rpc.ts";
import { AddTodoButton } from "./Todo.tsx";
import { errorText, useLoad } from "./useLoad.ts";
import { useT, type Translator } from "../i18n.tsx";

/** Days a traffic chart spans. */
export const CHART_DAYS = 90;
const LOS_DBM = -40;

const RULE_NAMES: Record<Alert["rule"], MessageKey> = {
  "link-utilisation": "monitorApp.rule.linkUtilisation",
  "session-down": "monitorApp.rule.sessionDown",
  "optical-los": "monitorApp.rule.opticalLos",
  "optical-abnormal": "monitorApp.rule.opticalAbnormal",
  "rack-power": "monitorApp.rule.rackPower",
  "single-fed": "monitorApp.rule.singleFed",
  "pdu-trip": "monitorApp.rule.pduTrip",
};

/** The billable 95th percentile: sort, drop the top 5%, take the highest remaining sample. */
export function percentile95(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(sorted.length * 0.95) - 1)]!;
}

/** `dev:iface` → `dev iface`. */
const portText = (p: string) => p.replace(/:(?=[^:]*$)/, " ");
const linkText = (key: string) => key.split("|").map(portText).join(" ↔ ");
/** `bgp:br1.hal1:cft` → `br1.hal1 BGP cft`; `ospf:br1.hal1:eth3:v2` → `br1.hal1 OSPFv2 eth3`. */
function sessionText(key: string): string {
  const [type, dev, name, v] = key.split(":");
  return type === "bgp" ? `${dev} BGP ${name}` : `${dev} OSPF${v ?? ""} ${name}`;
}

/** An alert target as people read it, by rule. */
export function targetText(t: Translator, a: Pick<Alert, "rule" | "target">): string {
  switch (a.rule) {
    case "link-utilisation":
      return linkText(a.target);
    case "session-down":
      return sessionText(a.target);
    case "optical-los":
    case "optical-abnormal":
      return portText(a.target);
    case "rack-power":
    case "pdu-trip":
      return a.target.replace(/:(A|B)$/, (_, f: string) => ` ${t("monitorApp.feed", { feed: f })}`);
    case "single-fed":
      return a.target;
  }
}

function TrafficChart({ linkKey, samples }: { linkKey: string; samples: Sample[] }) {
  const t = useT();
  const W = 540;
  const H = 120;
  const last = samples.at(-1)?.day ?? 1;
  const first = last - CHART_DAYS + 1;
  const points = samples.filter((s) => s.day >= first && s.links[linkKey]).map((s) => ({ day: s.day, ...s.links[linkKey]! }));
  const p95 = Math.max(percentile95(points.map((p) => p.ab)), percentile95(points.map((p) => p.ba)));
  const top = Math.max(1, ...points.map((p) => Math.max(p.ab, p.ba)), p95) * 1.15;
  const x = (day: number) => ((day - first) / (CHART_DAYS - 1)) * W;
  const y = (v: number) => H - (v / top) * H;
  const line = (f: (p: (typeof points)[number]) => number) => points.map((p) => `${x(p.day).toFixed(1)},${y(f(p)).toFixed(1)}`).join(" ");
  const now = points.at(-1);
  const [a, b] = linkKey.split("|").map(portText) as [string, string];
  return (
    <figure className="chart">
      <figcaption>
        <strong>{linkText(linkKey)}</strong>
        <span className="legend ab">
          {t("monitorApp.direction", { from: a, to: b, mbps: now?.ab ?? 0 })}
        </span>
        <span className="legend ba">
          {t("monitorApp.direction", { from: b, to: a, mbps: now?.ba ?? 0 })}
        </span>
        {now?.loss && now.loss.ab > 0 && <span className="legend loss">{t("monitorApp.loss", { from: a, to: b, pct: now.loss.ab })}</span>}
        {now?.loss && now.loss.ba > 0 && <span className="legend loss">{t("monitorApp.loss", { from: b, to: a, pct: now.loss.ba })}</span>}
        <span className="legend p95">{t("monitorApp.p95", { mbps: p95 })}</span>
        {now && <span className="muted">{t("monitorApp.of", { mbps: now.capacity })}</span>}
      </figcaption>
      <svg viewBox={`-2 -2 ${W + 4} ${H + 16}`} role="img" aria-label={t("monitorApp.traffic", { link: linkText(linkKey) })}>
        <rect x={0} y={0} width={W} height={H} className="chart-bg" />
        <polyline points={line((p) => p.ab)} className="series ab" />
        <polyline points={line((p) => p.ba)} className="series ba" />
        <line x1={0} x2={W} y1={y(p95)} y2={y(p95)} className="series p95" data-mbps={p95} />
        {/* Before 90 days have passed, the chart starts at day 1, part-way across; its label is left out when it would meet the end label. */}
        {x(Math.max(1, first)) < W - 90 && (
          <text x={x(Math.max(1, first))} y={H + 13} className="axis">
            {t("finance.dayN", { day: Math.max(1, first) })}
          </text>
        )}
        <text x={W} y={H + 13} className="axis" textAnchor="end">
          {t("finance.dayN", { day: last })}
        </text>
      </svg>
    </figure>
  );
}

/** First day of the run of samples (ending at the latest) where `key` had its current state. */
function since(samples: Sample[], key: string, state: string): number {
  let day = samples.at(-1)!.day;
  for (let i = samples.length - 1; i >= 0 && (samples[i]!.sessions[key] ?? "Down") === state; i--) day = samples[i]!.day;
  return day;
}

function Bar({ label, w, maxW, live }: { label: string; w: number; maxW: number; live: boolean }) {
  const t = useT();
  const pct = Math.round((100 * w) / maxW);
  return (
    <div className={`bar-row${live ? "" : " down"}`}>
      <span className="bar-label">{label}</span>
      <div className="bar" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={maxW} aria-valuenow={w}>
        <div className={`bar-fill${pct > 80 ? " hot" : ""}`} style={{ width: `${Math.min(100, pct)}%` }} />
        <div className="bar-mark" style={{ left: "80%" }} />
      </div>
      <span className="bar-value">{live ? t("monitorApp.watts", { w, max: maxW, pct }) : t("monitorApp.down")}</span>
    </div>
  );
}

const TABS = ["Alerts", "Traffic", "Sessions", "Power", "Optics"] as const;
type Tab = (typeof TABS)[number];
const TAB_TEXT: Record<Tab, MessageKey> = { Alerts: "monitorApp.tab.alerts", Traffic: "monitorApp.tab.traffic", Sessions: "monitorApp.tab.sessions", Power: "monitorApp.tab.power", Optics: "monitorApp.tab.optics" };

/**
 * Monitor app: alerts with acknowledge, traffic charts with the 95th percentile, sessions, rack power and optical power.
 * `device` (the Map's Monitor action) opens on Traffic with links and sessions of that device only; `alert` (a todo's
 * link) opens on Alerts with that alert marked; a new `nav` applies them again.
 */
export function Monitor({
  client,
  view,
  device,
  alert,
  nav,
  onAddTodo,
}: {
  client: Pick<Client, "monitorView" | "ackAlert">;
  view: unknown;
  device?: string | undefined;
  alert?: string | undefined;
  nav?: string | undefined;
  /** Adds a todo linking back to an alert (its "Add to todo" button). */
  onAddTodo?: (text: string, link: TodoLink) => Promise<unknown>;
}) {
  const tr = useT();
  const { data, error } = useLoad(() => client.monitorView(), view);
  const [tab, setTab] = useState<Tab>(device ? "Traffic" : "Alerts");
  const [ackError, setAckError] = useState<string | null>(null);
  const [only, setOnly] = useState(device ?? null);
  const [marked, setMarked] = useState(alert ?? null);
  const [applied, setApplied] = useState(nav);
  if (nav !== applied) {
    setApplied(nav);
    setOnly(device ?? null);
    setMarked(alert ?? null);
    if (device) setTab("Traffic");
    if (alert) setTab("Alerts");
  }
  const samples = data?.samples ?? [];
  const latest = samples.at(-1);
  const alerts = data?.alerts ?? [];
  const firing = alerts.filter((a) => a.state === "firing").length;
  const order = { firing: 0, acked: 1, resolved: 2 };
  const sorted = [...alerts].sort((a, b) => order[a.state] - order[b.state] || b.since - a.since);
  const ack = async (id: string) => {
    try {
      await client.ackAlert(id);
      setAckError(null);
    } catch (e) {
      setAckError(errorText(tr, e));
    }
  };
  const noSamples = <p className="muted">{tr("monitorApp.noSamples")}</p>;
  const linkKeys = [...new Set(samples.flatMap((s) => Object.keys(s.links)))].filter((k) => only === null || k.split("|").some((end) => end.split(":")[0] === only)).sort();
  // Sessions configured today, plus lost ones still alerting (a lost OSPF neighbour leaves the sample).
  const downKeys = alerts.filter((a) => a.rule === "session-down" && a.state !== "resolved").map((a) => a.target);
  const sessionKeys = [...new Set([...Object.keys(latest?.sessions ?? {}), ...downKeys])].filter((k) => only === null || k.split(":")[1] === only).sort();
  const racks = latest ? [...new Set(Object.keys(latest.feeds).map((k) => k.slice(0, k.lastIndexOf(":"))))] : [];

  return (
    <div className="monitor app-col">
      <div className="app-tabs" role="tablist">
        {TABS.map((t) => (
          <button key={t} type="button" role="tab" aria-selected={t === tab} onClick={() => setTab(t)}>
            {tr(TAB_TEXT[t])}
            {t === "Alerts" && firing > 0 && <span className="count-badge">{firing}</span>}
          </button>
        ))}
        <span className="app-spacer" />
        {only && (
          <>
            <span>{tr("monitorApp.device", { dev: only })}</span>
            <button type="button" onClick={() => setOnly(null)}>
              {tr("monitorApp.allDevices")}
            </button>
          </>
        )}
        {latest && <span className="muted">{tr("monitorApp.lastSample", { day: latest.day })}</span>}
      </div>
      {(error ?? ackError) && (
        <p className="app-status error" role="status">
          {error ?? ackError}
        </p>
      )}
      <div className="app-scroll" role="tabpanel" aria-label={tr(TAB_TEXT[tab])}>
        {tab === "Alerts" &&
          (sorted.length === 0 ? (
            <p className="muted">{tr("monitorApp.noAlerts")}</p>
          ) : (
            <table className="grid" aria-label={tr("monitorApp.tab.alerts")}>
              <thead>
                <tr>
                  <th>{tr("monitorApp.severity")}</th>
                  <th>{tr("monitorApp.alert")}</th>
                  <th>{tr("monitorApp.target")}</th>
                  <th>{tr("monitorApp.detail")}</th>
                  <th>{tr("monitorApp.since")}</th>
                  <th>{tr("monitorApp.state")}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {sorted.map((a) => (
                  <tr key={a.id} className={`alert ${a.state}${a.severity === "critical" && a.state !== "resolved" ? " critical" : ""}${a.id === marked ? " selected" : ""}`}>
                    <td>{tr("monitorApp.severityValue", { severity: a.severity })}</td>
                    <td>{tr(RULE_NAMES[a.rule])}</td>
                    <td>{targetText(tr, a)}</td>
                    <td>{tr.text(a.detail)}</td>
                    <td>{tr("finance.dayN", { day: a.since })}</td>
                    <td>{a.state === "resolved" ? tr("monitorApp.resolved", { day: a.resolvedDay ?? a.since }) : tr("monitorApp.stateValue", { state: a.state })}</td>
                    <td>
                      {a.state === "firing" && (
                        <button type="button" onClick={() => void ack(a.id)}>
                          {tr("monitorApp.ack")}
                        </button>
                      )}
                      {onAddTodo && a.state !== "resolved" && <AddTodoButton onAdd={() => onAddTodo(`${tr(RULE_NAMES[a.rule])}: ${targetText(tr, a)}`, { kind: "alert", id: a.id })} />}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ))}
        {tab === "Traffic" && (latest ? (linkKeys.length === 0 && only ? <p className="muted">{tr("monitorApp.noLinks", { dev: only })}</p> : linkKeys.map((k) => <TrafficChart key={k} linkKey={k} samples={samples} />)) : noSamples)}
        {tab === "Sessions" &&
          (latest && sessionKeys.length === 0 ? (
            <p className="muted">{tr("monitorApp.noSessions")}</p>
          ) : latest ? (
            <table className="grid" aria-label={tr("monitorApp.tab.sessions")}>
              <thead>
                <tr>
                  <th>{tr("monitorApp.type")}</th>
                  <th>{tr("monitorApp.deviceCol")}</th>
                  <th>{tr("monitorApp.session")}</th>
                  <th>{tr("monitorApp.state")}</th>
                  <th>{tr("monitorApp.since")}</th>
                </tr>
              </thead>
              <tbody>
                {sessionKeys.map((k) => {
                  const [type, dev, ...rest] = k.split(":");
                  const state = latest.sessions[k] ?? "Down";
                  const up = state === "Established" || state === "Full";
                  return (
                    <tr key={k}>
                      <td>{type === "bgp" ? "BGP" : "OSPF"}</td>
                      <td>{dev}</td>
                      <td>{rest.join(" ")}</td>
                      <td>
                        <span className={`badge ${up ? "up" : "down"}`}>{state}</span>
                      </td>
                      <td>{tr("finance.dayN", { day: since(samples, k, state) })}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          ) : (
            noSamples
          ))}
        {tab === "Power" &&
          (latest
            ? racks.map((r) => (
                <section key={r} className="power-rack" aria-label={tr("monitorApp.powerOf", { rack: r })}>
                  <h4>{r}</h4>
                  {(["A", "B"] as const).map((f) => {
                    const feed = latest.feeds[`${r}:${f}`];
                    return feed && <Bar key={f} label={tr("monitorApp.feedLabel", { feed: f })} {...feed} />;
                  })}
                </section>
              ))
            : noSamples)}
        {tab === "Optics" &&
          (latest ? (
            <table className="grid" aria-label={tr("monitorApp.tab.optics")}>
              <thead>
                <tr>
                  <th>{tr("monitorApp.port")}</th>
                  <th className="num">Rx</th>
                </tr>
              </thead>
              <tbody>
                {Object.entries(latest.rx)
                  .sort(([a], [b]) => a.localeCompare(b, "en", { numeric: true }))
                  .map(([port, rx]) => (
                    <tr key={port} className={rx === LOS_DBM ? "los" : undefined}>
                      <td>{portText(port)}</td>
                      <td className="num">{rx === LOS_DBM ? "LOS" : `${rx.toFixed(1)} dBm`}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          ) : (
            noSamples
          ))}
      </div>
    </div>
  );
}
