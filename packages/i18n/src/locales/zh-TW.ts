/** zh-TW catalogue; a missing key falls back to `en`. Sections mirror `en/`. Glossary: GLOSSARY.md. */
import type { Messages } from "./en.ts";
import { businessMail } from "./zh-TW/business-mail.ts";
import { errors } from "./zh-TW/errors.ts";
import { faults, tickets } from "./zh-TW/faults.ts";
import { hints } from "./zh-TW/hints.ts";
import { ledger } from "./zh-TW/ledger.ts";
import { m3Mail } from "./zh-TW/m3-mail.ts";
import { monitor } from "./zh-TW/monitor.ts";
import { okr } from "./zh-TW/okr.ts";
import { openPlayMail } from "./zh-TW/open-play-mail.ts";
import { senders } from "./zh-TW/senders.ts";
import { systemMail } from "./zh-TW/system-mail.ts";
import { uiApps } from "./zh-TW/ui-apps.ts";
import { uiShell } from "./zh-TW/ui-shell.ts";
import { ix } from "./zh-TW/ix.ts";
import { ch4 } from "./zh-TW/ch4.ts";
import { todo } from "./zh-TW/todo.ts";
import { ipam } from "./zh-TW/ipam.ts";
import { calendar } from "./zh-TW/calendar.ts";
import { city } from "./zh-TW/city.ts";
import { ch6 } from "./zh-TW/ch6.ts";
import { sideM6 } from "./zh-TW/side-m6.ts";
import { ch5 } from "./zh-TW/ch5.ts";
import { acq } from "./zh-TW/acq.ts";
import { deal } from "./zh-TW/deal.ts";
import { board } from "./zh-TW/board.ts";
import { ch7 } from "./zh-TW/ch7.ts";

const common: Partial<Messages> = {
  "common.day": "第 {day} 天",
  "common.verbatim": "{text}",
};

const settings: Partial<Messages> = {
  "settings.display": "顯示",
  "settings.scale": "縮放",
  "settings.fontSize": "字型大小",
  "settings.px": "px",
  "settings.language": "語言",
  "settings.languageLabel": "語言",
  "settings.game": "遊戲",
  "settings.confirmEndDay": "結束一天前先確認",
};

const manual: Partial<Messages> = {
  "manual.fallback": "本頁尚未翻譯，目前以英文顯示。",
};

