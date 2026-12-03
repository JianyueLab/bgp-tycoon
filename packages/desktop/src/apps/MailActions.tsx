import type { MessageKey } from "@bgp-tycoon/i18n";
import { useState, type ReactNode } from "react";
import { useT, type Translator } from "../i18n.tsx";
import type { BusinessView, Client, Contract, Enquiry, MailAction, Quote } from "../rpc.ts";
import { errorText, useLoad } from "./useLoad.ts";
import { SupplierTicketForm } from "./SupplierTickets.tsx";
import { ReviewForm } from "./ReviewForm.tsx";
import { DealForm } from "./DealForm.tsx";

export type ActionClient = Pick<
  Client,
  "quote" | "acceptCounter" | "sendLoa" | "renew" | "raiseSupplierTicket" | "supplierParties" | "ticketsView" | "supplierTickets" | "sideStories" | "declineSideStory" | "chooseSideStory" | "reviewView" | "submitReview" | "dealView" | "submitReport" | "makeOffer" | "requestCapex"
>;

/**
 * The supplier-ticket form under a party's mail: the party is fixed, the service ticket and note are the player's.
 * While a ticket with the party is open (one at a time), the mail says when they answer instead.
 */
function SupplierAction({ client, party, stamp }: { client: ActionClient; party: string; stamp: unknown }) {
  const t = useT();
  const parties = useLoad(() => client.supplierParties(), party).data;
  const tickets = useLoad(() => client.ticketsView(), stamp).data;
  const supplier = useLoad(() => client.supplierTickets(), stamp);
  if (!parties || !tickets || !supplier.data) return null;
  const open = supplier.data.find((x) => x.party === party && x.state === "open");
  const name = parties.find((p) => p.id === party)?.name ?? party;
  if (open) return <p className="muted">{t("supplierTicket.pending", { id: open.id, name, day: open.answerDay })}</p>;
  return <SupplierTicketForm client={client} parties={parties} party={party} tickets={tickets} onRaised={supplier.reload} />;
}

/** Answers a side story's offer gives besides Decline (game `SideStoryDef.choices`), and what Decline means there. */
const SIDE_CHOICES: Readonly<Record<string, { choices: readonly ("match" | "improve")[]; decline: MessageKey }>> = {
  "competitor-undercut": { choices: ["match", "improve"], decline: "side.letGo" },
};

/** A running side story's answers and Decline; once it has ended, how it ended. */
function SideStoryAction({ client, story, stamp, run }: { client: ActionClient; story: string; stamp: unknown; run: (f: () => Promise<(t: Translator) => string>) => Promise<void> }) {
  const t = useT();
  const stories = useLoad(() => client.sideStories(), stamp);
  const st = stories.data?.find((x) => x.id === story);
  if (!st) return null;
  if (st.state !== "active") return <p className="muted">{t("side.ended", { state: st.state })}</p>;
  const answers = SIDE_CHOICES[story];
  return (
    <>
      {answers?.choices.map((c) => (
        <button key={c} type="button" onClick={() => void run(async () => (await client.chooseSideStory(story, c), stories.reload(), (tr) => tr("side.chose")))}>
          {t(`side.choice.${c}`)}
        </button>
      ))}
      <button type="button" onClick={() => void run(async () => (await client.declineSideStory(story), stories.reload(), (tr) => tr("side.declined")))}>
        {t(answers?.decline ?? "side.decline")}
      </button>
    </>
  );
}

/** Port speeds the quote form offers, Mbps. */
export const PORTS = [100, 1000, 10000] as const;

/** Commit price per Mbps for a commit, from the market table (first band whose limit holds). */
export const marketRate = (market: BusinessView["market"], mbps: number): number => market.find((b) => b.maxCommitMbps === null || mbps <= b.maxCommitMbps)!.rate;

