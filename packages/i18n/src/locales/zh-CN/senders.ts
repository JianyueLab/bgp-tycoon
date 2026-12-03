/** Mail senders: display name and address. Addresses stay as they are. */
export const senders = {
  "sender.cto": "Dana Okafor，CTO <cto@{domain}.example>",
  "sender.upstreamProvisioning": "上游 {label} 开通部 <provisioning@upstream-{slug}.example>",
  "sender.upstreamNoc": "上游 {label} NOC <noc@upstream-{slug}.example>",
  "sender.dcNoc": "City1 数据中心 <noc@dc.city1.example>",
  "sender.named": "{name} <{address}>",
  "sender.billing": "{name} 账务部 <billing@{slug}.example>",
  "sender.peering": "{name} Peering <peering@{slug}.example>",
  "sender.rir": "RIR 地址管理员 <hostmaster@rir.example>",
  "sender.board": "董事会 <board@city1.example>",
  "sender.supplier": "Packet Supply Co. <orders@packetsupply.example>",
} as const;
