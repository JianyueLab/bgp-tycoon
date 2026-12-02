import { useState } from "react";
import type { Application, Client, RegistryView, RovStatus } from "../../rpc.ts";
import { errorText, useLoad } from "../useLoad.ts";
import { Site } from "./Site.tsx";

type RirClient = Pick<Client, "registryView" | "rirApply" | "rirReply" | "roaAdd" | "roaRemove" | "routeAdd" | "routeRemove" | "asSetSet">;

const SECTIONS = ["Resources", "ROAs", "IRR objects"] as const;
type Section = (typeof SECTIONS)[number];

const lengths = (r: { min: number; max: number }) => Array.from({ length: r.max - r.min + 1 }, (_, i) => r.min + i);

export const ROV_TEXT: Record<RovStatus, string> = { valid: "RPKI valid", invalid: "RPKI invalid", notfound: "no ROA" };

function appState(a: Application): string {
  if (a.state === "approved") return `approved: ${a.prefix}`;
  if (a.state === "info") return "more information needed";
  return `in review, answer by day ${a.dueDay}`;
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
  const [af, setAf] = useState<4 | 6>(4);
  const [len, setLen] = useState(reg.lens[4].max);
  const [text, setText] = useState("");
  return (
    <form
      className="site-form"
      aria-label="Apply for addresses"
      onSubmit={async (e) => {
        e.preventDefault();
        if (await onSubmit(af, len, text)) setText("");
      }}
    >
      <label>
        Family{" "}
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
        Size{" "}
        <select value={len} onChange={(e) => setLen(Number(e.target.value))}>
          {lengths(reg.lens[af]).map((l) => (
            <option key={l} value={l}>
              /{l}
            </option>
          ))}
        </select>
      </label>
      <label className="wide">
        Justification: what the addresses are for
        <textarea rows={3} value={text} onChange={(e) => setText(e.target.value)} />
      </label>
      <span className={text.trim().length < reg.minJustification ? "muted" : undefined}>
        {text.trim().length} characters (at least {reg.minJustification})
      </span>
      <button type="submit">Submit application</button>
    </form>
  );
}

function ReplyForm({ app, reg, onSubmit }: { app: Application; reg: RegistryView; onSubmit: (text: string, len: number) => Promise<boolean> }) {
  const [text, setText] = useState(app.justification);
  const [len, setLen] = useState(app.len);
  return (
    <form
      className="site-form"
      aria-label={`Reply to ${app.id}`}
      onSubmit={(e) => {
        e.preventDefault();
        void onSubmit(text, len);
      }}
    >
      <strong>{app.id}: the RIR needs more information</strong>
      <label>
        Size{" "}
        <select value={len} onChange={(e) => setLen(Number(e.target.value))}>
          {lengths(reg.lens[app.af]).map((l) => (
            <option key={l} value={l}>
              /{l}
            </option>
          ))}
        </select>
      </label>
      <label className="wide">
        Justification
        <textarea rows={3} value={text} onChange={(e) => setText(e.target.value)} />
      </label>
      <button type="submit">Send reply</button>
    </form>
  );
}