/** M1–M2 story mail (game `mail.ts`). */
const storyMail: Partial<Messages> = {
  "mail.welcome.subject": "歡迎加入 {company}",
  "mail.welcome.body": `歡迎加入！

你負責我們的第一台路由器 {host}，位於 {dc}。我們的資源如下：

  AS number:     AS{asn}
  IPv4 prefix:   {prefix4}
  IPv6 prefix:   {prefix6}

{upstream}（AS{upAsn}）已經接到 {host} 的 {iface}；他們的開通郵件裡有鏈路位址，應該已經在你的收件匣了。

第一項工作：和 {upstream} 建立 IPv4 與 IPv6 的 BGP（邊界閘道協定）會話，並把我們的兩個前綴宣告給他們。
打開終端機，執行 "ssh {host}"。介面設定在 /etc/systemd/network/*.network
（用 "networkctl reload" 套用）；BGP 設定在 /etc/bird/bird.conf（用 "birdc configure" 套用）。
"birdc show protocols" 和 "birdc show route" 可以看進度。

每天都在花錢（機櫃、transit），所以別拖太久。

（本遊戲中的所有公司、人物、網路與位址皆為虛構。）`,
  "mail.provisioning.subject": "你的 transit 埠已開通（AS{asn}）",
  "mail.provisioning.body": `您好：

您與 {upstream} 的 transit（上游網際網路接入）埠已在您的 {iface} 上開通（cross-connect {xc}）。BGP 資料如下：

            IPv4               IPv6
  Link net  {link4} {link6}
  You       {you4} {you6}
  Us        {us4} {us6}

  Our AS:   AS{asn}
  Your AS:  AS{playerAsn}

請每個位址族各建立一個 BGP 會話。我們接受您宣告的 {prefix4} 與 {prefix6}，並向您傳送 full table。`,
  "mail.tracerouteAsk.subject": "Re: 歡迎 — 會話已建立",
  "mail.tracerouteAsk.body": `做得好：{upstream} 那邊兩個會話都是 Established，也收到了我們的前綴。

接下來證明我們能透過他們連上網際網路：在 {host} 上執行

  traceroute {target}

確認它一路通到目的地。`,
  "mail.tracerouteDone.subject": "Re: 歡迎 — 我們上網了",
  "mail.tracerouteDone.body": `traceroute 通了。我們連上網際網路了！

只有一個上游，壞一次就是中斷，所以我已經訂了第二個。{upstream} 明天會接到 {iface}，並寄詳細資料給你。`,
  "mail.secondUpstream.subject": "第二個上游：優先走 {short}",
  "mail.secondUpstream.body": `{upstream}（AS{asn}）已經接到 {iface}；他們的開通郵件裡有位址。

和 {short} 建立 IPv4、IPv6 兩個會話，{firstShort} 保持運作。{short} 每 Mbps 比較便宜，所以只要 {short} 正常，我希望出站流量都從
{short} 走：讓來自 {short} 的路由 local-pref 高於來自 {firstShort} 的路由（在匯入過濾器裡設 bgp_local_pref）。例如 {probe} 應該經由 {short} 出去。`,
  "mail.finished.subject": "Re: 第二個上游：優先走 {short}",
  "mail.finished.body": `兩個上游都通了，出站流量優先走 {short}。{short} 一斷，我們會自動退回 {firstShort}。

我們的網路算是站穩了。明天：第二台路由器，免得一台機器就是單點故障。

謝謝！`,
  "mail.secondRouter.subject": "第二台路由器：{router}",
  "mail.secondRouter.body": `現在所有東西還是跑在一台機器上。我們在同一個資料中心的另一個機櫃加一台路由器 {router}。

1. 在產品目錄下單：一台 r-small、SFP+-10G-LR 光模組（optic；{first}–{router} 鏈路兩端各一個，再一個給 {router} 的 eth2，
   之後 {upstream} 會移過去）以及幾條單模跳線。
2. 到貨後（3 個工作日），打開 DCIM：以 "{router}" 為名上架到機櫃 {rack2}，一個 PSU 接 PDU A、另一個接 PDU B，
   插上光模組，並透過配線架把 {first} eth3 接到 {router} eth3（機櫃 {rack1} 的 {panel1}、機櫃 {rack2} 的 {panel2}）。

需要的話，手冊裡有光模組、配線架和電源的說明。`,
  "mail.r2Racked.subject": "Re: 第二台路由器：{router}",
  "mail.r2Racked.body": `{router} 已上架、雙路供電，和 {first} 的鏈路也亮了。現在讓兩台路由器成為同一個網路：

- 給 {router} 一個 loopback（{lo4}/32、{lo6}/128），並為 {first}–{router} 鏈路配位址（例如 10.0.12.0/31）。
- 在 {first} 與 {router} 之間透過 eth3 跑 OSPF，loopback 設為 stub 介面。
- 在兩個 loopback 之間跑 iBGP（AS{asn}）："source address" 設為本機 loopback，並加上
  "next hop self"，讓每台路由器都能到達對方的上游。

在終端機裡可以 "ssh {host}"；"birdc show ospf neighbors" 和 "birdc show protocols" 會告訴你狀況。`,
  "mail.moveB.subject": "Re: 第二台路由器：{router} — 搬移 {short}",
  "mail.moveB.body": `OSPF 和 iBGP 都起來了。最後一步：{upstream} 應該落在 {router}，這樣 {first} 掛了也不會兩個上游一起斷。

我已請資料中心把他們的 cross-connect {xc} 移到機櫃 {rack} 配線架 {panel} 的埠 1（遠端協助，預計第 {due} 天完成）。
把 {panel} 埠 1 跳到 {router} eth2，把 eth2 的位址和 {short} 的會話從 {first} 搬到 {router}，並繼續優先走 {short}（local-pref），
對 {first} 使用 next hop self。當 {first} 上的 {probe} 經由 {router} 和 {short} 出去，就完成了。`,
  "mail.maintenanceNotice.subject": "計畫性維護：PDU 供電路 A，第 {day} 天",
  "mail.maintenanceNotice.body": `您好：

第 {day} 天我們將檢修機櫃 {racks, list} 的 A 供電路 PDU，供電路 A 將全天斷電。
有電源接在供電路 B 的設備會繼續運作；只接供電路 A 的設備將會斷電。`,
  "mail.maintenanceDone.subject": "Re: 計畫性維護：PDU 供電路 A — 已完成",
  "mail.maintenanceDone.body": `您好：

A 供電路維護已完成，供電已恢復。`,
  "mail.m2Finished.hitSubject": "PDU 維護讓路由器斷線了",
  "mail.m2Finished.hitBody": `A 供電路維護讓 {hit, list} 斷線了一整天：{n, plural, one {它只接了} other {它們都只接了}}供電路 A。
到 DCIM 檢查 PSU，讓兩路供電都用上 — 下次維護就該毫無影響。`,
  "mail.m2Finished.subject": "兩台路由器、兩路供電、兩個上游",
  "mail.m2Finished.body": `A 供電路維護過去了，一點波動都沒有：每台路由器都靠供電路 B 撐住了。

兩台路由器分在兩個機櫃，都是雙路供電，各有自己的上游。做得好。`,
  "mail.withSignature": `{body}

{signature}`,
};

/** The cast (game `cast.ts`): roles, signatures and team mailboxes. Person and company names stay as they are. */
const cast: Partial<Messages> = {
  "cast.role.ceo": "CEO",
  "cast.role.cto": "CTO",
  "cast.role.finance": "財務主管",
  "cast.role.sales": "業務總監",
  "cast.role.intern": "網路實習生",
  "cast.role.dcDuty": "值班經理",
  "cast.role.upstreamNoc": "NOC 工程師",
  "cast.role.upstreamAm": "客戶經理",
  "cast.role.ixOps": "IX 維運",
  "cast.role.hostmaster": "位址管理員",
  "cast.role.hostingCustomer": "基礎架構負責人",
  "cast.role.broadbandCustomer": "營運經理",
  "cast.signature": `{org}
{role} {name}`,
  "cast.signature.team": "{org} {team}",
  "cast.team.noc": "NOC",
  "cast.team.provisioning": "開通部",
  "cast.team.billing": "帳務部",
  "cast.team.peering": "Peering 團隊",
  "cast.team.orders": "訂單部",
  "cast.team.board": "董事會",
};

export const messages: Partial<Messages> = {
  ...common,
  ...settings,
  ...manual,
  ...storyMail,
  ...cast,
  ...businessMail,
  ...m3Mail,
  ...openPlayMail,
  ...systemMail,
  ...faults,
  ...tickets,
  ...ledger,
  ...okr,
  ...monitor,
  ...hints,
  ...uiShell,
  ...uiApps,
  ...senders,
  ...errors,
  ...ix,
  ...ch4,
  ...todo,
  ...ipam,
  ...calendar,
  ...city,
  ...ch6,
  ...sideM6,
  ...ch5,
  ...acq,
  ...deal,
  ...board,
  ...ch7,
};
