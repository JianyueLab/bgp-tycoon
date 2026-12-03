import type { ix as en } from "../en/ix.ts";

/** M5 Task 3 (IX)：埠與 peering 郵件、入口網站原因、錯誤與開通費。 */
export const ix: { readonly [K in keyof typeof en]: string } = {
  "mail.ixPort.subject": "{ix} 埠申請：{speed}",
  "mail.ixPort.body": `您好：

感謝您申請 {ix}（網際網路交換中心）的 {speed} 埠。此埠用於 {dev} {iface}。

您在 peering（對等互連）LAN 上的位址：
  IPv4  {v4}
  IPv6  {v6}

請在 {iface} 上設定這些位址。我們已向您的機櫃訂購 cross-connect（交叉連接）{xc}：在 DCIM 中完成跳接後，埠將於隔天早上開通，同時開始計費。

route server（路由伺服器）（AS{rsAsn}）已為 AS{asn} 設定好會話：
  rs1  {rs1v4}  {rs1v6}
  rs2  {rs2v4}  {rs2v6}
它們只接受在 IRR（路由登錄資料庫）中有對應您的 AS 或 as-set 之 route object 的前綴。如需雙邊會話，請在會員入口網站中送出 peering 申請。`,
  "mail.ixLive.subject": "{ix} 埠已開通",
  "mail.ixLive.body": `您好：

您在 {ix} 的埠已開通，計費已開始。會員、route server 與 peering 申請都在入口網站 {site} 中。`,
  "mail.ixAccepted.subject": "與 {name} 的 peering：已接受",
  "mail.ixAccepted.body": `您好：

{name}（AS{asn}）很樂意與 {company} 建立 peering（對等互連）。我們已設定好我方：
  IPv4  {v4} 對端 {ours4}
  IPv6  {v6} 對端 {ours6}

請建立您那邊的會話。我們依您的 IRR 資料過濾您的路由。`,
  "mail.ixDeclined.subject": "與 {name} 的 peering：已婉拒",
  "mail.ixDeclined.small": `您好：

感謝您的申請。{name} 採用選擇性 peering（對等互連）政策，只與和網際網路交換流量不少於 {mbps} Mbps 的網路互連。{company} 目前低於此標準，歡迎網路規模擴大後再次申請。`,
  "mail.ixDeclined.restrictive": `您好：

感謝您的申請。{name} 採用限制性 peering（對等互連）政策，目前不與新網路互連。您可以透過您的 transit（上游網際網路接入）供應商連到我們。`,
  "ix.decline.small": "您的流量低於對方門檻",
  "ix.decline.restrictive": "限制性政策",
  "error.ix.hasPort": "您在 {ix} 已有埠",
  "error.ix.speed": "{speed} 不是 IX 埠速率",
  "error.ix.iface": "{dev} 沒有埠 {iface}",
  "error.ix.portType": "{speed} 埠需要 {type} 路由器埠，{dev} {iface} 不是",
  "error.ix.noMember": "AS{asn} 不是 {ix} 的會員",
  "error.ix.noPort": "您的 {ix} 埠尚未開通",
  "error.ix.requested": "您已經向 {name} 申請過 peering",
  "ledger.ixSetup": "{ix} {speed} 埠開通費",
  "mapApp.role.member": "IX 會員",
  "mapApp.role.fabric": "IX 交換矩陣",
};
