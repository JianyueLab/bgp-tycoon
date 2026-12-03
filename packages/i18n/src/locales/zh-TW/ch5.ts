import type { ch5 as en } from "../en/ch5.ts";

/** Chapter 5, the big incident (game `ch5/`): story mail, the review form, its grading and guided-mode hints. */
export const ch5: { readonly [K in keyof typeof en]: string } = {
  "mail.ch5.time": "第 {day} 天 {time}",
  "mail.ch5.start.subject": "事件：{name} 無法連線 — 全員處理",
  "mail.ch5.start.body": `出問題了，而且不只是我們的問題。

目前知道的：

  {dropped}  監控：我們這邊送往 {name}（{prefix}）的流量掉了。
  {called}  {name} 來電：網際網路上大部分地方都連不到他們的網站。
  {jumped}  我們與 {upstream} 的會話從 {before} 條路由變成了 {after} 條。

我們的路由器上什麼都沒改。在對任何人解釋之前，先確認：從我們的一台路由器向 {name} 的一台伺服器 {addr} 做 traceroute，
再在 birdc 裡看它走的路由。我想知道封包去了哪裡，以及我們對 {prefix} 有哪些路由。`,
  "mail.ch5.confirmed.subject": "Re: 事件：{name} — 確認是劫持",
  "mail.ch5.confirmed.body": `這就清楚了：兩件事同時發生，都是經由 {upstream} 來的。

1. 劫持。{hijacker}（AS{hijackerAsn}）宣告了 {halves, list}，也就是 {name} 前綴的兩半。更具體的路由勝出，
   所以我們自己的路由器把 {name} 的流量送給了 {upstream}，流量在他們的網路裡消失了。
2. 路由洩漏（route leak）。{leaker}（AS{leakerAsn}）向 {upstream} 和 {other} 購買 transit，正把從 {other}
   收到的路由以更具體前綴的形式轉給 {upstream}：這就是我們 {upstream} 會話上路由數暴增的原因。

只要把路由與 ROA 比對，這兩者都過不來。第一步是我們自己的事：我們宣告的每個前綴都需要在 RIR 入口網站裡有一個 ROA。
包括我們自己的位址空間（{own, list}）和客戶的（{customers, list}）：客戶的空間與服務商無關，但我們是他們的贊助 LIR，
所以他們的 ROA 由我們簽發。ROA 說明哪個 AS 可以發起某個前綴、最長到多長；max length 保持與前綴長度相同。

快取隔天早上才發布新的 ROA，所以現在就做。`,
  "mail.ch5.compete.subject": "可選方案：我們自己宣告 {prefix} 的更具體前綴",
  "mail.ch5.compete.body": `在 ROA 生效前的這一天裡，有件事可以馬上做：我們自己宣告 {halves, list}，指向 {name}。這樣我們的路由器會優先
使用自己對這兩半的路由，收到我們宣告的網路也會有兩條同樣具體的路由可選，而不只是劫持者那一條。

這是應急措施。{upstream} 修好劫持後，我們宣告的東西必須撤回：沒有人應該永遠為 {name} 多背兩條路由，而且我們的
ROA 也不涵蓋它們。`,
  "mail.ch5.cache": "  {name}：{v4} 和 {v6}，埠 {port}",
  "hint.ch5-rov.cache": "{addr} 埠 {port}",
  "mail.ch5.rov.subject": "Re: 事件 — RPKI 與路由起源驗證",
  "mail.ch5.rov.body": `ROA 已經建好。現在讓我們的路由器用上它們。每個上游都運行一個公開的 RPKI 快取：

{caches, lines}

在每台路由器上：設定 ROA 表，每個快取一個 RPKI 會話（埠 {port}），並在每個 eBGP 會話上（上游、客戶和對等方都一樣）
讓 import 拒絕 RPKI invalid 的路由。當一個 ROA 涵蓋了某條路由，但起源 AS 或長度不符時，這條路由就是 invalid：
{name} 的 ROA 一到達快取，那條劫持路由正是這種情況。沒有人簽發 ROA 的路由仍是 unknown，照樣通過。`,
  "mail.ch5.ticket.subject": "Re: 事件 — 向 {short} 提交工單",
  "mail.ch5.ticket.body": `我們的路由器現在會丟棄 invalid 的路由，但 {upstream} 仍從它的客戶那裡接受它們並傳給其他所有人，所以在 {upstream}
加上過濾之前，{name} 在網際網路的很多地方仍然無法連線。

每個問題向 {short} 的 NOC 提交一張工單：先是劫持，再是洩漏。他們一次只處理我們的一張工單，所以第二張要等第一張
答覆後才能提交。寫具體：誰宣告了什麼，從什麼時候開始，以及你希望他們做什麼。`,
  "mail.ch5.limits.subject": "Re: 事件 — import limit",
  "mail.ch5.limits.body": `{leaker} 對 {upstream} 做的事也可能發生在我們身上：一個設定出錯的客戶或對等方送來 full table。
給每個客戶和對等會話的每個位址族都加上 import limit：足夠容納他們現在送出的數量，遠低於 full table，而且動作是
停掉會話，而不只是告警。我們的上游送來的是 full table，所以上游不加這種限制。`,
  "mail.ch5.withdraw.subject": "Re: 事件 — 撤回我們對 {prefix} 的更具體前綴",
  "mail.ch5.withdraw.body": `{name} 的劫持已經修好，但我們仍在宣告 {halves, list}。請撤回：刪除這些路由並重新載入設定。它們消失後，
我們就可以關閉這次事件了。`,
  "mail.ch5.review.subject": "事後檢討：{name}",
  "mail.ch5.review.body": `{upstream} 的 RFO 到了，一切恢復正常。趁細節還沒忘，請寫一份事後檢討：原因是什麼，各件事發生在什麼時間（時間取自
RFO），我們做了什麼，以及應該改變什麼。表單在下面；我當天就會看，財務也會看。`,
  "mail.ch5.rfo.subject": "RFO：經由 {short} 的路由洩漏與劫持（影響 {name}）",
  "mail.ch5.rfo.body": `{company} NOC 您好：

以下是貴方所報事件的故障原因報告（RFO）。

{prefix} 遭劫持
  開始：  {hijackStart}
  結束：  {hijackEnd}
  原因：  我方客戶 {hijacker}（AS{hijackerAsn}）宣告了 {halves, list}。該客戶會話上的前綴過濾自先前一次變更後
          未再更新，接受任何前綴。
  處理：  在該會話上部署了依據 IRR 和 RPKI 資料的前綴過濾。已聯絡該客戶。

路由洩漏
  開始：  {leakStart}
  結束：  {leakEnd}
  原因：  同時接入我方和 {other} 的我方客戶 {leaker}（AS{leakerAsn}）洩漏了其流量工程軟體產生、來自 {other}
          的路由的更具體前綴。其會話沒有前綴數量限制。
  處理：  在該會話上部署了前綴過濾和最大前綴數量限制。

後續：我們將在本季內為所有客戶會話啟用 RPKI 起源驗證。

時間均為我方 NOC 當地時間。對貴方客戶造成的影響，我們深表歉意。

{upstream} 網路維運`,

  "mail.ch5.graded.subject": "Re: 事後檢討 — 評級 {grade}",
  "mail.ch5.graded.body": `謝謝你的檢討。我給它評 {grade}（100 分中 {score} 分）：原因 {cause}/30，時間線 {timeline}/30，我們做了什麼
{actions}/20，改進 {improvements}/20。

{n, plural, =0 {我沒有要補充的：它與實際發生的一致，就這樣交給董事會。} other {有出入的地方：

{fixes, lines}

交給董事會之前，我會把這些改掉。}}

{name} 已經看過摘要。`,
  "mail.ch5.graded.missedCause": "  - 原因中漏掉了：{what}",
  "mail.ch5.graded.wrongCause": "  - 不是原因：{what}",
  "mail.ch5.graded.time": "  - {what}：依 RFO 是 {when}",
  "mail.ch5.graded.missedAction": "  - 我們做了但沒列出：{what}",
  "mail.ch5.graded.claimedAction": "  - 我們沒做過：{what}",
  "mail.ch5.graded.harmful": "  - 這會讓情況更糟：{what}",
  "mail.ch5.graded.missedImprovement": "  - 值得加上：{what}",
  "mail.ch5.finance.subject": "{name} 事件：代價",
  "mail.ch5.finance.body": `你好：

檢討我看過了。到目前為止，這次事件讓我們付出了 {credits, money} 的 SLA 賠償，還有所有參與者的時間。

{grade, select, A {寫得很清楚：董事會會很高興看到我們清楚發生了什麼、要改變什麼。我們在客戶中的聲譽也因此更好。} B {寫得不錯，董事會可能會問一兩個問題，僅此而已。} C {董事會會要求更多細節，才能放心。} other {董事會並不放心，讀到它的客戶也會看低我們。}}`,

  "ch5.review.row.hijackStart": "劫持開始",
  "ch5.review.row.leakStart": "洩漏開始",
  "ch5.review.row.hijackEnd": "劫持結束",
  "ch5.review.row.leakEnd": "洩漏結束",
  "ch5.review.cause.hijack": "{hijacker}（AS{hijackerAsn}）經由 {upstream} 宣告了 {prefix} 的更具體前綴，而 {upstream} 沒有過濾",
  "ch5.review.cause.leak": "同時接入 {upstream} 和 {other} 的 {leaker}（AS{leakerAsn}）向 {upstream} 洩漏了更具體前綴",
  "ch5.review.cause.otherLeak": "{other} 向我們洩漏了 full table",
  "ch5.review.cause.customerMisannounce": "{name} 宣告了錯誤的前綴",
  "ch5.review.cause.fibre": "我們到 {upstream} 的鏈路光纖故障",
  "ch5.review.cause.rpkiBroke": "我們的 RPKI 設定丟棄了 valid 的路由",
  "ch5.review.cause.ddos": "針對 {name} 的 DDoS 攻擊",
  "ch5.review.action.roa": "我們為自己和客戶的前綴建立了 ROA",
  "ch5.review.action.rov": "我們在每個 eBGP 會話上拒絕 RPKI invalid 的路由",
  "ch5.review.action.limits": "我們給客戶和對等會話設定了 import limit",
  "ch5.review.action.ticket": "我們向 {upstream} 的 NOC 提交了工單",
  "ch5.review.action.shutUpstream": "我們關掉了與 {upstream} 的會話",
  "ch5.review.action.compete": "我們自己宣告了 {prefix} 的更具體前綴",
  "ch5.review.action.withdraw": "我們事後撤回了自己的更具體前綴",
  "ch5.review.improvement.keepRov": "在每個 eBGP 會話上保持 ROV，並監控 RPKI 快取",
  "ch5.review.improvement.roaOnProvision": "接入客戶的當天就建立它的 ROA",
  "ch5.review.improvement.limitsEverywhere": "每個新的客戶和對等會話都加 import limit",
  "ch5.review.improvement.alerting": "對我們和客戶前綴的更具體前綴發出告警",
  "ch5.review.improvement.upstreamFilters": "要求 {upstream} 依 IRR 和 RPKI 過濾它的客戶，並持續追蹤",
  "ch5.review.improvement.rpkiOff": "把 RPKI 關掉：它會丟路由",
  "ch5.review.improvement.keepMoreSpecifics": "繼續宣告客戶前綴的更具體前綴，以防萬一",
  "ch5.review.improvement.maxLength32": "把我們 ROA 的 max length 提高到 /32，讓更具體前綴永遠 valid",
  "error.ch5.reviewNotDue": "目前沒有需要提交的事後檢討",
  "error.ch5.reviewNoCause": "請至少勾選一個原因",
  "error.ch5.reviewTimeline": "時間線的每一項都需要日期和時間",

  "review.form": "事後檢討",
  "review.cause": "原因",
  "review.timeline": "時間線",
  "review.day": "日期",
  "review.time": "時間",
  "review.actions": "我們做了什麼",
  "review.improvements": "我們要改什麼",
  "review.summary": "摘要（不計分）",
  "review.send": "提交檢討",
  "review.sent": "檢討已提交：評級 {grade}，100 分中 {score} 分。",
  "review.notDue": "還沒到寫檢討的時候。",

  "hint.ch5-confirm": `登入 {dev}，向 {addr} 做 traceroute：看封包從哪個上游出去、停在哪裡。然後執行
birdc show route for {addr} all：勝出的路由不是來自客戶的 {prefix}，而是更具體的路由，它的 BGP.as_path 會告訴你
是誰發起的。birdc show protocols all {proto} 會統計來自 {upstream} 的路由數。`,
  "hint.snippet.ch5-confirm": `ssh {dev}
traceroute {addr}
birdc show route for {addr} all
birdc show protocols all {proto}`,
  "hint.ch5-roa": `在 RIR 入口網站（瀏覽器，ROA 分頁）中，為我們的每個前綴，以及 {name} 和其他每個客戶的每個前綴各建立一個 ROA：
前綴、等於前綴長度的 max length，以及發起它的 AS（我們的空間用我們的 AS，客戶的空間用客戶的 AS）。起源寫錯會讓
前綴立刻變成 invalid，所以請複製 AS 號碼。`,
  "hint.snippet.ch5-roa": `瀏覽器：portal.rir.example → ROA → 建立 ROA
{n, plural, =0 {每個前綴都已有 valid 的 ROA。} other {{rows, lines}}}`,
  "hint.ch5-roa.row": "  {prefix}  max length {len}  AS{asn}",
  "hint.ch5-rov": `在每台路由器上：宣告 roa4 和 roa6 表，為每個快取加一個 protocol rpki（{caches, list}），並讓每個 eBGP 的 import
拒絕 invalid 路由。import all 改成 import where roa_check(...) != ROA_INVALID；過濾器則把 "{line4}"（IPv6 為 "{line6}"）
作為第一條敘述。用 birdc show protocols（快取為 Established）和 birdc show route filtered 檢查。`,
  "hint.snippet.ch5-rov": `驗證是每個 eBGP 通道 import 的第一條敘述：
  IPv4: {line4}
  IPv6: {line6}
{nManual, plural, =0 {} other {請手動編輯 {manual, list}：它們的 bird.conf 形式是參考設定無法改寫的。}}
{vx, lines}

{files}`,
  "hint.ch5-rov.vx": `在 {dev}（vendor-x）上：set routing-options validation group rpki session {cache} port {port}，一個含有
from validation-state invalid then reject 這一 term 的 policy-statement rov，並把 rov 放在 {groups, list} 的 import 最前面。`,
  "hint.ch5-ticket": `開啟 {upstream} 最近的一封郵件，或在工單應用程式裡，向他們提交工單：宣告了什麼、誰宣告的、從什麼時候開始（時間見
CTO 的郵件），以及你希望他們做什麼：過濾他們的客戶。他們答覆後，再提交第二張。`,
  "hint.snippet.ch5-ticket": `工單 → 供應商工單 → {upstream}

第一張：
  {hijacker}（AS{hijackerAsn}）經由貴方網路宣告 {halves, list}，即我方客戶 {prefix} 的更具體前綴。RPKI invalid
  （{prefix} 的 ROA 起源是另一個 AS）。請過濾貴方客戶的會話。

第二張（等第一張答覆後）：
  {leaker}（AS{leakerAsn}）向貴方洩漏了從 {other} 學到的路由的更具體前綴。請過濾該會話並設定前綴數量限制。`,
  "hint.ch5-limits": `在每個客戶和對等通道中加上 import limit N action block（或 restart、disable）：N 高於該會話現在送出的數量，
低於這裡的 full table（IPv4 {full4} 條路由，IPv6 {full6} 條）。不要限制上游。`,
  "hint.snippet.ch5-limits": `{nManual, plural, =0 {每個客戶和對等通道都加上限制：} other {請手動編輯 {manual, list}；其他路由器上每個客戶和對等通道都加上限制：}}

{files}`,
  "hint.ch5-compete": `可選：加一個 static protocol，經由 {name} 的路由器包含 {halves, list}，並讓 announce 過濾器把它們宣告出去；我們的
路由器會優先使用它們而不是劫持路由。劫持修好後刪除該 protocol（並 birdc configure）。`,
  "hint.snippet.ch5-compete": `# {dev}: add to /etc/bird/bird.conf
{bird}`,
  "hint.ch5-review": `答案都在郵件裡：原因看 CTO 的第一封郵件和確認劫持的回覆，四個時間看 {upstream} 的 RFO，我們做了什麼看你自己的操作。
只勾選真正發生的事。`,
  "hint.snippet.ch5-review": `原因：{hijacker} 和 {leaker} 做了什麼（確認郵件）
時間線：{upstream} RFO 中的開始和結束行
我們做了什麼：只選真正做過的
我們要改什麼：能阻止它的措施，不要選削弱驗證的`,
};
