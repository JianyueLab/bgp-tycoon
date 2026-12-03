import type { senders as en } from "../en/senders.ts";

/** Mail senders. Company and person names and addresses stay as they are. */
export const senders: { readonly [K in keyof typeof en]: string } = {
  "sender.person": "{name}（{org}） <{address}>",
  "sender.team": "{org} {team} <{address}>",
  "sender.named": "{name} <{address}>",
  "sender.board": "取締役会 <board@{domain}>",
  "sender.supplier": "Packet Supply Co. <orders@packetsupply.net>",
};
