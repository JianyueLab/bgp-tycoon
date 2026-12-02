/** OKRs (game `okr/`). */
export const okr = {
  "okr.sign-customers.title": "Sign {n, plural, one {# new customer} other {# new customers}}",
  "okr.live-customers.title": "Bring {n, plural, one {# customer} other {# customers}} live",
  "okr.both-upstreams.title": "Both upstreams carry traffic",
  "okr.sla-breaches.title": "At most {n, plural, one {# customer SLA breach} other {# customer SLA breaches}}",
  "okr.gross-margin.title": "Gross margin of at least {pct}%",
  "okr.routing-hygiene.title": "Every prefix has a ROA and a route object",
  "okr.no-security.title": "Zero security incidents",
  "okr.dual-fed.title": "Add {n, plural, one {a dual-fed device} other {# dual-fed devices}}",
  "okr.ix-peering.title": "At least one IX peering session up",
  "okr.reputation.title": "Raise reputation to {pct}%",
  "okr.resolve-tickets.title": "Resolve {n, plural, one {# service ticket} other {# service tickets}} within SLA",
  "okr.cash-growth.title": "Grow cash by {usd, money}",
  "okr.cash-floor.title": "End the quarter with at least {usd, money} cash",
  "okr.more-routers.title": "Run {n} routers",
  "okr.no-outage.title": "No customer outage days",
  "okr.story-progress.title": "Complete {n, plural, one {# project milestone} other {# project milestones}}",
  "okr.progress.usd": "{value, money} / {goal, money}",
  "okr.progress.pct": "{value}% / {goal}%",
  "okr.progress.count": "{value} / {goal}",
  "mail.okr.grade.subject": "Q{quarter} OKR grade: {grade}",
  "mail.okr.grade.result": "  [{mark}] {title} ({progress})",
  "mail.okr.grade.body": `Q{quarter} is over. How we did:

{results, lines}

Grade {grade}: {done} of {total} done. {effect, select, capital {The board is injecting {cash, money} of capital} cut {The board is cutting {cash, money} from our cash} other {No change to our budget}}{rep, select, rises {, and our reputation rises by {points} points.} falls {, and our reputation falls by {points} points.} other {.}}

Dana`,
  "mail.okr.issue.subject": "Q{quarter} objectives",
  "mail.okr.issue.objective": "  {n}. {title}",
  "mail.okr.issue.body": `Our objectives for Q{quarter} (days {start}–{end}):

{objectives, lines}

The board grades us on the first day of next quarter: all three done is an A (+{a, money} capital), two a B
(+{b, money}), one a C, none a D (−{d, money}). Progress is in the OKR app.

Dana`,
} as const;
