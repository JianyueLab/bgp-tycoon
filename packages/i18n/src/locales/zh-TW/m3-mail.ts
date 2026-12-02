import type { Messages } from "../en.ts";

/** M3 story mail. */
export const m3Mail: Partial<Messages> = {
  "mail.m3.start.subject": "開始賣了：我們的第一位客戶",
  "mail.m3.start.body": `兩台路由器、兩個上游、兩路供電：我們可以開始賣 transit（上游網際網路接入）了。

一家本地主機代管公司即將寄來詢價。請在 Mail app 裡報價：埠速率、commit（承諾頻寬）、每 Mbps 的 commit 與 burst
價格、合約期與交付時間。市場行情大約是：100 Mbps 以下每 Mbps {m100, money}，500 Mbps 以內 {m500, money}，
1 Gbps 以內 {m1000, money}；報太高他們會找別家，報太低我們在 transit 上會虧錢。
Upstream A 的成本是每 Mbps {aRate, money}，commit {aCommit} Mbps（超出部分 {aBurst, money}），Upstream B 是 {bRate, money}（超出部分 {bBurst, money}）。

Dana`,
  "mail.m3.lost.subject": "Re: 開始賣了：{name} 找了別家",
  "mail.m3.lost.body": `{name} 沒談成。另一家主機代管公司來詢價了；這次要拿下。

Dana`,
  "mail.m3.signed.subject": "Re: 開始賣了 — {name} 已簽約",
  "mail.m3.signed.body": `{name} 簽了。現在要在到期日前交付，否則每晚一個工作日都要付違約金：

1. 寄出 LOA（他們郵件上的按鈕）。之後資料中心會把他們的線路列為 cross-connect {xc}。
2. 在 DCIM 中把該 cross-connect 訂到配線架 p1 的空埠（遠端協助）。如果沒有庫存，就訂一個 LR optic 和一條跳線。
3. 交付後，把 optic 插到 r1 的空埠（eth4 是空的），並跳線到那個配線架埠。
4. 他們會寄來 ASN、prefix 和鏈路位址。在 RIR 入口網站檢查他們的 route object，把他們的 ASN 加入我們的
   as-set {asSet}，讓上游接受他們的 prefix，然後在 r1 上設定會話，import filter 只接受他們的 prefix。
   把我們的路由送給他們，並向上游宣告他們的 prefix。

Dana`,
  "mail.m3.live.subject": "Re: 開始賣了 — {name} 已上線",
  "mail.m3.live.body": `{name} 的會話已建立，計費也開始了：第一張發票會在下個月第一天寄出。{shown, select, yes {透過我們的上游也看得到他們的 prefix 了。} other {但我們的上游還沒有他們的 prefix：檢查我們的 as-set 是否列出 AS{asn}，以及 r1 是否向上游宣告了 {prefix4} 和 {prefix6}。}}

從現在起，詢價、續約、故障和通知會不斷進來：請留意 Mail 和 Tickets。

Dana`,
  "mail.m3.visible.subject": "我們在全球都看得到了",
  "mail.m3.visible.body": `各地的 looking glass 現在都顯示 {prefix4} 經由你們。做得太好了！

{name}`,
  "mail.m3.invoice.subject": "我們的第一張發票：{bill}",
  "mail.m3.invoice.body": `我們已寄給 {name} 第 {month} 個月的發票 {bill}：{total, money}（95th 百分位 {p95} Mbps，commit 為
{commit} Mbps）。Finance 裡有明細、我們的 P&L 和現金預測。

銷售 → 開通 → 計費的循環跑通了。繼續保持！

Dana`,
};
