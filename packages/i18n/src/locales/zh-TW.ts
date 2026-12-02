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
};

const manual: Partial<Messages> = {
  "manual.fallback": "本頁尚未翻譯，目前以英文顯示。",
};

/** M1–M2 story mail (game `mail.ts`). */
const storyMail: Partial<Messages> = {
  "mail.welcome.subject": "歡迎加入 {company}",
  "mail.welcome.body": `歡迎加入！

你負責我們的第一台路由器 {host}，位於 city1 資料中心。我們的資源如下：

  AS number:     AS{asn}
  IPv4 prefix:   {prefix4}
  IPv6 prefix:   {prefix6}

Upstream A（AS{upAsn}）已經接到 {host} 的 {iface}；他們的開通郵件裡有鏈路位址，應該已經在你的收件匣了。

第一項工作：和 Upstream A 建立 IPv4 與 IPv6 的 BGP（邊界閘道協定）會話，並把我們的兩個 prefix 宣告給他們。
打開 Terminal，執行 "ssh {host}"。介面設定在 /etc/systemd/network/*.network
（用 "networkctl reload" 套用）；BGP 設定在 /etc/bird/bird.conf（用 "birdc configure" 套用）。
"birdc show protocols" 和 "birdc show route" 可以看進度。

每天都在花錢（機櫃、transit），所以別拖太久。

Dana`,
  "mail.provisioning.subject": "你的 transit 埠已開通（AS{asn}）",
  "mail.provisioning.body": `您好：

您與 Upstream {label} 的 transit（上游網際網路接入）埠已在您的 {iface} 上開通。BGP 資料如下：

            IPv4               IPv6
  Link net  {link4} {link6}
  You       {you4} {you6}
  Us        {us4} {us6}

  Our AS:   AS{asn}
  Your AS:  AS{playerAsn}

請每個位址族各建立一個 BGP 會話。我們接受您宣告的 {prefix4} 與 {prefix6}，並向您傳送 full table。

Upstream {label} 開通部`,
  "mail.tracerouteAsk.subject": "Re: 歡迎 — 會話已建立",
  "mail.tracerouteAsk.body": `做得好：Upstream A 那邊兩個會話都是 Established，也收到了我們的 prefix。

接下來證明我們能透過他們連上網際網路：在 {host} 上執行

  traceroute {target}

確認它一路通到目的地。

Dana`,
  "mail.tracerouteDone.subject": "Re: 歡迎 — 我們上網了",
  "mail.tracerouteDone.body": `traceroute 通了。我們連上網際網路了！

只有一個上游，壞一次就是中斷，所以我已經訂了第二個。Upstream B 明天會接到 {iface}，並寄詳細資料給你。

Dana`,
  "mail.secondUpstream.subject": "第二個上游：優先走 B",
  "mail.secondUpstream.body": `Upstream B（AS{asn}）已經接到 {iface}；他們的開通郵件裡有位址。

和 B 建立 IPv4、IPv6 兩個會話，A 保持運作。B 每 Mbps 比較便宜，所以只要 B 正常，我希望出站流量都從 B 走：
讓來自 B 的路由 local-pref 高於來自 A 的路由（在 import filter 裡設 bgp_local_pref）。例如 {probe} 應該經由 B 出去。

Dana`,
  "mail.finished.subject": "Re: 第二個上游：優先走 B",
  "mail.finished.body": `兩個上游都通了，出站流量優先走 B。B 一斷，我們會自動退回 A。

我們的網路算是站穩了。明天：第二台路由器，免得一台機器就是單點故障。

謝謝！
Dana`,
  "mail.secondRouter.subject": "第二台路由器：r2",
  "mail.secondRouter.body": `現在所有東西還是跑在一台機器上。我們在同一個資料中心的另一個機櫃加一台路由器 r2。

1. 在 Catalogue 下單：一台 r-small、SFP+-10G-LR optic（r1–r2 鏈路兩端各一個，再一個給 r2 的 eth2，
   之後 Upstream B 會移過去）以及幾條單模跳線。
2. 到貨後（3 個工作日），打開 DCIM：以 "r2" 為名上架到 Rack 2，一個 PSU 接 PDU A、另一個接 PDU B，
   插上 optic，並透過配線架把 r1 eth3 接到 r2 eth3（Rack 1 的 p1、Rack 2 的 p2）。

需要的話，手冊裡有 optic、配線架和電源的說明。

Dana`,
  "mail.r2Racked.subject": "Re: 第二台路由器：r2",
  "mail.r2Racked.body": `r2 已上架、雙路供電，和 r1 的鏈路也亮了。現在讓兩台路由器成為同一張網路：

- 給 r2 一個 loopback（203.0.113.2/32、2001:db8:100::2/128），並為 r1–r2 鏈路配位址（例如 10.0.12.0/31）。
- 在 r1 與 r2 之間透過 eth3 跑 OSPF，loopback 設為 stub 介面。
- 在兩個 loopback 之間跑 iBGP（AS{asn}）："source address" 設為本機 loopback，並加上
  "next hop self"，讓每台路由器都能到達對方的上游。

在 Terminal 裡可以 "ssh r2.city1"；"birdc show ospf neighbors" 和 "birdc show protocols" 會告訴你狀況。

Dana`,
  "mail.moveB.subject": "Re: 第二台路由器：r2 — 搬移 Upstream B",
  "mail.moveB.body": `OSPF 和 iBGP 都起來了。最後一步：Upstream B 應該落在 r2，這樣 r1 掛了也不會兩個上游一起斷。

我已請資料中心把 B 的 cross-connect 移到 Rack 2 配線架 p2 的 port 1（遠端協助，預計第 {due} 天完成）。
把 p2 port 1 跳到 r2 eth2，把 eth2 的位址和 B 的會話從 r1 搬到 r2，並繼續優先走 B（local-pref），
對 r1 使用 next hop self。當 r1 上的 {probe} 經由 r2 和 B 出去，就完成了。

Dana`,
  "mail.maintenanceNotice.subject": "計畫性維護：PDU 供電路 A，第 {day} 天",
  "mail.maintenanceNotice.body": `您好：

第 {day} 天我們將檢修 Rack 1 與 Rack 2 的 A 供電路 PDU，供電路 A 將全天斷電。
有電源接在供電路 B 的設備會繼續運作；只接供電路 A 的設備將會斷電。

City1 Datacenter NOC`,
  "mail.maintenanceDone.subject": "Re: 計畫性維護：PDU 供電路 A — 已完成",
  "mail.maintenanceDone.body": `您好：

A 供電路維護已完成，供電已恢復。

City1 Datacenter NOC`,
  "mail.m2Finished.hitSubject": "PDU 維護讓路由器斷線了",
  "mail.m2Finished.hitBody": `A 供電路維護讓 {hit, list} 斷線了一整天：{n, plural, one {它只接了} other {它們都只接了}}供電路 A。
到 DCIM 檢查 PSU，讓兩路供電都用上 — 下次維護就該毫無影響。

Dana`,
  "mail.m2Finished.subject": "兩台路由器、兩路供電、兩個上游",
  "mail.m2Finished.body": `A 供電路維護過去了，一點波動都沒有：每台路由器都靠供電路 B 撐住了。

兩台路由器分在兩個機櫃，都是雙路供電，各有自己的上游。做得好。

Dana`,
};

export const messages: Partial<Messages> = {
  ...common,
  ...settings,
  ...manual,
  ...storyMail,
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
};
