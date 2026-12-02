import { useState } from "react";
import type { Alert, Client, Sample } from "../rpc.ts";
import { errorText, useLoad } from "./useLoad.ts";
import { useT } from "../i18n.tsx";

/** Days a traffic chart spans. */
export const CHART_DAYS = 90;
const LOS_DBM = -40;

export const RULE_NAMES: Record<Alert["rule"], string> = {
  "link-utilisation": "Link utilisation",
  "session-down": "Session down",
  "optical-los": "Optical LOS",
  "optical-abnormal": "Optical power abnormal",
  "rack-power": "Rack power",
  "single-fed": "Single-fed device",
  "pdu-trip": "PDU trip",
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
/** `bgp:r1:upstream_b` → `r1 BGP upstream_b`; `ospf:r1:eth3:v2` → `r1 OSPFv2 eth3`. */
function sessionText(key: string): string {
  const [type, dev, name, v] = key.split(":");
  return type === "bgp" ? `${dev} BGP ${name}` : `${dev} OSPF${v ?? ""} ${name}`;
}

/** An alert target as people read it, by rule. */
export function targetText(a: Pick<Alert, "rule" | "target">): string {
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
      return a.target.replace(/:(A|B)$/, " feed $1");
    case "single-fed":
      return a.target;
  }
}

function TrafficChart({ linkKey, samples }: { linkKey: string; samples: Sample[] }) {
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
          {a} → {b} {now?.ab ?? 0} Mbps
        </span>
        <span className="legend ba">
          {b} → {a} {now?.ba ?? 0} Mbps
        </span>
        <span className="legend p95">95th {p95} Mbps</span>
        {now && <span className="muted">of {now.capacity} Mbps</span>}
      </figcaption>
      <svg viewBox={`-2 -2 ${W + 4} ${H + 16}`} role="img" aria-label={`Traffic ${linkText(linkKey)}`}>
        <rect x={0} y={0} width={W} height={H} className="chart-bg" />
        <polyline points={line((p) => p.ab)} className="series ab" />
        <polyline points={line((p) => p.ba)} className="series ba" />
        <line x1={0} x2={W} y1={y(p95)} y2={y(p95)} className="series p95" data-mbps={p95} />
        {/* Before 90 days have passed, the chart starts at day 1, part-way across; its label is left out when it would meet the end label. */}
        {x(Math.max(1, first)) < W - 90 && (
          <text x={x(Math.max(1, first))} y={H + 13} className="axis">
            day {Math.max(1, first)}
          </text>
        )}
        <text x={W} y={H + 13} className="axis" textAnchor="end">
          day {last}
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
  const pct = Math.round((100 * w) / maxW);
  return (
    <div className={`bar-row${live ? "" : " down"}`}>
      <span className="bar-label">{label}</span>
      <div className="bar" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={maxW} aria-valuenow={w}>
        <div className={`bar-fill${pct > 80 ? " hot" : ""}`} style={{ width: `${Math.min(100, pct)}%` }} />
        <div className="bar-mark" style={{ left: "80%" }} />
      </div>
      <span className="bar-value">{live ? `${w} W / ${maxW} W (${pct}%)` : "down"}</span>
    </div>
  );
}

const TABS = ["Alerts", "Traffic", "Sessions", "Power", "Optics"] as const;
type Tab = (typeof TABS)[number];

/**
 * Monitor app: alerts with acknowledge, traffic charts with the 95th percentile, sessions, rack power and optical power.
 * `device` (the Map's Monitor action) opens on Traffic with links and sessions of that device only; a new `nav` applies it again.
 */
export function Monitor({ client, view, device, nav }: { client: Pick<Client, "monitorView" | "ackAlert">; view: unknown; device?: string | undefined; nav?: string | undefined }) {
  const tr = useT();
  const { data, error } = useLoad(() => client.monitorView(), view);
  const [tab, setTab] = useState<Tab>(device ? "Traffic" : "Alerts");
  const [ackError, setAckError] = useState<string | null>(null);
  const [only, setOnly] = useState(device ?? null);
  const [applied, setApplied] = useState(nav);
  if (nav !== applied) {
    setApplied(nav);
    setOnly(device ?? null);
    if (device) setTab("Traffic");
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
      setAckError(errorText(e));
    }
  };
  const noSamples = <p className="muted">No samples yet. Monitor takes one sample at the end of each day.</p>;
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
            {t}
            {t === "Alerts" && firing > 0 && <span className="menubar-badge">{firing}</span>}
          </button>
        ))}
        <span className="app-spacer" />
        {only && (
          <>
            <span>Device: {only}</span>
            <button type="button" onClick={() => setOnly(null)}>
              All devices
            </button>
          </>
        )}
        {latest && <span className="muted">Last sample: day {latest.day}</span>}
      </div>
      {(error ?? ackError) && (
        <p className="app-status error" role="status">
          {error ?? ackError}
        </p>
      )}
      <div className="app-scroll" role="tabpanel" aria-label={tab}>
        {tab === "Alerts" &&
          (sorted.length === 0 ? (
            <p className="muted">No alerts.</p>
          ) : (
            <table className="grid" aria-label="Alerts">
              <thead>
                <tr>
                  <th>Severity</th>
                  <th>Alert</th>
                  <th>Target</th>
                  <th>Detail</th>
                  <th>Since</th>
                  <th>State</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {sorted.map((a) => (
                  <tr key={a.id} className={`alert ${a.state}${a.severity === "critical" && a.state !== "resolved" ? " critical" : ""}`}>
                    <td>{a.severity}</td>
                    <td>{RULE_NAMES[a.rule]}</td>
                    <td>{targetText(a)}</td>
                    <td>{tr.text(a.detail)}</td>
                    <td>day {a.since}</td>
                    <td>{a.state === "resolved" ? `resolved day ${a.resolvedDay}` : a.state}</td>
                    <td>
                      {a.state === "firing" && (
                        <button type="button" onClick={() => void ack(a.id)}>
                          Ack
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ))}
        {tab === "Traffic" && (latest ? (linkKeys.length === 0 && only ? <p className="muted">No links on {only}.</p> : linkKeys.map((k) => <TrafficChart key={k} linkKey={k} samples={samples} />)) : noSamples)}
        {tab === "Sessions" &&
          (latest && sessionKeys.length === 0 ? (
            <p className="muted">No BGP or OSPF sessions configured yet.</p>
          ) : latest ? (
            <table className="grid" aria-label="Sessions">
              <thead>
                <tr>
                  <th>Type</th>
                  <th>Device</th>
                  <th>Session</th>
                  <th>State</th>
                  <th>Since</th>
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
                      <td>day {since(samples, k, state)}</td>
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
                <section key={r} className="power-rack" aria-label={`Power ${r}`}>
                  <h4>{r}</h4>
                  {(["A", "B"] as const).map((f) => {
                    const feed = latest.feeds[`${r}:${f}`];
                    return feed && <Bar key={f} label={`Feed ${f}`} {...feed} />;
                  })}
                </section>
              ))
            : noSamples)}
        {tab === "Optics" &&
          (latest ? (
            <table className="grid" aria-label="Optics">
              <thead>
                <tr>
                  <th>Port</th>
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
