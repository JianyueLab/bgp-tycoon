import { useState } from "preact/hooks";
import { CAPACITY_STEP_MBPS, speedLabel } from "@bgp-tycoon/engine";
import { view, world } from "../../store.ts";
import { TransitList } from "../Contracts.tsx";
import { playerRouters, related, speedChoices, transitQuote } from "../quote.ts";
import { Term } from "../Term.tsx";
import { Field, Modal, TransitCost } from "./Modal.tsx";

/** True for a commit the engine accepts on a port of `portMbps`. */
export function validCommit(commitMbps: number, portMbps: number): boolean {
  return Number.isSafeInteger(commitMbps) && commitMbps >= CAPACITY_STEP_MBPS && commitMbps % CAPACITY_STEP_MBPS === 0 && commitMbps <= portMbps;
}

export function CommitError({ portMbps }: { portMbps: number }) {
  return (
    <p class="error">
      Commit: {CAPACITY_STEP_MBPS}–{portMbps} Mbps in steps of {CAPACITY_STEP_MBPS} (at most the {speedLabel(portMbps)} port).
    </p>
  );
}

export function OrderTransit() {
  const w = world.value;
  const v = view.value;
  const [routerId, setRouter] = useState<number | null>(null);
  const [providerAsn, setProvider] = useState<number | null>(null);
  const [port, setPort] = useState(10_000);
  const [commit, setCommit] = useState(1000);
  if (!w) return null;
  const routers = playerRouters(w);
  const r = routers.find((x) => x.id === routerId) ?? routers[0];
  const speeds = r ? speedChoices(w, [{ router: r }]) : [];
  const portMbps = speeds.includes(port) ? port : (speeds.at(-1) ?? port);
  const valid = validCommit(commit, portMbps);
  // Providers with a router in the city of `r`, priced at a valid size so the list does not flicker while typing.
  const providers = r ? w.ases.filter((a) => !related(w, w.playerAsn, a.asn) && transitQuote(w, a, r, portMbps, CAPACITY_STEP_MBPS) !== null) : [];
  const p = providers.find((a) => a.asn === providerAsn) ?? providers[0];
  const q = p && r && valid ? transitQuote(w, p, r, portMbps, commit) : null;
  return (
    <Modal title="Order transit" action={q && p && r ? { type: "orderTransit", provider: p.asn, router: r.id, portMbps, commitMbps: commit } : null} confirm="Order">
      <Field label="Router">
        <select
          name="router"
          value={r?.id}
          onChange={(e) => {
            setRouter(Number(e.currentTarget.value));
            setProvider(null);
          }}
        >
          {routers.map((x) => (
            <option value={x.id}>{x.hostname}</option>
          ))}
        </select>
      </Field>
      {p ? (
        <Field label="Provider">
          <select name="provider" value={p.asn} onChange={(e) => setProvider(Number(e.currentTarget.value))}>
            {providers.map((a) => (
              <option value={a.asn}>
                AS{a.asn} {a.name} ({a.kind === "tier1" ? "tier 1" : "tier 2"})
              </option>
            ))}
          </select>
        </Field>
      ) : (
        <p class="error">No transit provider in this city that you do not already buy from.</p>
      )}
      <Field label="Port">
        <select name="port" value={portMbps} onChange={(e) => setPort(Number(e.currentTarget.value))}>
          {speeds.map((s) => (
            <option value={s}>{speedLabel(s)}</option>
          ))}
        </select>
      </Field>
      <Field
        label={
          <>
            <Term id="commit">Commit</Term> (Mbps)
          </>
        }
      >
        <input name="commit" type="number" min={CAPACITY_STEP_MBPS} max={portMbps} step={CAPACITY_STEP_MBPS} value={commit} onInput={(e) => setCommit(Number(e.currentTarget.value))} />
      </Field>
      {!valid ? <CommitError portMbps={portMbps} /> : null}
      {q ? <TransitCost quote={q} portMbps={portMbps} commitMbps={commit} p95Mbps={0} /> : null}
      {v ? <TransitList w={w} v={v} /> : null}
    </Modal>
  );
}
