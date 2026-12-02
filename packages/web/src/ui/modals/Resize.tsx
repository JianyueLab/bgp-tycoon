import { useState } from "preact/hooks";
import { CAPACITY_STEP_MBPS, percentile95, speedLabel, type Action } from "@bgp-tycoon/engine";
import { mbps as formatMbps, money } from "../../format.ts";
import { view, world } from "../../store.ts";
import { transitTerms } from "../Contracts.tsx";
import { asByAsn, circuitQuote, speedChoices, transitMonthly } from "../quote.ts";
import { resizeTarget } from "../uiState.ts";
import { Cost, Field, Modal, TransitCost } from "./Modal.tsx";
import { CommitError, validCommit } from "./OrderTransit.tsx";

/** Resize: a transit contract's port and commit, or a backbone circuit's speed. Takes effect at once, without a setup fee. */
export function Resize() {
  const target = resizeTarget.value;
  if (!target) return null;
  return target.kind === "transit" ? <ResizeTransit provider={target.provider} /> : <ResizeCircuit link={target.link} />;
}

function ResizeTransit({ provider }: { provider: number }) {
  const w = world.value;
  const v = view.value;
  const t = v?.assets.contracts.find((c) => c.provider === provider);
  const [port, setPort] = useState(t?.portMbps ?? 10_000);
  const [commit, setCommit] = useState(t?.commitMbps ?? 1000);
  if (!w || !v || !t) return null;
  const as = asByAsn(w, provider);
  const link = w.links[t.link]!;
  const speeds = speedChoices(w, [{ router: w.routers[link.a.router]!, except: link.a.iface }, { router: w.routers[link.b.router]!, except: link.b.iface }]);
  const valid = validCommit(commit, port);
  const p95 = percentile95(t.samples);
  const circuit = v.assets.circuits.find((c) => c.link === t.link)!;
  const tier = as?.kind === "tier2" ? "tier2" : "tier1";
  const q = { kind: link.kind, setup: 0, ...transitMonthly(tier, circuitQuote(w, w.routers[link.a.router]!, w.routers[link.b.router]!, port).monthly, commit, p95) };
  const change: Action | null = valid && (port !== t.portMbps || commit !== t.commitMbps)
    ? { type: "resizeTransit", provider, ...(port !== t.portMbps ? { portMbps: port } : {}), ...(commit !== t.commitMbps ? { commitMbps: commit } : {}) }
    : null;
  const load = v.links.find((l) => l.id === t.link)?.mbps ?? 0;
  return (
    <Modal title={`Resize transit from AS${provider}`} action={change} confirm="Resize">
      <p>
        AS{provider} {as?.name ?? ""}: now {transitTerms(t)} · load {formatMbps(Math.round(load))} · 95th so far {formatMbps(Math.round(p95))} · circuit{" "}
        {money(circuit.monthlyCents)}/month
      </p>
      <Field label="Port">
        <select name="port" value={port} onChange={(e) => setPort(Number(e.currentTarget.value))}>
          {speeds.map((s) => (
            <option value={s}>{speedLabel(s)}</option>
          ))}
        </select>
      </Field>
      <Field label="Commit (Mbps)">
        <input name="commit" type="number" min={CAPACITY_STEP_MBPS} max={port} step={CAPACITY_STEP_MBPS} value={commit} onInput={(e) => setCommit(Number(e.currentTarget.value))} />
      </Field>
      {!valid ? <CommitError portMbps={port} /> : null}
      {valid ? <TransitCost quote={q} portMbps={port} commitMbps={commit} p95Mbps={p95} /> : null}
      <p class="dim">Takes effect today, without a setup fee. This month's commit is billed pro rata by days at the old and new commit.</p>
    </Modal>
  );
}

function ResizeCircuit({ link }: { link: number }) {
  const w = world.value;
  const v = view.value;
  const c = v?.assets.circuits.find((x) => x.link === link);
  const [speed, setSpeed] = useState(c?.mbps ?? 10_000);
  if (!w || !v || !c) return null;
  const l = w.links[link]!;
  const [ra, rb] = [w.routers[l.a.router]!, w.routers[l.b.router]!];
  const speeds = speedChoices(w, [{ router: ra, except: l.a.iface }, { router: rb, except: l.b.iface }]);
  const q = { ...circuitQuote(w, ra, rb, speed), setup: 0 };
  return (
    <Modal title="Resize circuit" action={speed !== c.mbps ? { type: "resizeCircuit", circuit: link, mbps: speed } : null} confirm="Resize">
      <p>
        {ra.hostname} – {rb.hostname} ({c.kind}): now {speedLabel(c.mbps)} at {money(c.monthlyCents)}/month
      </p>
      <Field label="Speed">
        <select name="mbps" value={speed} onChange={(e) => setSpeed(Number(e.currentTarget.value))}>
          {speeds.map((s) => (
            <option value={s}>{speedLabel(s)}</option>
          ))}
        </select>
      </Field>
      <Cost quote={q} note="takes effect today; the next bill charges the new monthly price" />
    </Modal>
  );
}