/** A starting quote for an enquiry: the smallest port that carries the demand, all of it committed at market price. */
export function draftQuote(e: Enquiry, market: BusinessView["market"]): Quote {
  const commitMbps = e.demandMbps;
  const rate = marketRate(market, commitMbps);
  return {
    portMbps: PORTS.find((p) => p >= e.demandMbps) ?? PORTS.at(-1)!,
    commitMbps,
    commitRate: rate,
    burstRate: Math.round(rate * 125) / 100,
    termMonths: e.requestedTermMonths,
    deliveryDays: e.requestedDays,
  };
}

/** What the customer would pay a month at its expected peak, and the market price for the same. */
export function monthlyAtDemand(e: Pick<Enquiry, "demandMbps">, q: Quote, market: BusinessView["market"]): { cost: number; market: number } {
  return {
    cost: Math.round(q.commitMbps * q.commitRate + Math.max(0, e.demandMbps - q.commitMbps) * q.burstRate),
    market: Math.round(e.demandMbps * marketRate(market, Math.max(q.commitMbps, e.demandMbps))),
  };
}

/** Rates take any cents (`step="any"`: a 0.1 step would refuse 5.55, and float steps misjudge 5.5). */
const FIELDS: { key: keyof Quote; label: MessageKey; step: number | "any" }[] = [
  { key: "commitMbps", label: "quote.commit", step: 1 },
  { key: "commitRate", label: "quote.commitRate", step: "any" },
  { key: "burstRate", label: "quote.burstRate", step: "any" },
  { key: "termMonths", label: "quote.term", step: 1 },
  { key: "deliveryDays", label: "quote.delivery", step: 1 },
];

function QuoteForm({ e, biz, onQuote }: { e: Enquiry; biz: BusinessView; onQuote: (q: Quote) => void }) {
  const t = useT();
  const [q, setQ] = useState<Quote>(() => (e.state === "countered" && e.counter ? { ...e.counter } : draftQuote(e, biz.market)));
  const m = monthlyAtDemand(e, q, biz.market);
  return (
    <form
      className="site-form quote-form"
      aria-label={t("quote.label", { id: e.id })}
      onSubmit={(ev) => {
        ev.preventDefault();
        onQuote(q);
      }}
    >
      <label>
        {t("quote.port")}{" "}
        <select value={q.portMbps} onChange={(ev) => setQ({ ...q, portMbps: Number(ev.target.value) })}>
          {PORTS.map((p) => (
            <option key={p} value={p}>
              {p >= 1000 ? `${p / 1000}G` : `${p}M`}
            </option>
          ))}
        </select>
      </label>
      {FIELDS.map((f) => (
        <label key={f.key}>
          {t(f.label)} <input type="number" min={0} step={f.step} value={q[f.key]} onChange={(ev) => setQ({ ...q, [f.key]: Number(ev.target.value) })} />
        </label>
      ))}
      <p className="wide muted">
        {t("quote.asked", {
          demand: e.demandMbps,
          days: e.requestedDays,
          months: e.requestedTermMonths,
          cost: m.cost,
          market: m.market,
          rate: marketRate(biz.market, Math.max(q.commitMbps, e.demandMbps)),
          reputation: Math.round(biz.reputation * 100),
        })}
      </p>
      <button type="submit">{t("quote.send")}</button>
    </form>
  );
}

const ENQUIRY_STATE: Record<Enquiry["state"], MessageKey> = {
  open: "enquiry.state.open",
  quoted: "enquiry.state.quoted",
  countered: "enquiry.state.countered",
  accepted: "enquiry.state.accepted",
  declined: "enquiry.state.declined",
  expired: "enquiry.state.expired",
};

/** Days before a contract's end that its renewal comes up (the game's `RENEWAL_NOTICE`). */
export const RENEWAL_NOTICE = 30;

