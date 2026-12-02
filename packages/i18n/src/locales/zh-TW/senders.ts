import type { Messages } from "../en.ts";

/** Mail senders. Addresses stay as they are. */
export const senders: Partial<Messages> = {
  "sender.cto": "Dana Okafor，技術長 <cto@{domain}.example>",
  "sender.upstreamProvisioning": "Upstream {label} 開通部 <provisioning@upstream-{slug}.example>",
  "sender.upstreamNoc": "Upstream {label} NOC <noc@upstream-{slug}.example>",
  "sender.dcNoc": "City1 資料中心 <noc@dc.city1.example>",
  "sender.named": "{name} <{address}>",
  "sender.billing": "{name} 帳務 <billing@{slug}.example>",
  "sender.peering": "{name} Peering <peering@{slug}.example>",
  "sender.rir": "RIR Hostmaster <hostmaster@rir.example>",
  "sender.board": "董事會 <board@city1.example>",
  "sender.supplier": "Packet Supply Co. <orders@packetsupply.example>",
};
