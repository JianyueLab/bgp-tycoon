/** Mail senders: display name and address. Addresses stay as they are. */
export const senders = {
  "sender.person": "{name}（{org}）<{address}>",
  "sender.team": "{org} {team} <{address}>",
  "sender.named": "{name} <{address}>",
  "sender.board": "董事会 <board@{domain}>",
  "sender.supplier": "Packet Supply Co. <orders@packetsupply.net>",
} as const;
