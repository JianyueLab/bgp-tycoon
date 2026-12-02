import type { senders as en } from "../en/senders.ts";

/** Mail senders. Company and person names and addresses stay as they are. */
export const senders: { readonly [K in keyof typeof en]: string } = {
  "sender.cto": "Dana Okafor（CTO） <cto@{domain}.example>",
  "sender.upstreamProvisioning": "Upstream {label} Provisioning <provisioning@upstream-{slug}.example>",
  "sender.upstreamNoc": "Upstream {label} NOC <noc@upstream-{slug}.example>",
  "sender.dcNoc": "City1 Datacenter <noc@dc.city1.example>",
  "sender.named": "{name} <{address}>",
  "sender.billing": "{name} Billing <billing@{slug}.example>",
  "sender.peering": "{name} Peering <peering@{slug}.example>",
  "sender.rir": "RIR Hostmaster <hostmaster@rir.example>",
  "sender.board": "取締役会 <board@city1.example>",
  "sender.supplier": "Packet Supply Co. <orders@packetsupply.example>",
};
