/** Mail senders: display name and address (game `mail.ts`, `business/`, `physical.ts`, `registry/`, `vendorx.ts`). Addresses stay as they are. */
export const senders = {
  "sender.cto": "Dana Okafor, CTO <cto@{domain}.example>",
  "sender.upstreamProvisioning": "Upstream {label} Provisioning <provisioning@upstream-{slug}.example>",
  "sender.upstreamNoc": "Upstream {label} NOC <noc@upstream-{slug}.example>",
  "sender.dcNoc": "City1 Datacenter <noc@dc.city1.example>",
  "sender.named": "{name} <{address}>",
  "sender.billing": "{name} Billing <billing@{slug}.example>",
  "sender.peering": "{name} Peering <peering@{slug}.example>",
  "sender.rir": "RIR Hostmaster <hostmaster@rir.example>",
  "sender.board": "Board of Directors <board@city1.example>",
  "sender.supplier": "Packet Supply Co. <orders@packetsupply.example>",
} as const;
