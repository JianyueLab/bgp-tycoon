import type { Messages } from "../en.ts";

/** Real faults (game `faults/`): symptoms customers report, what the responsible party found, supplier tickets. */
export const faults: Partial<Messages> = {
  "fault.linkDown.subject": "我們到你們的線路斷了",
  "fault.linkDown.body": "從今天早上起，我們在線路 {xc} 上朝向你們的埠就沒有 link 了。我們這邊沒有做任何變更，埠燈是熄的。",
  "fault.linkErrors.subject": "到你們的鏈路上有錯包和掉包",
  "fault.linkErrors.body": "我們在線路 {xc} 上的埠每天統計到的入向錯包越來越多，也看得到掉包。鏈路還在，但一天比一天糟。",
  "fault.remote.subject": "無法連到 {target}",
  "fault.remote.body": "從今天早上起我們無法連到 {target}（以及 {specific} 中的其他位址）；網際網路上的其他地方都正常。",
  "fault.inbound.subject": "部分網際網路連不到我們",
  "fault.inbound.body": "我們放在 {target} 的監控探針說，我們在 {addr} 的伺服器從今天早上起不再回應。其他地方的探針仍然連得到我們。",
  "fault.offline.subject": "我們斷線了",
  "fault.offline.body": "昨晚維護之後，我們和你們的 BGP 會話一直沒有建立起來，誰都連不到我們。",
  "fault.offline.backbone.body": "從今天早上起，誰都連不到我們，我們也連不到任何地方。我們的路由器和到你們的鏈路看起來都正常，我們也沒有做任何變更。",
  "fault.unreachable.subject": "沒有人連得到 {addr}",
  "fault.unreachable.body": "從今天早上起，很多使用者都連不到我們在 {addr} 的伺服器。我們自己的網路看起來一切正常。",
  "fault.slow.subject": "從 {probe} 下載非常慢",
  "fault.slow.body": "從今天早上起，從 {probe} 傳輸資料慢得要命，ping 它的延遲也比平常高很多。其他網站都正常。",
  "fault.stall.subject": "大型傳輸卡住",
  "fault.stall.body": "網頁打得開，但大檔案下載和 VPN 通道幾秒後就卡住。這是從我們更換路由器之後開始的。",
  "fault.full.subject": "什麼都很慢",
  "fault.full.body": "我們的使用者抱怨什麼都很慢，我們的流量圖顯示朝向你們的埠整天都是滿的。",
  "fault.flood.subject": "遭受攻擊：{addr}",
  "fault.flood.body": "我們的一台伺服器 {addr} 正遭受流量洪泛，我們連線上的其他服務都受到影響。",
  "fault.fixed": "我們這邊已經恢復正常了。謝謝！",

  "fault.cause.upstream-session-reset": "我們邊緣路由器的一次重置讓與 {company} 的 BGP 會話處於管理性關閉狀態。我們已將其恢復。",
  "fault.cause.upstream-filter": "我們這邊的一次前綴過濾器更新把 {prefix} 從你們的會話中丟棄了。我們已修正過濾器。",
  "fault.cause.upstream-congestion": "我們的一條內部骨幹鏈路滿載，經過它的流量出現延遲和掉包。我們已擴容。",
  "fault.cause.customer-wrong-as": "我們的新路由器被設成 AS{asn}，而不是我們自己的 AS：是筆誤。我們已更正。",
  "fault.cause.customer-extra-prefix": "我們的路由器誤宣告了 {halves}：那是別人的位址空間。我們已移除。",
  "fault.cause.customer-mtu": "我們的新路由器朝向你們的埠預設 MTU 是 {mtu}。我們已改回與你們一致。",
  "fault.cause.customer-saturation": "我們的一個備份工作送出的流量遠超過埠能承載的量。我們已調整時段並限速。",
  "fault.cause.remote-hijack": "{actor}（AS{actorAsn}）宣告了不屬於它的 {halves}，而我們從它那裡接受了這些路由。現在我們已將其過濾。",
  "fault.cause.route-leak": "{actor}（AS{actorAsn}）把 {halves} 外洩給了我們，我們又把它傳了出去。現在我們已過濾這次外洩。",
  "fault.cause.ddos": "我們看到了發往你們位址的洪泛流量，現在已在我們的邊緣將它過濾，不會再到達你們的埠。",

  "error.side.none": "沒有支線故事 {story}",
  "error.side.closed": "支線故事 {story} 已結束",
  "side.slow-internet.offer.subject": "我們的用戶說網路很慢",
  "side.slow-internet.offer.body": "自從上週我們裝了新設備，用戶就抱怨網頁打得開，但大檔案下載和視訊通話會卡住。我們在 {addr} 的伺服器看起來一切正常。能請你們檢查一下你們那邊嗎？我們希望在第 {day} 天前解決。",
  "side.slow-internet.done.subject": "下載又快了",
  "side.slow-internet.done.body": "我們的用戶又滿意了：大檔案下載和視訊通話都正常。感謝你們仔細排查。",
  "side.slow-internet.failed.subject": "還是很慢，我們很失望",
  "side.slow-internet.failed.body": "已經過了第 {day} 天，用戶仍在抱怨。我們只能告訴他們是供應商的問題。",
  "side.slow-internet.declined.subject": "明白，我們自己查",
  "side.slow-internet.declined.body": "明白。我們改去問設備廠商。",
  "side.intern-change.offer.subject": "{router} 昨天被改了點東西",
  "side.intern-change.offer.body": "從昨天下午起，{customer} 就連不到 {target} 了。Jun 昨天登入過 {router}，可能試了些什麼。他的 shell 歷史和他可能做的備份都還在機器上。請找出改了什麼，並在第 {day} 天前回復。如果你不想處理，可以拒絕，我會讓 Jun 自己撤銷。",
  "side.intern-change.done.subject": "{router} 的事很抱歉",
  "side.intern-change.done.body": "真的很抱歉：我為了一張工單在測試黑洞路由，結果忘了刪掉。謝謝你幫我收拾殘局。以後動正式環境的路由器之前我一定先問。",
  "side.intern-change.failed.subject": "我自己回復了 {router}",
  "side.intern-change.failed.body": "到了第 {day} 天 {target} 還是連不到，所以我自己刪掉了 Jun 加的測試路由。以後別再讓客戶等這麼久了。",
  "side.intern-change.declined.subject": "好的，讓 Jun 撤銷",
  "side.intern-change.declined.body": "沒問題：Jun 已經把他加的測試路由從 {router} 上刪掉了，其他設定都沒動。",
  "side.intern-change.stuck.subject": "{router} 上 Jun 的路由：BIRD 載入不了設定檔",
  "side.intern-change.stuck.body": "我已經把 Jun 的測試路由從 {router} 的 /etc/bird/bird.conf 裡刪掉了，但 birdc configure 拒絕了這個檔案：\n\n  {error}\n\n這不是 Jun 寫的行，所以我留給正在改它的人處理。在檔案能載入之前，BIRD 繼續執行舊設定，Jun 的黑洞路由也還在，{target} 仍然無法連線。請修好錯誤後執行 birdc configure。",
  "side.fibre-degrading.offer.subject": "維護觀察：{port} 的光功率在下降",
  "side.fibre-degrading.offer.body": "本週例行巡檢時，我們記錄到貴公司連接埠 {port} 的接收光功率為 {rx} dBm，而且每天都在降低。這通常表示跳線或光模組（optic）髒污或損壞。請在鏈路中斷前更換；建議在第 {day} 天前完成。如果希望由我們處理，請拒絕，我們的遠端協助會換一條新跳線。",
  "side.fibre-degrading.done.subject": "觀察已結案：{port}",
  "side.fibre-degrading.done.body": "更換後 {port} 的接收光功率已恢復正常。我們已結案，無需進一步處理。",
  "side.fibre-degrading.failed.subject": "故障：{port} LOS",
  "side.fibre-degrading.failed.body": "貴公司連接埠 {port} 今天早上訊號遺失：接收光功率已低於光模組（optic）靈敏度。在更換跳線之前，該線路將維持中斷。此情況已事先通知貴公司。",
  "side.fibre-degrading.declined.subject": "遠端協助：{port} 的跳線已更換",
  "side.fibre-degrading.declined.body": "依貴公司要求，我們的遠端協助已為 {port} 換上新跳線，接收光功率已恢復正常。",
};

