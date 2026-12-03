import type { MessageKey } from "@bgp-tycoon/i18n";
import { useState } from "react";
import { useT, type Translator } from "../../i18n.tsx";
import type { Application, Client, RegistryView, RovStatus } from "../../rpc.ts";
import { errorText, useLoad } from "../useLoad.ts";
import { Site } from "./Site.tsx";

type RirClient = Pick<Client, "registryView" | "rirApply" | "rirReply" | "roaAdd" | "roaRemove" | "routeAdd" | "routeRemove" | "asSetSet" | "rirAsns" | "asnReturn">;

const SECTIONS = ["Resources", "ROAs", "IRR objects"] as const;
type Section = (typeof SECTIONS)[number];
const SECTION_TEXT: Record<Section, MessageKey> = { Resources: "rir.resources", ROAs: "rir.roas", "IRR objects": "rir.irr" };

const lengths = (r: { min: number; max: number }) => Array.from({ length: r.max - r.min + 1 }, (_, i) => r.min + i);

const ROV_TEXT: Record<RovStatus, MessageKey> = { valid: "rir.rov.valid", invalid: "rir.rov.invalid", notfound: "rir.rov.notfound" };

function appState(t: Translator, a: Application): string {
  if (a.state === "approved") return t("rir.app.approved", { prefix: a.prefix ?? "" });
  if (a.state === "info") return t("rir.app.info");
  return t("rir.app.review", { day: a.dueDay });
}

/** Parses `AS65001, 65002 AS65003` into ASNs; null when a word is not an AS number. */
export function parseAsns(text: string): number[] | null {
  const words = text.split(/[\s,]+/).filter(Boolean);
  const out: number[] = [];
  for (const w of words) {
    const m = /^(?:as)?(\d+)$/i.exec(w);
    if (!m) return null;
    out.push(Number(m[1]));
  }
  return out;
}

function ApplyForm({ reg, onSubmit }: { reg: RegistryView; onSubmit: (af: 4 | 6, len: number, text: string) => Promise<boolean> }) {
  const t = useT();
  const [af, setAf] = useState<4 | 6>(4);
  const [len, setLen] = useState(reg.lens[4].max);
  const [text, setText] = useState("");
  return (
    <form
      className="site-form"
      aria-label={t("rir.apply")}
      onSubmit={async (e) => {
        e.preventDefault();
        if (await onSubmit(af, len, text)) setText("");
      }}
    >
      <label>
        {t("rir.family")}{" "}
        <select
          value={af}
          onChange={(e) => {
            const v = Number(e.target.value) as 4 | 6;
            setAf(v);
            setLen(reg.lens[v].max);
          }}
        >
          <option value={4}>IPv4</option>
          <option value={6}>IPv6</option>
        </select>
      </label>
      <label>
        {t("rir.size")}{" "}
        <select value={len} onChange={(e) => setLen(Number(e.target.value))}>
          {lengths(reg.lens[af]).map((l) => (
            <option key={l} value={l}>
              /{l}
            </option>
          ))}
        </select>
      </label>
      <label className="wide">
        {t("rir.justificationFor")}
        <textarea rows={3} value={text} onChange={(e) => setText(e.target.value)} />
      </label>
      <span className={text.trim().length < reg.minJustification ? "muted" : undefined}>{t("rir.characters", { n: text.trim().length, min: reg.minJustification })}</span>
      <button type="submit">{t("rir.submit")}</button>
    </form>
  );
}

function ReplyForm({ app, reg, onSubmit }: { app: Application; reg: RegistryView; onSubmit: (text: string, len: number) => Promise<boolean> }) {
  const t = useT();
  const [text, setText] = useState(app.justification);
  const [len, setLen] = useState(app.len);
  return (
    <form
      className="site-form"
      aria-label={t("rir.replyTo", { id: app.id })}
      onSubmit={(e) => {
        e.preventDefault();
        void onSubmit(text, len);
      }}
    >
      <strong>{t("rir.needsInfo", { id: app.id })}</strong>
      <label>
        {t("rir.size")}{" "}
        <select value={len} onChange={(e) => setLen(Number(e.target.value))}>
          {lengths(reg.lens[app.af]).map((l) => (
            <option key={l} value={l}>
              /{l}
            </option>
          ))}
        </select>
      </label>
      <label className="wide">
        {t("rir.justification")}
        <textarea rows={3} value={text} onChange={(e) => setText(e.target.value)} />
      </label>
      <button type="submit">{t("rir.sendReply")}</button>
    </form>
  );
}

