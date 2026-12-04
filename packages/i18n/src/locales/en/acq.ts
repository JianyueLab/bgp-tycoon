/** M7 Task 1, the acquisition target (game `acq/`): data room mail and site, the RIR portal's ASNs. */
export const acq = {
  "mail.acq.dataRoom.subject": "{target}: data room and router access",
  "mail.acq.dataRoom.body": `Hello,

Thank you for {company}'s interest in {target}. Our data room is open to you:

  Data room:  {site}  (open it in the Browser)
  Routers:    {routers, list}
  Login:      {user}  (read-only: "ssh {user}@<router>" in the Terminal)

The data room has twelve months of financials, our customer list with contracts, our upstream contract, a
network diagram and our registry objects for AS{asn}. The router login runs show commands, ping and traceroute;
it cannot change anything.

Take the time you need. We look forward to your offer.`,
  "mail.acq.asnReturned.subject": "AS{asn} returned to the registry",
  "mail.acq.asnReturned.body": `Dear member,

At your request AS{asn}, registered to {holder} and transferred to you, has been returned to the free pool and
its aut-num object deleted. Please make sure none of your routers still uses it.`,

  "error.rir.asnNotHeld": "AS{asn} is not registered to you",
  "error.rir.asnObjects": "AS{asn} is still named by {n, plural, one {# route object or ROA} other {# route objects and ROAs}}; delete them first",
  "error.rir.asnSessions": "AS{asn} is still in use: {host} runs BGP as AS{asn}",
  "error.rir.asnAnnounced": "AS{asn} is still announced: {prefix} originates in AS{asn}",

  "rir.asnsTitle": "Autonomous system numbers",
  "rir.asnHolder": "Registered to",
  "rir.asnPrimary": "your primary ASN",
  "rir.returnAsn": "Return to registry",
  "rir.asnReturnedStatus": "AS{asn} returned to the registry.",

  "dataroom.bookmark": "{name} data room",
  "dataroom.tagline": "Confidential: for due diligence only",
  "dataroom.overview": "Overview",
  "dataroom.financials": "Financials",
  "dataroom.customers": "Customers",
  "dataroom.contracts": "Contracts",
  "dataroom.network": "Network",
  "dataroom.resources": "Resources",
  "dataroom.intro": "{name} is a regional ISP in {city}: AS{asn}, {prefix4} and {prefix6}, {customers} business customers on two routers in {dc}, one upstream.",
  "dataroom.opened": "Data room opened on day {day}.",
  "dataroom.owned": "Ownership transferred to you on day {day}.",
  "dataroom.lastMonth": "Last month: revenue {revenue, money}, costs {costs, money}, margin {margin, money}.",
  "dataroom.month": "Month",
  "dataroom.monthsAgo": "{n, plural, one {last month} other {# months ago}}",
  "dataroom.revenue": "Revenue",
  "dataroom.transit": "Transit",
  "dataroom.colocation": "Colocation and power",
  "dataroom.staff": "Staff",
  "dataroom.other": "Other",
  "dataroom.costs": "Costs",
  "dataroom.margin": "Margin",
  "dataroom.financialsNote": "Monthly figures in dollars, oldest first.",
  "dataroom.customer": "Customer",
  "dataroom.prefixes": "Prefixes",
  "dataroom.router": "Router",
  "dataroom.contract": "Contract",
  "dataroom.portSpeed": "Port",
  "dataroom.commit": "Commit",
  "dataroom.rates": "Commit / burst rate",
  "dataroom.ratePair": "{commit, money} / {burst, money} per Mbps",
  "dataroom.monthsLeft": "Months left",
  "dataroom.overdue": "Overdue",
  "dataroom.none": "none",
  "dataroom.upstreamTitle": "Upstream transit",
  "dataroom.supplier": "Supplier",
  "dataroom.circuit": "Circuit",
  "dataroom.term": "Term",
  "dataroom.termMonths": "{n} months",
  "dataroom.diagram": "Network diagram",
  "dataroom.routersTitle": "Router access",
  "dataroom.login": "Login",
  "dataroom.loginNote": "Log in from the Terminal with \"ssh <login>@<router>\". Until closing the login is read-only.",
  "dataroom.roasTitle": "ROAs",
  "dataroom.routesTitle": "Route objects",
  "dataroom.noRoas": "No ROAs.",
} as const;
