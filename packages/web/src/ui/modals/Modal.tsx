import type { ComponentChildren } from "preact";
import { useState } from "preact/hooks";
import { speedLabel, type Action } from "@bgp-tycoon/engine";
import { mbps, money, rate } from "../../format.ts";
import { act } from "../../store.ts";
import type { Quote, TransitQuote } from "../quote.ts";
import { Term } from "../Term.tsx";
import { modal } from "../uiState.ts";

/** Sends `action`; resolves to the refusal text, or null when it applied. */
export async function submit(action: Action): Promise<string | null> {
  try {
    const r = await act(action);
    if (r.ok) return null;
    return r.diagnostics.length > 0 ? `${r.error} (${r.diagnostics.map((d) => d.message).join("; ")})` : r.error;
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}

export function Cost({ quote, note }: { quote: Quote; note?: string }) {
  return (
    <p class="cost">
      Setup <b>{money(quote.setup)}</b> · Monthly <b>{money(quote.monthly)}</b>
      {note ? <span class="dim"> · {note}</span> : null}
    </p>
  );
}

/** Transit terms: port, commit and its cost, the burst rate, setup and monthly (commit plus circuit), and the bill estimated at a 95th percentile. */
export function TransitCost({ quote, portMbps, commitMbps, p95Mbps }: { quote: TransitQuote; portMbps: number; commitMbps: number; p95Mbps: number }) {
  return (
    <>
      <p class="cost">
        Setup <b>{money(quote.setup)}</b> · Monthly <b>{money(quote.monthly)}</b>
        <span class="dim"> · the commit plus the {quote.kind} circuit ({money(quote.circuitMonthly)})</span>
      </p>
      <p class="transit-terms">
        Port <b>{speedLabel(portMbps)}</b> · <Term id="commit">Commit</Term> <b>{mbps(commitMbps)}</b> at {rate(quote.commitRate)}/Mbps = <b>{money(quote.commitCents)}</b>/month ·{" "}
        <Term id="burst">Burst</Term> <b>{rate(quote.burstRate)}/Mbps</b> on the <Term id="p95" /> above the commit
      </p>
      <p class="transit-estimate">
        Estimated monthly bill at a 95th percentile of {mbps(Math.round(p95Mbps))}: <b>{money(quote.estimate)}</b>
      </p>
    </>
  );
}

export function Field({ label, children }: { label: ComponentChildren; children: ComponentChildren }) {
  return (
    <label class="field">
      <span>{label}</span>
      {children}
    </label>
  );
}

/**
 * A build modal. `action` is what Confirm sends (null disables it); the modal closes when the action applies and
 * shows the refusal otherwise. Without `action` there is only Close (the offers list confirms per row).
 */
export function Modal(props: { title: string; children: ComponentChildren; action?: Action | null; confirm?: string }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const close = () => (modal.value = null);
  const confirm = async () => {
    if (!props.action) return;
    setBusy(true);
    const err = await submit(props.action);
    setBusy(false);
    if (err === null) close();
    else setError(err);
  };
  return (
    <div class="modal-backdrop" onClick={(e) => e.target === e.currentTarget && close()}>
      <div class="modal" role="dialog" aria-label={props.title}>
        <h2>{props.title}</h2>
        {props.children}
        {error ? (
          <p class="error" role="alert">
            {error}
          </p>
        ) : null}
        <div class="modal-buttons">
          {props.action !== undefined ? (
            <button type="button" class="primary" disabled={!props.action || busy} onClick={confirm}>
              {props.confirm ?? "Confirm"}
            </button>
          ) : null}
          <button type="button" onClick={close}>
            {props.action !== undefined ? "Cancel" : "Close"}
          </button>
        </div>
      </div>
    </div>
  );
}
