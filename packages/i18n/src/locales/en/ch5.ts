/** Chapter 5, the big incident (game `ch5/`): story mail, the review form, its grading and guided-mode hints. */
export const ch5 = {
  /** A moment of the incident: game day and clock time. */
  "mail.ch5.time": "day {day}, {time}",
  "mail.ch5.start.subject": "Incident: {name} unreachable — all hands",
  "mail.ch5.start.body": `We have a problem, and it is not ours alone.

What we know so far:

  {dropped}  Monitoring: traffic towards {name} ({prefix}) dropped on our side.
  {called}  {name} called: their sites are unreachable from most of the Internet.
  {jumped}  Our sessions with {upstream} went from {before} to {after} routes.

Nothing changed on our routers. Before we tell anyone what happened, confirm it: traceroute from one of our routers
to {addr}, one of {name}'s servers, and look at the route it takes in birdc. I want to know where the packets go and
which routes we have for {prefix}.`,
  "mail.ch5.confirmed.subject": "Re: Incident: {name} — confirmed hijack",
  "mail.ch5.confirmed.body": `That settles it: two things at once, both arriving through {upstream}.

1. A hijack. {hijacker} (AS{hijackerAsn}) announces {halves, list}, the two halves of {name}'s prefix. More
   specific routes win, so our own routers send {name}'s traffic to {upstream}, and it dies in their network.
2. A route leak. {leaker} (AS{leakerAsn}) buys transit from {upstream} and {other}, and is passing what it hears
   from {other} on to {upstream}, as more-specifics: the jump in routes on our {upstream} sessions.

Neither of them would get through if the routes were checked against ROAs. Step one is ours: every prefix we
announce needs a ROA in the RIR portal. That is our own space ({own, list}) and our customers' ({customers, list}):
their space is provider-independent, but we are their sponsoring LIR, so their ROAs are ours to sign. A ROA says
which AS may originate a prefix and up to which length; keep the maximum length at the prefix length.

The caches publish new ROAs the next morning, so do it now.`,
  "mail.ch5.compete.subject": "Option: announce the more-specifics of {prefix} ourselves",
  "mail.ch5.compete.body": `One thing we can do right away, while the ROAs take a day: announce {halves, list} ourselves, towards
{name}. Our routers then prefer our own route for those halves, and anyone who gets our announcement has two
equally specific routes to choose from instead of only the hijacker's.

It is an emergency measure. Whatever we announce we must withdraw once {upstream} has fixed the hijack: nobody
should carry two extra routes for {name} for ever, and our ROAs do not cover them.`,
  "mail.ch5.cache": "  {name}: {v4} and {v6}, port {port}",
  "hint.ch5-rov.cache": "{addr} port {port}",
  "mail.ch5.rov.subject": "Re: Incident — RPKI and route origin validation",
  "mail.ch5.rov.body": `The ROAs are in. Now let our routers use them. Each upstream runs a public RPKI cache:

{caches, lines}

On every router: ROA tables, one RPKI session per cache (port {port}), and on every eBGP session, upstreams,
customers and peers alike, an import that rejects RPKI-invalid routes. A route is invalid when a ROA covers it but
the origin AS or the length does not match: exactly what the hijack of {name} is once its ROA reaches the caches.
Routes nobody signed stay unknown and pass.`,
  "mail.ch5.ticket.subject": "Re: Incident — tickets with {short}",
  "mail.ch5.ticket.body": `Our routers drop the invalid routes now, but {upstream} still accepts them from its customers and hands them
to everyone else, so {name} stays unreachable from much of the Internet until they filter.

Raise a ticket with {short}'s NOC for each problem: first the hijack, then the leak. They work one ticket of ours
at a time, so the second can only go in once they answered the first. Be specific: who announces what, since
when, and what you expect them to do.`,
  "mail.ch5.limits.subject": "Re: Incident — import limits",
  "mail.ch5.limits.body": `What {leaker} did to {upstream} could happen to us: one customer or peer with a bad config sends us a full
table. Put an import limit on every customer and peer session, each family: enough for what they send today, far
below a full table, and an action that stops the session rather than only warning. Our upstreams send full tables,
so they get no such limit.`,
  "mail.ch5.withdraw.subject": "Re: Incident — withdraw our more-specifics of {prefix}",
  "mail.ch5.withdraw.body": `{name}'s hijack is fixed, but we still announce {halves, list}. Please withdraw them: remove the routes and
reconfigure. Once they are gone we can close the incident.`,
  "mail.ch5.review.subject": "Post-incident review: {name}",
  "mail.ch5.review.body": `{upstream}'s RFO is in and everything is back to normal. Before the details fade, please write the post-incident
review: what caused it, when things happened (take the times from the RFO), what we did and what we should change.
The form is below; I will read it the same day, and so will finance.`,
  "mail.ch5.rfo.subject": "RFO: route leak and hijack via {short} affecting {name}",
  "mail.ch5.rfo.body": `Dear {company} NOC,

Please find below our Reason For Outage for the incidents you reported.

Hijack of {prefix}
  Start:  {hijackStart}
  End:    {hijackEnd}
  Cause:  our customer {hijacker} (AS{hijackerAsn}) announced {halves, list}. The prefix filter on their session
          had not been updated since an earlier change and accepted any prefix.
  Fix:    a prefix filter built from IRR and RPKI data on that session. The customer has been contacted.

Route leak
  Start:  {leakStart}
  End:    {leakEnd}
  Cause:  our customer {leaker} (AS{leakerAsn}), multihomed to us and to {other}, leaked more-specifics of routes it
          learned from {other}, generated by its traffic-engineering software. Their session had no prefix limit.
  Fix:    a prefix filter and a maximum-prefix limit on the session.

Follow-up: we are rolling out RPKI origin validation on all customer sessions this quarter.

Times are local to our NOC. We apologise for the impact on your customers.

{upstream} Network Operations`,

  "mail.ch5.graded.subject": "Re: Post-incident review — grade {grade}",
  "mail.ch5.graded.body": `Thanks for the review. I would grade it {grade} ({score} of 100): cause {cause} of 30, timeline {timeline} of 30, actions
{actions} of 20, improvements {improvements} of 20.

{n, plural, =0 {I have nothing to add: it matches what happened, and it goes to the board as it is.} other {Where it is off:

{fixes, lines}

I will fix those before it goes to the board.}}

{name} has seen the summary.`,
  "mail.ch5.graded.missedCause": "  - missing from the cause: {what}",
  "mail.ch5.graded.wrongCause": "  - not a cause: {what}",
  "mail.ch5.graded.time": "  - {what}: {when}, by the RFO",
  "mail.ch5.graded.missedAction": "  - we did this, and it is not listed: {what}",
  "mail.ch5.graded.claimedAction": "  - we did not do this: {what}",
  "mail.ch5.graded.harmful": "  - this would make things worse: {what}",
  "mail.ch5.graded.missedImprovement": "  - worth adding: {what}",
  "mail.ch5.finance.subject": "The {name} incident: cost",
  "mail.ch5.finance.body": `Hello,

I have read the review. The incident cost us {credits, money} in SLA credits so far, and the time of everyone on it.

{grade, select, A {A clear write-up: the board will be glad to see we understand what happened and what we change. Our standing with customers is better for it.} B {A good write-up; the board will have a question or two, nothing more.} C {The board will want more detail before they are reassured.} other {The board was not reassured, and customers who read it will think less of us.}}`,

  "ch5.review.row.hijackStart": "The hijack began",
  "ch5.review.row.leakStart": "The leak began",
  "ch5.review.row.hijackEnd": "The hijack ended",
  "ch5.review.row.leakEnd": "The leak ended",
  "ch5.review.cause.hijack": "{hijacker} (AS{hijackerAsn}) announced more-specifics of {prefix} through {upstream}, which did not filter them",
  "ch5.review.cause.leak": "{leaker} (AS{leakerAsn}), multihomed to {upstream} and {other}, leaked more-specifics to {upstream}",
  "ch5.review.cause.otherLeak": "{other} leaked a full table to us",
  "ch5.review.cause.customerMisannounce": "{name} announced a wrong prefix",
  "ch5.review.cause.fibre": "A fibre fault on our link to {upstream}",
  "ch5.review.cause.rpkiBroke": "Our RPKI configuration dropped valid routes",
  "ch5.review.cause.ddos": "A DDoS attack on {name}",
  "ch5.review.action.roa": "We created ROAs for our and our customers' prefixes",
  "ch5.review.action.rov": "We reject RPKI-invalid routes on every eBGP session",
  "ch5.review.action.limits": "We set import limits on customer and peer sessions",
  "ch5.review.action.ticket": "We raised tickets with {upstream}'s NOC",
  "ch5.review.action.shutUpstream": "We shut down our sessions with {upstream}",
  "ch5.review.action.compete": "We announced the more-specifics of {prefix} ourselves",
  "ch5.review.action.withdraw": "We withdrew our more-specifics afterwards",
  "ch5.review.improvement.keepRov": "Keep ROV on every eBGP session and watch the RPKI caches",
  "ch5.review.improvement.roaOnProvision": "Create a customer's ROAs on the day we connect them",
  "ch5.review.improvement.limitsEverywhere": "Import limits on every new customer and peer session",
  "ch5.review.improvement.alerting": "Alert on more-specifics of our and our customers' prefixes",
  "ch5.review.improvement.upstreamFilters": "Ask {upstream} to filter its customers by IRR and RPKI, and follow it up",
  "ch5.review.improvement.rpkiOff": "Turn RPKI off again: it drops routes",
  "ch5.review.improvement.keepMoreSpecifics": "Keep announcing more-specifics of customer prefixes, just in case",
  "ch5.review.improvement.maxLength32": "Raise our ROAs' maximum length to /32, so more-specifics are always valid",
  "error.ch5.reviewNotDue": "no post-incident review is due",
  "error.ch5.reviewNoCause": "tick at least one cause",
  "error.ch5.reviewTimeline": "every timeline entry needs a day and a time",

  "review.form": "Post-incident review",
  "review.cause": "Cause",
  "review.timeline": "Timeline",
  "review.day": "Day",
  "review.time": "Time",
  "review.actions": "What we did",
  "review.improvements": "What we change",
  "review.summary": "Summary (not graded)",
  "review.send": "Send the review",
  "review.sent": "Review sent: grade {grade}, {score} of 100.",
  "review.notDue": "The review is not due yet.",

  "hint.ch5-confirm": `Log in to {dev} and run traceroute to {addr}: see which upstream the packets leave by and where they stop.
Then birdc show route for {addr} all: the route that wins is not {prefix} from our customer but something more
specific, and its BGP.as_path tells you who originates it. birdc show protocols all {proto} counts the routes from
{upstream}.`,
  "hint.snippet.ch5-confirm": `ssh {dev}
traceroute {addr}
birdc show route for {addr} all
birdc show protocols all {proto}`,
  "hint.ch5-roa": `In the RIR portal (Browser, ROAs tab), create a ROA for each of our prefixes and each of {name}'s and every other
customer's: the prefix, the maximum length equal to the prefix length, and the AS that originates it (ours for our
space, the customer's for theirs). A wrong origin makes the prefix invalid at once, so copy the AS numbers.`,
  "hint.snippet.ch5-roa": `Browser: portal.rir.example → ROAs → Create ROA
{n, plural, =0 {Every prefix already has a valid ROA.} other {{rows, lines}}}`,
  "hint.ch5-roa.row": "  {prefix}  max length {len}  AS{asn}",
  "hint.ch5-rov": `On every router: declare roa4 and roa6 tables, add a protocol rpki per cache ({caches, list}), and make every eBGP
import reject invalid routes. An import all becomes import where roa_check(...) != ROA_INVALID; a filter gets
"{line4}" (IPv6: "{line6}") as its first statement. Check with birdc show protocols (the caches Established) and
birdc show route filtered.`,
  "hint.snippet.ch5-rov": `Validation is the first statement of the import of every eBGP channel:
  IPv4: {line4}
  IPv6: {line6}
{nManual, plural, =0 {} other {Edit by hand on {manual, list}: their bird.conf has a shape the reference cannot rewrite.}}
{vx, lines}

{files}`,
  "hint.ch5-rov.vx": `On {dev} (vendor-x): set routing-options validation group rpki session {cache} port {port}, a policy-statement
rov with a term from validation-state invalid then reject, and rov first in the import of {groups, list}.`,
  "hint.ch5-ticket": `Open {upstream}'s last mail, or the Tickets app, and raise a ticket with them: what is announced, by whom, since
when (our CTO's mail has the times) and what you want: filter their customer. When they answer, raise the second.`,
  "hint.snippet.ch5-ticket": `Tickets → Supplier tickets → {upstream}

First ticket:
  {hijacker} (AS{hijackerAsn}) announces {halves, list}, more-specifics of our customer's {prefix}, through your
  network. RPKI invalid (ROA for {prefix} with another origin). Please filter your customer's session.

Second ticket, after they answer the first:
  {leaker} (AS{leakerAsn}) leaks more-specifics of routes learned from {other} to you. Please filter the session
  and set a prefix limit.`,
  "hint.ch5-limits": `In each customer and peer channel add import limit N action block (or restart, or disable): N above what the
session sends now and below a full table here ({full4} IPv4 routes, {full6} IPv6). Do not limit the upstreams.`,
  "hint.snippet.ch5-limits": `{nManual, plural, =0 {Each customer and peer channel gets a limit:} other {Edit by hand on {manual, list}; elsewhere each customer and peer channel gets a limit:}}

{files}`,
  "hint.ch5-compete": `Optional: add a static protocol with {halves, list} via {name}'s router and let the announce filter carry them; our
routers then prefer them over the hijack. Remove the protocol (and birdc configure) once the hijack is fixed.`,
  "hint.snippet.ch5-compete": `# {dev}: add to /etc/bird/bird.conf
{bird}`,
  "hint.ch5-review": `The answers are in the mail: the CTO's first mail and the reply that confirmed the hijack for the cause, {upstream}'s
RFO for the four times, and your own work for the actions. Only tick what really happened.`,
  "hint.snippet.ch5-review": `Cause: what {hijacker} and {leaker} did (the confirmation mail)
Timeline: the Start and End lines of {upstream}'s RFO
Actions: only what we did
Improvements: what would have stopped it, nothing that weakens validation`,
} as const;
