/** M6 Task 3 (second city): remote datacenter, its upstream, long-haul carriers, the carrier portal and the backbone map (game `city/`). */
export const city = {
  "mail.city.dc.subject": "Welcome to {dc}: your space is ready",
  "mail.city.dc.body": `Hello,

Welcome to {dc} in {city}. {company}'s racks {racks, list} are installed with A and B power feeds, and patch
panels {panels, list} are ready in them.

We have no customer staff on site, so all physical work here is done by our technicians as remote hands tickets:
racking equipment, optics, patching, power and cross-connects. Each ticket costs {fee, money} and is done in 1 to 2
working days. Ship equipment to datacenter {site}; it goes into your inventory here when it arrives.`,
  "mail.city.upstream.body": `Hello,

Your transit port with {upstream} in {dc} is ready: cross-connect {xc} is delivered on your panel {panel}
port {port}. Patch it to a router there and the port comes up. BGP details:

            IPv4               IPv6
  Link net  {link4} {link6}
  You       {you4} {you6}
  Us        {us4} {us6}

  Our AS:   AS{asn}
  Your AS:  AS{playerAsn}

Please run one BGP session per address family. We accept {prefix4} and {prefix6} from you and send
you a full table. Billing starts once the port is up.`,

  "mail.circuit.order.subject": "Order confirmation: {circuit} {speed} {a} – {b}",
  "mail.circuit.order.body": `Hello,

Thank you for your order with {carrier}.

  Circuit        {circuit}
  Service        {speed} wavelength
  A end          {a}
  B end          {b}
  Route length   {km} km
  Expected RTD   {rtt} ms
  Ready for service  day {due}
  Charges        {setup, money} setup (invoiced today), {monthly, money} per month, {months} months

The datacenters have our LOA-CFA for both ends; their details follow in separate messages. We will send test
results at handover.`,
  "mail.circuit.loa.subject": "LOA-CFA {circuit} {end} end: {dc}",
  "mail.circuit.loa.body": `Hello,

{dc} has authorised {carrier} to deliver circuit {circuit} ({end} end) to {company}:

  Cross-connect  {xc}
  Demarc         panel {panel} port {port}

The cross-connect is in place now and stays dark until handover on day {due}. Patch a router port with a matching
optic to {panel} port {port}.`,
  "mail.circuit.live.subject": "{circuit} handed over: in service",
  "mail.circuit.live.body": `Hello,

Circuit {circuit} ({speed}) between {a} and {b} is in service from today, and billing has started.

Test results: RTD {rtt} ms, loss within specification.

  A end  {xcA} on {panelA} port {portA}
  B end  {xcB} on {panelB} port {portB}`,

  "ledger.circuitSetup": "Circuit setup {circuit}, {carrier}",

  "error.carrier.noCity": "There is no second datacenter to connect yet",
  "error.carrier.route": "We do not reach that datacenter of yours yet",
  "error.carrier.unknown": "{carrier} is not a carrier",
  "error.carrier.speed": "{speed} is not a circuit speed",
  "error.carrier.noPort": "No free patch panel port in {dc} for the cross-connect",

  "browser.carrierBookmark": "{name}: long-haul circuits",
  "carrier.tagline": "Long-haul wavelength services",
  "carrier.order": "Order",
  "carrier.circuits": "Circuits",
  "carrier.route": "Route",
  "carrier.routeRow": "{a} – {b}, {km} km apart",
  "carrier.quoteLabel": "{name} price list, {a} – {b}",
  "carrier.speed": "Speed",
  "carrier.handoff": "Handoff",
  "carrier.routeKm": "Route length",
  "carrier.rtt": "Round-trip delay",
  "carrier.setup": "Setup",
  "carrier.monthly": "Monthly",
  "carrier.lead": "Lead time",
  "carrier.term": "Term",
  "carrier.kmRow": "{km} km",
  "carrier.rttRow": "{ms} ms",
  "carrier.leadRow": "{days} working days",
  "carrier.termRow": "{months} months",
  "carrier.orderButton": "Order {speed}",
  "carrier.ordered": "Ordered {circuit}: ready for service on day {day}.",
  "carrier.orderNote": "The order is confirmed by mail, with an LOA for each end. The circuit arrives as a cross-connect on a patch panel in each datacenter.",
  "carrier.circuitsLabel": "Circuits with {name}",
  "carrier.noCircuits": "No circuits yet.",
  "carrier.circuit": "Circuit",
  "carrier.status": "Status",
  "carrier.ends": "Cross-connects",
  "carrier.status.ordered": "ordered, due day {day}",
  "carrier.status.inService": "in service since day {day}",
  "carrier.status.cut": "down: fibre cut",
  "carrier.endRow": "{dc}: {xc} on {panel} port {port}",

  "mapApp.backbone": "Backbone",
  "mapApp.backboneMap": "Backbone map",
  "mapApp.cityPick": "City",
  "mapApp.cityKm": "{name}, {km} km",
  "mapApp.longHaul": "{circuit} ({carrier}): {km} km, {rtt} ms RTT",
  "mapApp.noLongHaul": "No long-haul circuit between the cities yet: order one from a carrier in the Browser.",
} as const;