export const tickets: Partial<Messages> = {
  "ticket.log.opened": "已開立",
  "ticket.log.breached": "已違反 SLA（期限第 {due} 天）",
  "ticket.log.loaSent": "LOA 已寄給資料中心",
  "ticket.log.xcOrdered": "已訂購 cross-connect：等待資料中心",
  "ticket.log.xcOrderedRh": "已訂購 cross-connect（遠端協助 {rh}）：等待資料中心",
  "ticket.log.lit": "客戶線路已點亮",
  "ticket.log.xcDelivered": "cross-connect 已交付到 {panel} 埠 {port}：請跳線到路由器埠",
  "ticket.log.live": "BGP 已建立，已收到前綴{filtered, select, yes {，匯入過濾器已就位} other {，但沒有限制客戶前綴的匯入過濾器}}；今天開始計費",
  "ticket.log.cancelled": "已關閉：{name} 在逾期 {late} 個工作日後取消",
  "ticket.log.left": "已關閉：客戶已離開",
  "ticket.log.leakGone": "外洩的前綴已不再進入你的路由表",
  "ticket.log.symptomGone": "網路顯示問題已消失",
  "ticket.log.supplierRaised": "已向 {party} 開立工單 {id}；對方會在第 {day} 天前回覆",
  "ticket.log.supplierFixed": "{party} 在其網路中找到並修復了故障（工單 {id}）",
  "ticket.log.supplierNff": "{party}：未發現故障（工單 {id}）",
  "ticket.log.partyFixed": "{party} 自行找到並修復了其網路中的問題",
  "ticket.provision.subject": "開通 {name}（{port} Mbps，AS{asn}）",
  "ticket.provision.body": "在第 {due} 天前交付 {name} 的 {port} Mbps 埠：寄出 LOA、訂購 cross-connect、接線，然後以只限其前綴的匯入過濾器建立 BGP。",
  "ticket.fault.subject": "{name}：{subject}",
  "ticket.leak.subject": "路由外洩：AS{asn} 宣告了 {prefix}",
  "ticket.leak.body": "{name}（AS{asn}）宣告了屬於 {upstream}（AS{upAsn}）的 {prefix}，而你的路由器接受了它。請把該客戶的匯入過濾器限制在它自己的前綴（{prefix4}、{prefix6}）。外洩路由不再進入你的路由表後即解決。",
  "credit.ticketBreach": "工單 {ticket} 超過 SLA",
  "mail.fault.subject": "[{ticket}] {subject}",
  "mail.fault.body": `{symptom}

請協助查看（工單 {ticket}）。

{name}`,
  "mail.fault.fixedSubject": "Re: [{ticket}] {subject} — 已修復",
  "mail.fault.fixedBody": `{text}

{name}`,
  "mail.supplierTicket.ackSubject": "[{id}] 已收到工單",
  "mail.supplierTicket.ackBody": `我們已收到你的工單 {id}：

  {note}

我們正在調查，會在第 {day} 天前回覆。`,
  "mail.supplierTicket.fixedSubject": "[{id}] 已找到並修復故障",
  "mail.supplierTicket.fixedBody": `工單 {id}：我們在自己這邊找到了問題。

{cause}`,
  "mail.supplierTicket.nffSubject": "[{id}] 未發現故障",
  "mail.supplierTicket.nffBody": `工單 {id}：我們檢查了自己這邊，沒有發現故障。如果你仍然認為問題在我們的網路中，請提供 traceroute 或其他證據。

依照我們的條款，未發現故障的調查將收取 {fee, money}。`,
  "mail.supplierTicket.nffCustomerBody": "工單 {id}：我們檢查了自己這邊的所有設備，沒有發現問題。你確定問題在我們這邊嗎？",
  "mail.supplierTicket.customerSigned": `{body}

{name}`,
  "mail.partyFixed.subject": "故障原因說明：我們這邊的問題已解決",
  "mail.partyFixed.body": `我們的自主檢查發現了一個可能影響到你們的問題；現已解決。

{cause}`,
  "ledger.nffFee": "未發現故障費用：{party} 工單 {id}",
};
