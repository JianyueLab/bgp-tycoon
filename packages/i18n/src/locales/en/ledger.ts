/** Ledger and bill labels, the bankruptcy, orders and remote hands (game `finance/`, `physical.ts`, `day.ts`). */
export const ledger = {
  "ledger.opening": "Opening capital",
  "ledger.rackRent": "Rack rent, {rack}",
  "ledger.order": "Order {order}",
  "ledger.remoteHands": "Remote hands {ticket}, {dc}",
  "ledger.rirFee": "RIR annual membership fee",
  "ledger.invoice": "Invoice {bill}: {name}, month {month}",
  "ledger.bill": "Bill {bill}: {name}, month {month}",
  "ledger.latePenalty": "Late delivery penalty: {name}",
  "ledger.capital": "Capital injection: Q{quarter} OKR grade {grade}",
  "ledger.budgetCut": "Budget cut: Q{quarter} OKR grade {grade}",
  "bill.line.commit": "Commit {mbps} Mbps × {rate, money}{partial, select, yes { ({days} of {month} days)} other {}}",
  "bill.line.burst": "Burst {over} Mbps over commit (95th {p95} Mbps) × {rate, money}{partial, select, yes { ({days} of {month} days)} other {}}",
  "bill.line.credit": "SLA credit: {reason}",
  "credit.outage": "{n, plural, one {# outage day} other {# outage days}}",
  "gameOver.cash": "cash below zero for {days} consecutive days",
  "mail.bankrupt.subject": "We are bankrupt",
  "mail.bankrupt.body": `Our cash has been below zero for {days} consecutive days and the bank has called in our loans.
The company is being wound up. Thank you for everything you did for the network.

The Board`,
  "item.cable": "{fibre} patch cable, {m} m",
  "mail.order.line": "  {qty} × {item}",
  "mail.order.subject": "Order {order} delivered",
  "mail.order.body": `Hello,

Your order {order} was delivered to the {dc} datacenter inventory today:

{lines, lines}

Thank you for your business.
`,
  "mail.rh.doneSubject": "Remote hands {ticket}: done",
  "mail.rh.failedSubject": "Remote hands {ticket}: failed",
  "mail.rh.doneBody": `Hello,

Your remote hands ticket {ticket} ({action}) has been completed as requested.`,
  "mail.rh.failedBody": `Hello,

Your remote hands ticket {ticket} ({action}) could not be completed: {error}.`,
  "dc.action.install": "install {model} as {dev} in {rack} U{u}",
  "dc.action.uninstall": "remove {dev} from its rack",
  "dc.action.insertOptic": "insert {optic} into {dev} {port}",
  "dc.action.removeOptic": "remove the optic from {dev} {port}",
  "dc.action.cable": "cable {a} to {b}",
  "dc.action.uncable": "remove cable {cable}",
  "dc.action.power": "connect {dev} PSU {psu} to feed {feed}",
  "dc.action.unpower": "connect {dev} PSU {psu} to nothing",
  "dc.action.crossConnect": "move cross-connect {xc} to {panel} port {port}",
  "dc.action.resetFeed": "reset feed {feed} in {rack}",
  "dc.end.port": "{dev} {port}",
  "dc.end.panel": "{panel} port {port}",
  "dc.end.xc": "cross-connect {xc}",
} as const;
