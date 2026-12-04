import type { ch7 as en } from "../en/ch7.ts";

/** 第 7 章，收購（game `ch7/`）：劇情郵件、引導模式提示、財務中的合約解約通知。 */
export const ch7: { readonly [K in keyof typeof en]: string } = {
  "mail.ch7.start.subject": "一個提議：收購 {target}",
  "mail.ch7.start.body": `你好，

我想收購 {target}。他們是 {city} 的一家區域 ISP：有自己的 AS{asn}、自己的位址空間、兩台路由器和 {customers} 家企業客戶，
每月營收約 {revenue, money}。業主想退出，董事會已同意我們認真評估。

如果價格合適、網路不是一團亂，收購他們能讓我們一步拿下第三座城市和一批客戶。我需要你做的是：

1. 查看他們的資料室和路由器。他們的董事會今天會把存取權限寄給你。
2. 在 {finance} 的郵件下提交盡職調查報告：你發現的每個問題都會從價格中扣除。
3. 然後我們出價。

收購完成後，{cto} 會和你一起規劃遷移。我要的是建議，不是摘要。`,
  "mail.ch7.offer.subject": "Re: 一個提議：收購 {target} — 出價",
  "mail.ch7.offer.body": `謝謝你的報告。現在出價，用 {finance} 郵件下的同一張表單。

從低於對方開價的價格開始：他們預料到了。對方可能接受、還價或退出談判；如果退出，幾週後會回來，價格會稍高一點。
銀行最多貸出價格的 {share}%，年利率 {rate}%；其餘部分需要我們當天拿出現金。{limit, select, none {} other {

還有一件事：上次會議之後，超過 {amount, money} 的支出由董事會親自核准。請先申請董事會核准這個價格（出價表單裡有按鈕），
並留出它回覆所需的三個工作天。}}`,
  "mail.ch7.plan.subject": "遷移 {target}",
  "mail.ch7.plan.body": `他們是我們的了：{dc} 的 {edge1} 和 {edge2} 現在是我們的路由器，擁有完整權限；他們的 {customers}
家客戶也成了我們的客戶。遷入期間，每一家都必須保持連線。

計畫如下：

1. 互聯：一條從 {home}（或 {city}）到 {dc} 的電路，並在其上執行 AS{asn} 與 AS{old} 之間的 BGP。
2. 他們的路由器改用我們的 AS，對他們的客戶用 local-as AS{old}：客戶什麼都不用改。
3. 他們的路由器加入我們的 OSPF 和 iBGP 骨幹網。
4. 他們的前綴和他們客戶的前綴從我們的 AS 發出：ROA 和 route object 隨之更新，AS{old} 上什麼都不留。
5. 把 AS{old} 還給註冊機構，並對他們的上游合約發出解約通知。

電信業者入口網站現在可以訂購到 {dc} 的電路了。把我們的電路接到 {edge1} 的 {port}，就在他們的 transit 旁邊。我每天早上都會檢查客戶；
任何一家斷線都算我們的。`,
  "mail.ch7.localAs.subject": "Re: 遷移 {target} — local-as",
  "mail.ch7.localAs.body": `兩個網路已經互通。現在是重頭戲：{routers, list} 從今天起執行 AS{asn}，對他們的 {customers}
家客戶則用 local-as 繼續呈現 AS{old}。客戶的路由器仍然期望 AS{old}，絕不能察覺任何變化：如果會話中斷，AS 一對上就會恢復。

他們的 transit 暫時也在 AS{old} 上執行；在我們的骨幹網接手之前，它繼續承載他們的流量。`,
  "mail.ch7.backbone.subject": "Re: 遷移 {target} — 骨幹網",
  "mail.ch7.backbone.body": `每個客戶會話都已以 AS{asn} 加 local-as 建立。接下來，{routers, list} 加入骨幹網：在互聯鏈路上執行 OSPF，
成本設高一些；在他們和我們的迴環位址之間建立 iBGP，這樣他們能學到我們的路由，我們也能學到他們的。`,
  "mail.ch7.prefixes.subject": "Re: 遷移 {target} — 前綴與舊 AS",
  "mail.ch7.prefixes.body": `他們已經加入骨幹網。現在是他們的位址空間：{prefix4} 和 {prefix6} 必須從 AS{asn} 發出，
他們 {customers} 家客戶的前綴也要經由我們發出。

1. RIR 入口網站：為兩個前綴新增 origin 為 AS{asn} 的 ROA 和 route object，並把他們客戶的 ASN 加入我們的 as-set。
   然後刪除所有指向 AS{old} 的 ROA 和 route object。
2. 從我們的路由器通告它們。
3. 從 AS{old} 撤回一切：斷開與 {upstream} 的 transit 會話。他們的流量從此走我們的上游。

在撤掉舊 ROA 之前，給新 ROA 一天時間到達 RPKI 快取，否則上游會在這期間丟棄這些前綴。`,
  "mail.ch7.retire.subject": "Re: 遷移 {target} — 退役 AS{old}",
  "mail.ch7.retire.body": `已經沒有任何路由起源於 AS{old}。還剩兩件事：

1. 在 RIR 入口網站（資源）歸還 AS{old}。
2. 在財務（合約）中對 {upstream} 的合約 {contract} 發出解約通知。它持續到第 {end} 天；之後對方會拆除 cross-connect。`,
  "mail.ch7.done.subject": "Re: 遷移 {target} — 完成",
  "mail.ch7.done.body": `就這樣：{target} 成了我們網路的一部分，AS{old} 已經退役，他們的客戶與我們對等。

遷移用了 {days} 天。{outages, plural, =0 {沒有任何客戶在任何一天早上斷線：評級 {grade}。} other {客戶斷線共計 {outages} 個客戶·早晨，涉及 {customers} 家中的 {hit} 家：評級 {grade}。}}

做得好。董事會會想聽聽這件事。`,
  "mail.ch7.ceoDone.subject": "{target} 是我們的了",
  "mail.ch7.ceoDone.body": `你好，

{target} 已完全併入我們，遷移評級為 {grade}。董事會將在第 {day} 天進行最終審議：{finance} 正在準備資料。
無論他們作何決定，這是我們做過最大的一件事。

謝謝你。`,
  "mail.ch7.down.subject": "{target}：{n, plural, one {有一家客戶斷線} other {有 # 家客戶斷線}}",
  "mail.ch7.down.body": `今天早上，以下 {n} 家客戶沒有往返 Internet 的路由：

{names, lines}

每個斷線的客戶·早晨都會計入遷移評級（目前共 {total} 個）。找出哪裡壞了：他們在我們路由器上的會話，以及他們的前綴是否仍在通告。`,

  "mail.deal.notice.subject": "合約 {contract} 的解約通知",
  "mail.deal.notice.body": `親愛的客戶：

我們確認收到您對與 {name} 的合約 {contract} 的解約通知。該合約不再續約：服務於第 {end} 天結束，次日我們將拆除
cross-connect。您的最後一張帳單涵蓋截至當天的服務。`,
  "mail.deal.ceased.subject": "合約 {contract}：服務已終止",
  "mail.deal.ceased.body": `親愛的客戶：

與 {name} 的合約 {contract} 已結束。我們今天拆除了 cross-connect {xcs, list}；連接埠已無光。`,
  "error.deal.notice": "{contract} 不是隨收購而來的供應商合約，或者已經發出過解約通知",

  "finance.notice": "解約通知",
  "finance.giveNotice": "發出解約通知",
  "finance.noticeGiven": "第 {day} 天已發出解約通知",

  "hint.ch7-diligence": `在瀏覽器中開啟 {site}，讀完每個部分：財務、每家客戶和合約、上游合約、網路圖和註冊物件。然後以 {user}
登入 {edge1} 和 {edge2}，查看它們的 BGP 群組、靜態路由和策略。只勾選你親眼看到的問題；賣方能反駁的發現會讓你吃虧。`,
  "hint.snippet.ch7-diligence": `瀏覽器：{site}（財務、客戶、合約、網路、號碼資源）

終端機，先在 {edge1} 上，再在 {edge2} 上：
  ssh {user}@{edge1}
  show bgp summary
  show configuration protocols bgp
  show configuration routing-options static
  show configuration policy-options
  show route protocol static

號碼資源：{prefix4} 和 {prefix6} 各有 ROA 嗎？有沒有為沒人通告的前綴留下的 route object？`,
  "hint.ch7-offer": `以報告給出的公允價格附近、低於對方開價的價格出價；還價通常落在兩者之間。用現金加最多 {share}% 的銀行貸款支付，
並為接下來幾個月留足現金。如果價格超過董事會的資本支出上限，先申請董事會核准。`,
  "hint.snippet.ch7-offer": `郵件，財務主管關於 {target} 的表單：
  價格：公允價格，向下取整到千
  貸款：最多為價格的 {share}%；今天的現金 {cash, money}
{limit, select, none {} other {  超過 {amount, money}：先按「申請董事會核准」，等董事會回覆後再出價
}}  送出出價；收到還價時，在你和對方的價格之間再出價，或接受對方的價格`,
  "hint.ch7-interconnect": `在電信業者入口網站訂購一條從 {home} 到 {dc} 的 10G 電路。我們這端接到 {router}，對方那端接到 {edge1} {port}
（那裡用遠端協助：先把一個 LR 光模組運到 {dc}）。兩端各配一個 /31 和一個 /127 位址，然後每側在 AS{asn} 與 AS{old} 之間建立兩個
eBGP 會話：在 {edge1} 上建一個面向我們的群組，只匯出他們自己和他們客戶的前綴。`,
  "hint.snippet.ch7-interconnect": `{portal}：在到 {dc} 的路由上訂購 10G（{carrier}，約 {days} 個工作天）
產品目錄：SFP+-10G-LR 光模組和 SMF 跳線，分別運到 {dc} 和本地
DCIM：
  在 {home} {homePort} 插入 SFP+-10G-LR，跳線 {home} {homePort} → {panelA}
  {dc}（遠端協助）：在 {edge1} {port} 插入 SFP+-10G-LR，跳線 {edge1} {port} → {panelB}

{homeNet}

{homeBgp}

{vx}`,
  "hint.ch7-local-as": `在 {edge1} 和 {edge2} 上把我們的 AS{asn} 設為路由器的 AS，並在客戶群組上設定帶 private 和 no-prepend-global-as
的 local-as {old}，這樣客戶繼續看到 AS{old}，看不到我們的 AS。transit 暫時也用 local-as 保持在 AS{old} 上。與 {router} 的會話
變成 iBGP：兩側都改對端 AS；讓 {edge1} 把 {edge2} 的路由反射給我們。`,
  "hint.snippet.ch7-local-as": `{vx1}

{vx2}

# {home}：在 /etc/bird/bird.conf 中替換 protocol bgp {proto} 和 {proto}_6
{homeBgp}`,
  "hint.ch7-backbone": `在互聯鏈路兩端執行 OSPF，成本設為 100，與我們的長途鏈路相同，使迴環位址可達。然後在迴環位址之間建立 iBGP：
{edge1} 和 {edge2} 各與 {router} 建立，next hop self。{edge1} 上的 "show ospf neighbor" 顯示 {router} 為 Full；{edge2}
上的 "show bgp summary" 顯示與 {router} 的會話為 Established。`,
  "hint.snippet.ch7-backbone": `# {home}：在 /etc/bird/bird.conf 中，protocol ospf 的 area 0 內
{homeOspf}

{homeIbgp}

{vx1}

{vx2}`,
  "hint.ch7-prefixes": `在 RIR 入口網站為兩個前綴新增 origin 為 AS{asn} 的 ROA 和 route object，把客戶的 ASN 加入 {asSet}；刪除指向
AS{old} 的物件。把這些前綴加入 {router} 的 announce 過濾器。等新 ROA 到達快取後（隔天早上），刪除 {edge1} 上的 transit 群組：
不能有任何路由經由 AS{old} 到達上游。`,
  "hint.ch7-prefixes.roa": "  {prefix}  max length {len}  AS{asn}",
  "hint.ch7-prefixes.route": "  {prefix}  AS{asn}",
  "hint.snippet.ch7-prefixes": `RIR 入口網站，ROA：新增
  {prefix4}  max length 22  AS{asn}
  {prefix6}  max length 32  AS{asn}
RIR 入口網站，route object：新增
  {prefix4}  AS{asn}
  {prefix6}  AS{asn}
RIR 入口網站，as-set {asSet}：新增 {asns}
RIR 入口網站，隔天早上：刪除這些 ROA
{oldRoas, lines}
以及這些 route object
{oldRoutes, lines}

# {home}：在 /etc/bird/bird.conf 中替換 filter announce
{announce}

隔天早上：
{vx}`,
  "hint.ch7-retire": `在 RIR 入口網站（資源）歸還 AS{old}：只要還有東西在用它，註冊機構就會拒絕。然後在財務（合約）中對 {upstream}
的合約發出解約通知。`,
  "hint.snippet.ch7-retire": `RIR 入口網站，資源：按 AS{old} 旁邊的「退還註冊機構」
財務，合約：對 {contract}（{upstream}）按「發出解約通知」`,
};
