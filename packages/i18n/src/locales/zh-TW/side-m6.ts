import type { sideM6 as en } from "../en/side-m6.ts";

/** M6 支線故事、黑洞與流量清洗（game `side/m6.ts`、`ddos/`）及桌面控制項。 */
export const sideM6: { readonly [K in keyof typeof en]: string } = {
  "error.side.choice": "支線故事 {story} 沒有選項 {choice}",
  "side.choice.match": "跟進價格",
  "side.choice.improve": "改善條件",
  "side.chose": "已送出，對方會以郵件回覆。",
  "side.letGo": "讓他們走",

  "side.competitor-undercut.offer.subject": "{contract} 續約：{competitor} 給了我們報價",
  "side.competitor-undercut.offer.body": `您好：

我們的合約 {contract} 將於第 {end} 天到期。{competitor} 向我們提出 transit（上游網際網路接取）報價：commit 每 Mbps {theirRate, money}，burst {theirBurst, money}，期限 {months} 個月。我們目前付給貴公司的是 {rate, money} 和 {burst, money}。

我們比較希望留下，貴公司的服務一直不錯。如果貴公司能在第 {day} 天前跟進對方的價格，或提出更好的條件，我們就與貴公司續約；否則我們將與 {competitor} 簽約。`,
  "side.competitor-undercut.sales.subject": "{name} 可能要轉投 {competitor}",
  "side.competitor-undercut.sales.body": `{name} 轉來了 {competitor} 的報價：每 Mbps {theirRate, money}，我們是 {rate, money}，比我們低 20%。他們的合約 {contract} 光 commit 每月就有 {revenue, money} 收入。

第 {day} 天前我們可以選：

1. 跟進價格：commit {theirRate, money}，burst {theirBurst, money}，再續 {months} 個月。每月少賺 {matchLoss, money}。
2. 改善條件：只讓一半折扣，commit {improveRate, money}，burst {improveBurst, money}，簽 {improveMonths} 個月。每月少 {improveLoss, money}，但綁約時間更長。
3. 讓他們走：他們第 {end} 天離開，{revenue, money} 也跟著走。

如果我們不回覆，他們照樣會和 {competitor} 簽約。`,
  "side.competitor-undercut.match.subject": "我們留下：{contract} 已續約",
  "side.competitor-undercut.match.body": "感謝貴公司跟進報價。{contract} 現續至第 {end} 天，自下一張發票起 commit 每 Mbps {rate, money}，burst {burst, money}。",
  "side.competitor-undercut.improve.subject": "我們留下：{contract} 續約 {months} 個月",
  "side.competitor-undercut.improve.body": "謝謝，較長的期限我們可以接受。{contract} 現續 {months} 個月至第 {end} 天，自下一張發票起 commit 每 Mbps {rate, money}，burst {burst, money}。",
  "side.competitor-undercut.margin.subject": "{contract} 的利潤",
  "side.competitor-undercut.margin.body": "{contract} 現在每月 commit 收入為 {after, money}，比之前的 {before, money} 少 {loss, money}。客戶和他們的 burst 收入都保住了。",
  "side.competitor-undercut.declined.subject": "我們將轉到 {competitor}",
  "side.competitor-undercut.declined.body": "明白。我們已與 {competitor} 簽約，將在 {contract} 於第 {end} 天到期時移轉流量。感謝貴公司一直以來的服務。",
  "side.competitor-undercut.failed.subject": "沒有回覆，我們已與 {competitor} 簽約",
  "side.competitor-undercut.failed.body": "我們請貴公司在第 {day} 天前答覆，但沒有收到任何消息。我們已與 {competitor} 簽約，將在 {contract} 於第 {end} 天到期時離開。",

  "side.ix-transit.offer.subject": "能給 AS{asn} 臨時 transit 嗎？",
  "side.ix-transit.offer.body": `你好：

我們的 transit（上游網際網路接取）供應商正在搬遷我們的埠，到第 {until} 天前我們都沒有 transit。{company} 能否在此之前透過我們在 {ix} 現有的雙邊會話提供我們臨時 transit？

- 在這些會話上送給我們 full table（完整路由表）。
- 只接受我們的前綴：{prefix4} 和 {prefix6}，origin AS{asn}。
- 不要把我們的前綴宣告到其他任何地方：我們的入向流量仍走其他鏈路，我們不想在網際網路上看到 AS{playerAsn} 出現在我們前面。

我們這邊已設定為接受你們送來的一切。這段期間我們願意支付 {fee, money}。`,
  "side.ix-transit.done.subject": "不再需要 transit 了，謝謝",
  "side.ix-transit.done.body": "我們的新 transit 埠已經開通，出向流量已切回。感謝你們幫忙；約定的 {fee, money} 我們已經付了。",
  "side.ix-transit.failed.subject": "我們在別處找到了 transit",
  "side.ix-transit.failed.body": "我們需要在第 {day} 天前拿到 full table，但一直沒有收到，所以向另一位成員買了 transit。沒關係。",
  "side.ix-transit.broke.subject": "我們終止這次 transit",
  "side.ix-transit.broke.body": "你們提供的 transit 在第 {day} 天之前就斷了：我們之間的會話不再傳 full table，或者你們開始接收我們 {prefix4} 和 {prefix6} 以外的路由。我們等不了，已向另一位成員買了 transit，這次的費用不會支付。",
  "side.ix-transit.declined.subject": "明白",
  "side.ix-transit.declined.body": "明白，謝謝告知。我們去問問其他成員。",
  "side.ix-transit.leak.subject": "你們在洩漏我們的前綴",
  "side.ix-transit.leak.body": "我們請你們不要把 {prefix4} 和 {prefix6} 宣告到其他地方，現在它們卻帶著 AS{playerAsn} 出現在 AS{asn} 前面。請立刻停止。我們終止這項安排，也不會付費。",
  "side.ix-transit.leakNotice.subject": "AS{playerAsn} 的路由洩漏：{prefix4}",
  "side.ix-transit.leakNotice.body": `我們在與 AS{playerAsn} 的會話上的過濾器丟棄了 AS path 為 {playerAsn} {asn} 的 {prefix4} 和 {prefix6}。

這些前綴並未登記在你們名下。請修正你們的 export 策略。此次洩漏已記錄在 AS{playerAsn} 名下。`,

  "side.ddos-extortion.threat.subject": "付錢，否則 {name} 下線",
  "side.ddos-extortion.threat.body": `我們是 {crew}。

第 {day} 天，我們會用 {gbps} Gbps 讓 {name}（AS{asn}）下線。你們的網路擋不住。

在那之前把 2 BTC 轉到 {wallet}，就什麼都不會發生。去打聽一下：我們說到做到。`,
  "side.ddos-extortion.offer.subject": "關於 {name} 的勒索郵件：別付錢",
  "side.ddos-extortion.offer.body": `我們收到一封勒索信，威脅要攻擊 {name}。我們從不付錢：付了只會招來下一封。這種威脅大多是空話，但也有真的，所以第 {day} 天要做好準備。

如果真的來了，洪泛流量會先塞滿我們到某個上游的埠，然後才到 {name}，所以在我們自己的路由器上丟棄沒有用。有兩個辦法：

1. 在上游把被攻擊的位址黑洞掉：把這個 /32 帶上 BLACKHOLE community 65535:666 宣告給上游。我們的上游對我們和客戶位址空間內的主機路由都會執行。這個位址會斷，其餘一切正常。
2. 在上游的入口網站為客戶的前綴訂購流量清洗（scrubbing）。要花錢，但什麼都不會斷。

如果你不想處理，可以拒絕，我現在就向 {upstream} 買緊急清洗（{fee, money}）。`,
  "side.ddos-extortion.attack.subject": "我們的鏈路滿了，{addr} 無法連線",
  "side.ddos-extortion.attack.body": "從今天一早起，我們到貴公司的鏈路完全被佔滿，伺服器 {addr} 沒有回應，其他一切都慢得不得了。這看起來就是之前有人威脅要發動的攻擊。請協助我們：需要在第 {day} 天前止住。",
  "side.ddos-extortion.noc.subject": "針對 {addr} 的流量型攻擊",
  "side.ddos-extortion.noc.body": "我們看到約 {gbps} Gbps 的 UDP 流量進入我們的網路，目標是 {addr}，全部送往你們的埠 {iface}。該埠已飽和。",
  "side.ddos-extortion.done.subject": "攻擊已獲得控制",
  "side.ddos-extortion.done.blackhole": "我們的鏈路恢復了餘裕，一切正常，只有 {addr} 在攻擊期間無法連線。謝謝。位址可以恢復時請告訴我們。",
  "side.ddos-extortion.done.scrub": "我們的鏈路恢復了餘裕，一切正常，{addr} 也正常：流量清洗把攻擊擋掉了。謝謝。",
  "side.ddos-extortion.over.subject": "攻擊者放棄了",
  "side.ddos-extortion.over.body": "做得好：洪泛流量已經打不到我們，{crew} 也轉移了目標。客戶想要回 {addr} 時，記得撤回黑洞路由。",
  "side.ddos-extortion.failed.subject": "被攻擊了三天",
  "side.ddos-extortion.failed.body": "我們的鏈路滿了三天，{addr} 一直離線，而貴公司那邊毫無變化。我們的客戶都注意到了。我們正在重新考慮選擇。",
  "side.ddos-extortion.declined.subject": "我已向 {upstream} 訂購清洗",
  "side.ddos-extortion.declined.body": "我已經為 {name} 向 {upstream} 訂購了緊急流量清洗：{fee, money}。如果攻擊來了，他們會在流量到達我們之前清洗掉。",
  "mail.supplierTicket.advisedSubject": "[{id}] 正在遭受流量型攻擊",
  "ticket.log.supplierAdvised": "{party}：已確認攻擊並提供緩解方案（工單 {id}）",
  "side.ddos-extortion.ticket.body": `工單 {id}：我們看到約 {gbps} Gbps 的 UDP 流量型攻擊正送往 {addr}，你們的埠已飽和。

我們不在 transit 埠上過濾攻擊流量。有兩個選擇：

1. RTBH：把 {addr}/32 帶上 BLACKHOLE community 65535:666 宣告給我們，我們會在邊緣丟棄送往它的流量。
2. 流量清洗：在我們的客戶入口網站為 {prefix} 訂購 DDoS 防護（7 天 {fee, money}），正常流量照常送達。

本工單不收費。`,

  "error.scrub.upstream": "沒有已接通的上游 {upstream}",
  "error.scrub.prefix": "{prefix} 不在你或線上客戶的 IPv4 位址空間內",
  "error.scrub.running": "{prefix} 的流量清洗已在進行，持續到第 {until} 天",
  "ledger.scrub": "流量清洗 {id}：{name}，{prefix}",
  "ledger.scrubEmergency": "緊急流量清洗：{name}，{prefix}",
  "ledger.sideTransit": "臨時 transit：{name}",
  "mail.scrub.subject": "{prefix} 的流量清洗 {id} 已啟用",
  "mail.scrub.body": `訂單 {id}：{prefix} 的 DDoS 流量清洗（scrubbing）現已啟用，持續到第 {until} 天結束。

進入我們網路、目標為 {prefix} 的攻擊流量會在到達你們的埠之前被清洗；正常流量照常送達。已收費：{fee, money}。`,

  "supplier.ddos": "DDoS 防護",
  "supplier.ddosText": "隨選流量清洗：進入我們網路、目標為該前綴的攻擊流量會在到達你們的埠之前被清洗。對於你們已登記前綴內的主機路由，我們也執行 BLACKHOLE community 65535:666。",
  "supplier.ddosPrice": "每個前綴 {fee, money}，{days} 天",
  "supplier.ddosPrefix": "前綴",
  "supplier.ddosOrder": "訂購清洗",
  "supplier.ddosOrdered": "已為 {prefix} 訂購清洗 {id}。",
  "supplier.ddosOrders": "{name} 清洗訂單",
  "supplier.ddosRow": "{id}：{prefix}，第 {day} 天至第 {until} 天",
  "supplier.ddosNone": "沒有清洗訂單。",
};