/** The action under a mail (sent on `day`): the quote form, accept the counter-offer, send the LOA, open the ticket, renew. */
export function MailActions({
  action,
  day,
  biz,
  contracts,
  client,
  onOpenTicket,
}: {
  action: MailAction;
  day: number;
  biz: BusinessView | null;
  contracts: Contract[] | null;
  client: ActionClient;
  onOpenTicket: (id: string) => void;
}) {
  const t = useT();
  // Kept as a function of the translator, so the message follows a language switch.
  const [status, setStatus] = useState<{ text: (t: Translator) => string; error: boolean } | null>(null);
  const run = async (f: () => Promise<(t: Translator) => string>) => {
    try {
      setStatus({ text: await f(), error: false });
    } catch (e) {
      setStatus({ text: (tr) => errorText(tr, e), error: true });
    }
  };
  const enquiry = "enquiry" in action ? biz?.enquiries.find((x) => x.id === action.enquiry) : undefined;
  const customer = "contract" in action ? biz?.customers.find((c) => c.contract === action.contract) : undefined;
  let body: ReactNode = null;
  switch (action.kind) {
    case "quote":
      if (enquiry && biz && (enquiry.state === "open" || enquiry.state === "countered"))
        body = (
          <QuoteForm
            // A counter-offer starts the form again from the customer's numbers.
            key={`${enquiry.id}:${enquiry.state}`}
            e={enquiry}
            biz={biz}
            onQuote={(q) => void run(async () => (await client.quote(enquiry.id, q), (tr) => tr("quote.sent", { id: enquiry.id })))}
          />
        );
      else if (enquiry) body = <p className="muted">{t("enquiry.status", { id: enquiry.id, state: t(ENQUIRY_STATE[enquiry.state]) })}</p>;
      break;
    case "acceptCounter":
      body =
        enquiry?.state === "countered" ? (
          <button
            type="button"
            onClick={() =>
              void run(async () => {
                const id = (await client.acceptCounter(enquiry.id)).id;
                return (tr) => tr("counter.signed", { id });
              })
            }
          >
            {t("counter.accept")}
          </button>
        ) : enquiry ? (
          <p className="muted">{t("enquiry.status", { id: enquiry.id, state: t(ENQUIRY_STATE[enquiry.state]) })}</p>
        ) : null;
      break;
    case "sendLoa":
      body =
        customer?.stage === "signed" ? (
          <button type="button" onClick={() => void run(async () => (await client.sendLoa(action.contract), (tr) => tr("loa.sentDc")))}>
            {t("loa.send")}
          </button>
        ) : customer ? (
          <p className="muted">{t("loa.sent")}</p>
        ) : null;
      break;
    case "ticket":
      body = (
        <button type="button" onClick={() => onOpenTicket(action.ticket)}>
          {t("ticket.open", { ticket: action.ticket })}
        </button>
      );
      break;
    case "supplierTicket":
      body = <SupplierAction client={client} party={action.party} stamp={biz} />;
      break;
    case "review":
      body = <ReviewForm client={client} stamp={biz} />;
      break;
    case "deal":
      body = <DealForm client={client} stamp={biz} />;
      break;
    case "sideStory":
      body = <SideStoryAction client={client} story={action.story} stamp={biz} run={run} />;
      break;
    case "renew": {
      const k = contracts?.find((x) => x.id === action.contract);
      // This request belongs to the contract's current term until it is renewed (its end moves on) or ends.
      const current = k && day >= Math.max(k.start, k.end - RENEWAL_NOTICE);
      if (!k || !customer) body = null;
      else if (customer.state === "churned") body = <p className="muted">{t("renew.ended", { contract: action.contract })}</p>;
      else if (!current) body = <p className="muted">{t("renew.until", { day: k.end })}</p>;
      else
        body = (
          <button
            type="button"
            onClick={() =>
              void run(async () => {
                const end = (await client.renew(action.contract)).end;
                return (tr) => tr("renew.done", { contract: action.contract, day: end });
              })
            }
          >
            {t("renew.button", { contract: action.contract })}
          </button>
        );
      break;
    }
  }
  return (
    <div className="mail-action">
      {body}
      {status && (
        <p className={`site-status${status.error ? " error" : ""}`} role="status">
          {status.text(t)}
        </p>
      )}
    </div>
  );
}
