import type { Messages } from "../en.ts";

/** Business mail. Customers write formally. */
export const businessMail: Partial<Messages> = {
  "mail.enquiry.what.hosting": "我們經營幾個機櫃的網站與應用伺服器，大部分流量是送往訪客的出站流量。",
  "mail.enquiry.what.eyeball": "我們在市內銷售家用寬頻，大部分流量是從網際網路流入用戶端。",
  "mail.enquiry.what.enterprise": "我們需要為辦公室和幾項對外服務提供穩定的網際網路接入。",
  "mail.enquiry.subject": "詢價：{mbps} Mbps IP transit（含 BGP）",
  "mail.enquiry.body": `{company} 您好：

{what}我們正在 City1 資料中心尋找 IP transit（上游網際網路接入）：

  預期流量：   尖峰約 {mbps} Mbps
  BGP：        需要，我們有自己的 AS（AS{asn}）和 prefix
  交付：       簽約後 {days} 個工作日內
  合約期：     {months} 個月

能否提供報價（埠速率、commit、每 Mbps 的 commit 與 burst 價格、合約期、交付時間）？
希望能在第 {due} 天前收到回覆。

{name}`,
  "mail.counter.subject": "Re: 詢價：{mbps} Mbps IP transit — 還價",
  "mail.counter.body": `感謝您的報價。價格略高於我們的預期。若條件如下，我們今天即可簽約：

  Commit：{commit} Mbps，每 Mbps {commitRate, money}
  Burst： 超出 commit 部分每 Mbps {burstRate, money}（95th 百分位計費）
  埠速率 {port} Mbps，{months} 個月，{days} 個工作日內交付。

請接受此條件，或在第 {due} 天前寄來新的報價。

{name}`,
  "mail.answer.subject": "Re: 詢價：{mbps} Mbps IP transit",
  "mail.answer.decline": `感謝您的報價，但我們已決定選擇其他供應商。

{name}`,
  "mail.answer.expired": `我們未能及時收到您的回覆，已與其他供應商簽約。

{name}`,
  "mail.signed.subject": "已簽約：{port} Mbps transit（{contract}）",
  "mail.signed.body": `好消息：我們接受您的報價。合約 {contract} 已簽署：

  埠速率 {port} Mbps，commit {commit} Mbps 單價 {commitRate, money}，burst {burstRate, money}
  合約期 {months} 個月，交付期限第 {due} 天（逾期交付：每工作日 {penalty, money}）

請將 LOA（線路授權書）寄給資料中心，以便訂購連到貴方的 cross-connect。
您的開通工單為 {ticket}。

{name}`,
  "mail.loa.subject": "已收到 LOA：{name}，cross-connect {xc}",
  "mail.loa.body": `您好：

我們已收到 {company} 為 {name} 開立的 LOA。他們的線路位於我們的 meet-me room，編號為
cross-connect {xc}，尚未交付給您。

請在 DCIM 中將它訂到您機櫃內配線架的空埠（遠端協助作業）。接著把 optic 插入路由器埠，並跳線到該配線架埠。

City1 Datacenter NOC`,
  "mail.cabled.subject": "我方 BGP 資料（AS{asn}）",
  "mail.cabled.body": `您好：

我方的 cross-connect 已點亮。BGP 資料如下：

            IPv4               IPv6
  Link net  {link4} {link6}
  You       {you4} {you6}
  Us        {us4} {us6}

  Our AS:        AS{asn}
  Your AS:       AS{playerAsn}
  Our prefixes:  {prefix4}, {prefix6}

兩個 prefix 的 route object 與 ROA 都已登記在 IRR（origin AS{asn}）。請傳送 full table 給我們
（或至少 default route），並將我們的 prefix 向外宣告。
{vx}
{name}`,
  "mail.cabled.vx": `
我方路由器是 vx-edge（vendor-x）。供參考，我方的會話設定如下：

{snippet}

policy 名稱是我方的；貴方的會不同。
`,
  "mail.live.subject": "我們已上線（{contract}）",
  "mail.live.body": `與貴方的會話已建立，我們也看到了您的路由。謝謝！

服務自第 {live} 天起視為已交付，計費同時開始。{late, plural, =0 {} other {這次逾期了 # 個工作日。}}

{name}`,
  "mail.cancel.subject": "已取消：{contract}",
  "mail.cancel.body": `我們的埠應於第 {due} 天交付，過了 {late} 個工作日仍無法使用。我們無法再等：
合約 {contract} 就此取消，我們已與其他供應商簽約。

{name}`,
};