/** `portal.rir.example`: allocations and applications, ROAs, IRR route objects and the as-set. */
export function RirPortal({ client, view }: { client: RirClient; view: unknown }) {
  const { data: reg, error, reload } = useLoad(() => client.registryView(), view);
  const [section, setSection] = useState<Section>("Resources");
  const [status, setStatus] = useState<{ text: string; error: boolean } | null>(null);
  const [roa, setRoa] = useState({ prefix: "", maxLen: "", asn: "" });
  const [route, setRoute] = useState({ prefix: "", origin: "" });
  const [members, setMembers] = useState<string | null>(null);

  /** Runs a portal action, reporting success or the RIR's refusal. */
  const run = async (done: string, f: () => Promise<unknown>): Promise<boolean> => {
    try {
      await f();
      setStatus({ text: done, error: false });
      reload();
      return true;
    } catch (e) {
      setStatus({ text: errorText(e), error: true });
      return false;
    }
  };

  if (!reg) return <p className={error ? "app-status error" : "muted"}>{error ?? "Loading…"}</p>;
  const has = (list: { prefix: string }[], prefix: string) => list.some((x) => x.prefix === prefix);
  const pending = reg.applications.filter((a) => a.state === "info");

  return (
    <Site name="RIR portal" tagline={`Member AS${reg.asn}`} theme="rir" sections={SECTIONS} section={section} onSection={setSection}>
      {status && (
        <p className={`site-status${status.error ? " error" : ""}`} role="status">
          {status.text}
        </p>
      )}
      {section === "Resources" && (
        <>
          <h4>Your allocations</h4>
          <table className="grid" aria-label="Allocations">
            <thead>
              <tr>
                <th>Prefix</th>
                <th>Since</th>
                <th>Route object</th>
                <th>ROA</th>
              </tr>
            </thead>
            <tbody>
              {reg.allocations.map((a) => (
                <tr key={a.prefix}>
                  <td>{a.prefix}</td>
                  <td>{a.day === 0 ? "opening" : `day ${a.day}`}</td>
                  <td>{has(reg.routes, a.prefix) ? "yes" : <span className="badge down">missing</span>}</td>
                  <td>{has(reg.roas, a.prefix) ? "yes" : <span className="badge down">missing</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <h4>Applications</h4>
          {reg.applications.length === 0 ? (
            <p className="muted">No applications.</p>
          ) : (
            <table className="grid" aria-label="Applications">
              <thead>
                <tr>
                  <th>Request</th>
                  <th>Size</th>
                  <th>Submitted</th>
                  <th>State</th>
                </tr>
              </thead>
              <tbody>
                {reg.applications.map((a) => (
                  <tr key={a.id}>
                    <td>{a.id}</td>
                    <td>
                      IPv{a.af} /{a.len}
                    </td>
                    <td>day {a.submitted}</td>
                    <td>{appState(a)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {pending.map((a) => (
            <ReplyForm key={a.id} app={a} reg={reg} onSubmit={(text, len) => run(`Reply to ${a.id} sent. The RIR reviews it again in 3–5 working days.`, () => client.rirReply(a.id, text, len))} />
          ))}
          <h4>Apply for addresses</h4>
          <p className="muted">
            We answer in 3–5 working days. We assign at most twice what you hold plus one block (/{reg.lens[4].max} or /{reg.lens[6].max}), and need a justification of at least{" "}
            {reg.minJustification} characters.
          </p>
          <ApplyForm reg={reg} onSubmit={(af, len, text) => run("Application submitted. We will answer by mail.", () => client.rirApply(af, len, text))} />
        </>
      )}
      {section === "ROAs" && (
        <>
          <p className="muted">A ROA says which AS may originate a prefix, up to a maximum length. Upstreams and route servers drop RPKI-invalid routes.</p>
          <table className="grid" aria-label="ROAs">
            <thead>
              <tr>
                <th>Prefix</th>
                <th>Max length</th>
                <th>Origin AS</th>
                <th>Maintainer</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {reg.roas.map((r) => (
                <tr key={`${r.prefix} ${r.maxLen} ${r.asn}`}>
                  <td>{r.prefix}</td>
                  <td>/{r.maxLen}</td>
                  <td>AS{r.asn}</td>
                  <td>{r.holder === "self" ? "you" : r.holder}</td>
                  <td>
                    {r.holder === "self" && (
                      <button type="button" onClick={() => void run(`ROA for ${r.prefix} removed.`, () => client.roaRemove(r.prefix, r.maxLen, r.asn))}>
                        Remove
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <form
            className="site-form"
            aria-label="Create ROA"
            onSubmit={(e) => {
              e.preventDefault();
              const maxLen = roa.maxLen === "" ? Number(roa.prefix.split("/")[1]) : Number(roa.maxLen);
              const asn = roa.asn === "" ? reg.asn : Number(roa.asn.replace(/^as/i, ""));
              void run(`ROA for ${roa.prefix} created.`, () => client.roaAdd(roa.prefix.trim(), maxLen, asn)).then((ok) => ok && setRoa({ prefix: "", maxLen: "", asn: "" }));
            }}
          >
            <label>
              Prefix <input value={roa.prefix} onChange={(e) => setRoa({ ...roa, prefix: e.target.value })} placeholder={reg.allocations[0]?.prefix} />
            </label>
            <label>
              Max length <input value={roa.maxLen} onChange={(e) => setRoa({ ...roa, maxLen: e.target.value })} placeholder="prefix length" size={6} />
            </label>
            <label>
              Origin AS <input value={roa.asn} onChange={(e) => setRoa({ ...roa, asn: e.target.value })} placeholder={String(reg.asn)} size={10} />
            </label>
            <button type="submit">Create ROA</button>
          </form>
        </>
      )}
      {section === "IRR objects" && (
        <>
          <p className="muted">Upstreams and the IX route servers build their prefix filters from these objects. A prefix without a route object is dropped.</p>
          <table className="grid" aria-label="Route objects">
            <thead>
              <tr>
                <th>Object</th>
                <th>Prefix</th>
                <th>Origin</th>
                <th>RPKI</th>
                <th>Maintainer</th>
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
                    <span className={`badge ${r.rov === "valid" ? "up" : r.rov === "invalid" ? "down" : "none"}`}>{ROV_TEXT[r.rov]}</span>
                  </td>
                  <td>{r.holder === "self" ? "you" : r.holder}</td>
                  <td>
                    {r.holder === "self" && (
                      <button type="button" onClick={() => void run(`Route object for ${r.prefix} removed.`, () => client.routeRemove(r.prefix, r.origin))}>
                        Remove
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <form
            className="site-form"
            aria-label="Create route object"
            onSubmit={(e) => {
              e.preventDefault();
              const origin = route.origin === "" ? reg.asn : Number(route.origin.replace(/^as/i, ""));
              void run(`Route object for ${route.prefix} created.`, () => client.routeAdd(route.prefix.trim(), origin)).then((ok) => ok && setRoute({ prefix: "", origin: "" }));
            }}
          >
            <label>
              Prefix <input value={route.prefix} onChange={(e) => setRoute({ ...route, prefix: e.target.value })} placeholder={reg.allocations[0]?.prefix} />
            </label>
            <label>
              Origin AS <input value={route.origin} onChange={(e) => setRoute({ ...route, origin: e.target.value })} placeholder={String(reg.asn)} size={10} />
            </label>
            <button type="submit">Create route object</button>
          </form>
          <h4>as-set {reg.asSet.name}</h4>
          <p className="muted">Your customers' AS numbers. Upstreams accept route objects whose origin is AS{reg.asn} or a member.</p>
          <form
            className="site-form"
            aria-label="as-set members"
            onSubmit={(e) => {
              e.preventDefault();
              const asns = parseAsns(members ?? "");
              if (asns === null) return setStatus({ text: "Members must be AS numbers, e.g. AS65001, AS65002", error: true });
              void run(`${reg.asSet.name} saved.`, () => client.asSetSet(asns)).then((ok) => ok && setMembers(null));
            }}
          >
            <label className="wide">
              Members
              <input value={members ?? reg.asSet.members.map((m) => `AS${m}`).join(", ")} onChange={(e) => setMembers(e.target.value)} placeholder="none" />
            </label>
            <button type="submit">Save as-set</button>
          </form>
        </>
      )}
    </Site>
  );
}