/** `portal.rir.example`: allocations and applications, ROAs, IRR route objects and the as-set. */
export function RirPortal({ client, view }: { client: RirClient; view: { day: number } | null }) {
  const t = useT();
  const { data: reg, error, reload } = useLoad(() => client.registryView(), view);
  const asns = useLoad(() => client.rirAsns(), view).data ?? [];
  const [section, setSection] = useState<Section>("Resources");
  // An action's outcome, for the day it happened; another section or another day shows none.
  const [status, setStatus] = useState<{ text: string; error: boolean; day: number | undefined } | null>(null);
  const [roa, setRoa] = useState({ prefix: "", maxLen: "", asn: "" });
  const [route, setRoute] = useState({ prefix: "", origin: "" });
  const [members, setMembers] = useState<string | null>(null);

  /** Runs a portal action, reporting success or the RIR's refusal. */
  const run = async (done: string, f: () => Promise<unknown>): Promise<boolean> => {
    try {
      await f();
      setStatus({ text: done, error: false, day: view?.day });
      reload();
      return true;
    } catch (e) {
      setStatus({ text: errorText(t, e), error: true, day: view?.day });
      return false;
    }
  };

  if (!reg) return <p className={error ? "app-status error" : "muted"}>{error ?? t("common.loading")}</p>;
  const has = (list: { prefix: string }[], prefix: string) => list.some((x) => x.prefix === prefix);
  const pending = reg.applications.filter((a) => a.state === "info");
  const missing = <span className="badge down">{t("rir.missing")}</span>;

  return (
    <Site name={t("rir.name")} tagline={t("rir.tagline", { asn: reg.asn })} theme="rir" sections={SECTIONS} label={(s) => t(SECTION_TEXT[s])} section={section} onSection={(s) => (setSection(s), setStatus(null))}>
      {status && status.day === view?.day && (
        <p className={`site-status${status.error ? " error" : ""}`} role="status">
          {status.text}
        </p>
      )}
      {section === "Resources" && (
        <>
          <h4>{t("rir.allocationsTitle")}</h4>
          <table className="grid" aria-label={t("rir.allocations")}>
            <thead>
              <tr>
                <th>{t("rir.prefix")}</th>
                <th>{t("rir.since")}</th>
                <th>{t("rir.routeObject")}</th>
                <th>ROA</th>
              </tr>
            </thead>
            <tbody>
              {reg.allocations.map((a) => (
                <tr key={a.prefix}>
                  <td>{a.prefix}</td>
                  <td>{a.day === 0 ? t("rir.opening") : t("finance.dayN", { day: a.day })}</td>
                  <td>{has(reg.routes, a.prefix) ? t("ix.yes") : missing}</td>
                  <td>{has(reg.roas, a.prefix) ? t("ix.yes") : missing}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <h4>{t("rir.asnsTitle")}</h4>
          <table className="grid" aria-label={t("rir.asnsTitle")}>
            <thead>
              <tr>
                <th>ASN</th>
                <th>{t("rir.asnHolder")}</th>
                <th>{t("rir.since")}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {asns.map((a) => (
                <tr key={a.asn}>
                  <td>AS{a.asn}</td>
                  <td>{a.holder}</td>
                  <td>{a.since === 0 ? t("rir.opening") : t("finance.dayN", { day: a.since })}</td>
                  <td>
                    {a.primary ? (
                      <span className="muted">{t("rir.asnPrimary")}</span>
                    ) : (
                      <button type="button" onClick={() => void run(t("rir.asnReturnedStatus", { asn: a.asn }), () => client.asnReturn(a.asn))}>
                        {t("rir.returnAsn")}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <h4>{t("rir.applications")}</h4>
          {reg.applications.length === 0 ? (
            <p className="muted">{t("rir.noApplications")}</p>
          ) : (
            <table className="grid" aria-label={t("rir.applications")}>
              <thead>
                <tr>
                  <th>{t("rir.request")}</th>
                  <th>{t("rir.size")}</th>
                  <th>{t("rir.submitted")}</th>
                  <th>{t("rir.state")}</th>
                </tr>
              </thead>
              <tbody>
                {reg.applications.map((a) => (
                  <tr key={a.id}>
                    <td>{a.id}</td>
                    <td>
                      IPv{a.af} /{a.len}
                    </td>
                    <td>{t("finance.dayN", { day: a.submitted })}</td>
                    <td>{appState(t, a)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {pending.map((a) => (
            <ReplyForm key={a.id} app={a} reg={reg} onSubmit={(text, len) => run(t("rir.replySent", { id: a.id }), () => client.rirReply(a.id, text, len))} />
          ))}
          <h4>{t("rir.apply")}</h4>
          <p className="muted">{t("rir.applyNote", { v4: reg.lens[4].max, v6: reg.lens[6].max, min: reg.minJustification })}</p>
          <ApplyForm reg={reg} onSubmit={(af, len, text) => run(t("rir.applied"), () => client.rirApply(af, len, text))} />
        </>
      )}
      {section === "ROAs" && (
        <>
          <p className="muted">{t("rir.roaNote")}</p>
          <table className="grid" aria-label={t("rir.roas")}>
            <thead>
              <tr>
                <th>{t("rir.prefix")}</th>
                <th>{t("rir.maxLength")}</th>
                <th>{t("rir.originAs")}</th>
                <th>{t("rir.maintainer")}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {reg.roas.map((r) => (
                <tr key={`${r.prefix} ${r.maxLen} ${r.asn}`}>
                  <td>{r.prefix}</td>
                  <td>/{r.maxLen}</td>
                  <td>AS{r.asn}</td>
                  <td>{r.maintainer}</td>
                  <td>
                    <button type="button" onClick={() => void run(t("rir.roaRemoved", { prefix: r.prefix }), () => client.roaRemove(r.prefix, r.maxLen, r.asn))}>
                      {t("rir.remove")}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <form
            className="site-form"
            aria-label={t("rir.createRoa")}
            onSubmit={(e) => {
              e.preventDefault();
              const maxLen = roa.maxLen === "" ? Number(roa.prefix.split("/")[1]) : Number(roa.maxLen);
              const asn = roa.asn === "" ? reg.asn : Number(roa.asn.replace(/^as/i, ""));
              void run(t("rir.roaCreated", { prefix: roa.prefix }), () => client.roaAdd(roa.prefix.trim(), maxLen, asn)).then((ok) => ok && setRoa({ prefix: "", maxLen: "", asn: "" }));
            }}
          >
            <label>
              {t("rir.prefix")} <input value={roa.prefix} onChange={(e) => setRoa({ ...roa, prefix: e.target.value })} placeholder={reg.allocations[0]?.prefix} />
            </label>
            <label>
              {t("rir.maxLength")} <input value={roa.maxLen} onChange={(e) => setRoa({ ...roa, maxLen: e.target.value })} placeholder={t("rir.prefixLength")} size={6} />
            </label>
            <label>
              {t("rir.originAs")} <input value={roa.asn} onChange={(e) => setRoa({ ...roa, asn: e.target.value })} placeholder={String(reg.asn)} size={10} />
            </label>
            <button type="submit">{t("rir.createRoa")}</button>
          </form>
        </>
      )}
      {section === "IRR objects" && (
        <>
          <p className="muted">{t("rir.irrNote")}</p>
          <table className="grid" aria-label={t("rir.routeObjects")}>
            <thead>
              <tr>
                <th>{t("rir.object")}</th>
                <th>{t("rir.prefix")}</th>
                <th>{t("rir.origin")}</th>
                <th>RPKI</th>
                <th>{t("rir.maintainer")}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {reg.routes.map((r) => (
                <tr key={`${r.prefix} ${r.origin}`}>
                  <td>{r.prefix.includes(":") ? "route6" : "route"}</td>
                  <td>{r.prefix}</td>
                  <td>AS{r.origin}</td>
                  <td>
                    <span className={`badge ${r.rov === "valid" ? "up" : r.rov === "invalid" ? "down" : "none"}`}>{t(ROV_TEXT[r.rov])}</span>
                  </td>
                  <td>{r.maintainer}</td>
                  <td>
                    {r.holder === "self" && (
                      <button type="button" onClick={() => void run(t("rir.routeRemoved", { prefix: r.prefix }), () => client.routeRemove(r.prefix, r.origin))}>
                        {t("rir.remove")}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <form
            className="site-form"
            aria-label={t("rir.createRoute")}
            onSubmit={(e) => {
              e.preventDefault();
              const origin = route.origin === "" ? reg.asn : Number(route.origin.replace(/^as/i, ""));
              void run(t("rir.routeCreated", { prefix: route.prefix }), () => client.routeAdd(route.prefix.trim(), origin)).then((ok) => ok && setRoute({ prefix: "", origin: "" }));
            }}
          >
            <label>
              {t("rir.prefix")} <input value={route.prefix} onChange={(e) => setRoute({ ...route, prefix: e.target.value })} placeholder={reg.allocations[0]?.prefix} />
            </label>
            <label>
              {t("rir.originAs")} <input value={route.origin} onChange={(e) => setRoute({ ...route, origin: e.target.value })} placeholder={String(reg.asn)} size={10} />
            </label>
            <button type="submit">{t("rir.createRoute")}</button>
          </form>
          <h4>as-set {reg.asSet.name}</h4>
          <p className="muted">{t("rir.asSetNote", { asn: reg.asn })}</p>
          <form
            className="site-form"
            aria-label={t("rir.asSetMembers")}
            onSubmit={(e) => {
              e.preventDefault();
              const asns = parseAsns(members ?? "");
              if (asns === null) return setStatus({ text: t("rir.badMembers"), error: true, day: view?.day });
              void run(t("rir.asSetSaved", { name: reg.asSet.name }), () => client.asSetSet(asns)).then((ok) => ok && setMembers(null));
            }}
          >
            <label className="wide">
              {t("rir.members")}
              <input value={members ?? reg.asSet.members.map((m) => `AS${m}`).join(", ")} onChange={(e) => setMembers(e.target.value)} placeholder={t("rir.none")} />
            </label>
            <button type="submit">{t("rir.saveAsSet")}</button>
          </form>
        </>
      )}
    </Site>
  );
}
