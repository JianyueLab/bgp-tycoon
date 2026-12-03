/** M5 Task 3 (IX): port and peering mail, portal reasons, errors and the setup fee (game `ix/`). */
export const ix = {
  "mail.ixPort.subject": "{ix} port application: {speed}",
  "mail.ixPort.body": `Hello,

Thank you for applying for a {speed} port on {ix}. Your port is for {dev} {iface}.

Your addresses on the peering LAN:
  IPv4  {v4}
  IPv6  {v6}

Configure them on {iface}. We have ordered cross-connect {xc} to your rack: patch it in DCIM and the port goes live
the next morning, when billing starts.

The route servers (AS{rsAsn}) already have sessions configured for AS{asn}:
  rs1  {rs1v4}  {rs1v6}
  rs2  {rs2v4}  {rs2v6}
They accept only prefixes with an IRR route object for your AS or as-set. For bilateral sessions, send peering
requests from the member portal.`,
  "mail.ixLive.subject": "{ix} port is live",
  "mail.ixLive.body": `Hello,

Your port on {ix} is up and billing has started. Members, route servers and peering requests are in the portal at
{site}.`,
  "mail.ixAccepted.subject": "Peering with {name}: accepted",
  "mail.ixAccepted.body": `Hello,

{name} (AS{asn}) is happy to peer with {company}. We have configured our side:
  IPv4  {v4} towards {ours4}
  IPv6  {v6} towards {ours6}

Please bring up your sessions. We filter your routes by your IRR data.`,
  "mail.ixDeclined.subject": "Peering with {name}: declined",
  "mail.ixDeclined.small": `Hello,

Thank you for your request. {name} peers selectively, with networks that exchange at least {mbps} Mbps with the
Internet. {company} is below that today; please ask again when your network has grown.`,
  "mail.ixDeclined.restrictive": `Hello,

Thank you for your request. {name} has a restrictive peering policy and does not peer with new networks at
present. You can reach us through your transit providers.`,
  "ix.decline.small": "your traffic is below their threshold",
  "ix.decline.restrictive": "restrictive policy",
  "error.ix.hasPort": "you already have a port on {ix}",
  "error.ix.speed": "{speed} is not an IX port speed",
  "error.ix.iface": "{dev} has no port {iface}",
  "error.ix.portType": "a {speed} port needs a {type} router port; {dev} {iface} is not one",
  "error.ix.noMember": "AS{asn} is not a member of {ix}",
  "error.ix.noPort": "your {ix} port is not live yet",
  "error.ix.requested": "you have already asked {name} to peer",
  "ledger.ixSetup": "{ix} {speed} port setup",
  "mapApp.role.member": "IX member",
  "mapApp.role.fabric": "IX switch fabric",
} as const;
