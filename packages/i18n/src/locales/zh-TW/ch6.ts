import type { ch6 as en } from "../en/ch6.ts";

/** 第 6 章「第二座城市」：劇情郵件、引導模式提示與長途電路中斷（game `city/story.ts`、`city/hints.ts`）。 */
export const ch6: { readonly [K in keyof typeof en]: string } = {
  "mail.ch6.budget.subject": "{city} 的預算",
  "mail.ch6.budget.body": `您好：

{cto} 希望我們進駐 {city}。在任何客戶付錢之前，我們每月的成本是：

  {upstream} 的 transit（上游網際網路接取，commit）：  {transit, money}
  10G 長途電路，最便宜：                              {cheap, money}
  10G 長途電路，最貴：                                {dear, money}

我按每月 {budget, money} 編了預算：transit commit，加上兩家不同電信業者的兩條電路，以備需要。一條電路比較便宜；夠不夠用，
由您和 {cto} 決定。安裝費和遠端協助工單另計，一次付清。`,
  "mail.ch6.lead.subject": "兩座城市的一筆生意：{name}",
  "mail.ch6.lead.body": `您好！

大單來了：{name} 在本地和 {city} 都有辦公室，希望兩地都由我們接取網際網路：{home} 一條電路，{dc} 一條，兩條用同一個
AS。任何一座城市斷了，另一座必須撐住。他們的 IT 在電話裡說了四次「dual-homed（雙歸屬）」。

大約 {mbps} Mbps。詢價已經在您的收件匣裡了。這單可別丟了！`,
  "mail.ch6.relead.subject": "{name} 仍然有興趣",
  "mail.ch6.relead.body": `您好！

{name} 上次沒有簽約，但仍然想在兩座城市都接取。他們重新寄來了詢價：這次請給一個合理的報價。`,
  "mail.ch6.start.subject": "我們的第二座城市：{city}",
  "mail.ch6.start.body": `我們要在 {city} 設點，離這裡 {km} km。我們在 {dc} 有兩個機櫃（{racks, list}），但那裡沒有員工：
所有現場作業都要開遠端協助工單。

計畫如下：

1. 把一台路由器運到 {dc}，請遠端協助上架並通電。就叫它 {router}。
2. 向電信業者訂購一條連接兩個資料中心的長途電路。
3. 在電路上執行 OSPF 和 iBGP。
4. 開通 {city} 的 transit 上游。
5. 為 {name} 交付兩條線路（詳情請找 {sales}）。
6. 決定兩座城市之間的流量從哪裡進出我們的網路。

{finance} 已經寄來預算。先從路由器開始，後續我會再寫信。`,
  "mail.ch6.circuit.subject": "Re: 我們的第二座城市：{city} — 長途電路",
  "mail.ch6.circuit.body": `{router} 已在 {dc} 上架。接下來是兩座城市之間的電路。三家電信業者有賣，各走各的光纖路由：

{rows, lines}

直達路由貴而快，繞遠的路由便宜而慢。交付期很長，所以現在就下單。再向另一家電信業者訂一條走不同路由的電路，
一條光纖被挖斷時骨幹網仍然在線；起步一條電路就夠了。`,
  "mail.ch6.circuit.row": "  {carrier}（{short}）：{km} km，{rtt} ms，10G 每月 {monthly, money}，{days} 個工作日",
  "mail.ch6.core.subject": "Re: 我們的第二座城市：{city} — 骨幹網",
  "mail.ch6.core.body": `電路 {circuit} 已下單，電信業者將在第 {due} 天交付。它的 cross-connect（交叉連接）已經在兩邊的 meet-me room 裡：
本地是 {xcA}，第二座城市是 {xcB}。現在就用 LR 光模組（optic）把兩端都接好，這樣電信業者交付當天鏈路就會起來。

然後在電路上為迴環位址執行 OSPF，成本要高於市內鏈路；並在 {router} 與本地路由器之間建立 iBGP：每台有上游的路由器
都需要和它建一個會話。`,
  "mail.ch6.upstream.subject": "Re: 我們的第二座城市 — {upstream}",
  "mail.ch6.upstream.body": `骨幹網已經起來了。接下來是 {upstream}：他們的埠是 {panel} 埠 1 上的 cross-connect {xc}。把它接到 {router}
（遠端協助），設定他們郵件中的位址，並與 AS{asn} 建立 BGP，宣告我們的前綴。埠起來後的第一個早上開始計費。`,
  "mail.ch6.dual.subject": "Re: 我們的第二座城市 — {name} 的兩條線路",
  "mail.ch6.dual.body": `{dc} 已經有流量了。現在輪到 {name}（AS{asn}）：簽約後寄出兩份 LOA。兩條電路，每座城市一條：

  {home}：{xcA}，我方 {oursA}，對方 {peerA}
  {dc}：{xcB}，我方 {oursB}，對方 {peerB}

每條線路每個位址族一個 BGP 會話，兩邊都用一般的匯入過濾器，並把 AS{asn} 加入我們的 as-set。兩座城市各有一台路由器
收到他們的前綴，這一步就完成了。`,
  "mail.ch6.potato.subject": "Re: 我們的第二座城市 — hot potato 還是 cold potato",
  "mail.ch6.potato.body": `{name} 已在兩座城市上線。最後一個設計問題：流量從哪裡離開我們的網路？

- Hot potato（熱馬鈴薯）：每座城市盡快把流量交給本地上游。骨幹網負載很小；{upstream} 承載 {city} 的流量。
- Cold potato（冷馬鈴薯）：所有流量從一座城市的上游離開，其餘流量經骨幹網拉過去。用 MED 讓 {name} 也這樣走，
  把流量送進那座城市的線路。

local-pref 決定我們的路由器從哪裡出；MED 告訴 {name} 該用哪條線路。選一種，我會檢查路由器。`,
  "mail.ch6.drill.subject": "Re: 我們的第二座城市 — 準備好應對中斷了嗎？",
  "mail.ch6.drill.body": `檢查過了：我們執行的是 {potato, select, hot {hot potato：每座城市從本地上游離開} other {cold potato：所有流量從一座城市離開，{name} 透過 MED 跟隨}}。

我們有 {circuits, plural, one {一條長途電路} other {# 條長途電路}}。電信業者提醒本月沿線有道路施工。如果光纖被挖斷，在電信業者熔接修復之前，
{name} 必須從任何地方都可達。請盯緊。`,
  "mail.ch6.cut.subject": "電路 {circuit} 中斷",
  "mail.ch6.cut.body": `{circuit} 今早斷了：兩端都無光。{carrier} 還什麼都沒說。

向 {carrier}（{short}）開一張供應商工單：他們知道後會在 SLA 內熔接修復，沒人告訴他們就要晚得多。同時檢查 {name}
是否仍能從每個上游到達。`,
  "mail.ch6.failed.subject": "Re: 我們的第二座城市 — {name} 斷了",
  "mail.ch6.failed.body": `電路恢復了，但中斷期間 {name} 並非從任何地方都可達。而這正是他們付錢買的。找出缺了哪條路徑（某條線路上的會話、
一筆宣告、一個過濾器），然後修好它。

電信業者預計第 {day} 天前後還有施工。`,
  "mail.ch6.done.subject": "Re: 我們的第二座城市：{city} — 完成",
  "mail.ch6.done.body": `光纖已熔接，{name} 毫無察覺。{mode, select, backbone {第二條電路全程承載骨幹網：流量一直留在我們的網路裡。} other {骨幹網斷開後，每座城市的上游各自承載本地線路：網際網路繞了遠路，但一切正常。}}

我們現在是一張雙城網路，執行 {potato, select, hot {hot} other {cold}} potato。{finance} 會想看數字。做得漂亮。`,
  "mail.ch6.finance.subject": "{city}：第一批數字",
  "mail.ch6.finance.body": `您好：

{name} 為兩條電路付費，我們在一次光纖中斷中保住了它們。我們現在租用 {circuits, plural, one {一條長途電路} other {# 條長途電路}}。
{mode, select, backbone {第二條電路這個月物有所值。} other {一條電路加上每座城市的 transit 就夠用了；等我們負擔得起，第二條電路仍在我的清單上。}}`,
  "mail.enquiry.dual": "{a} 和 {b}，每處一條電路（dual-homed）",
  "fault.cause.longhaul-cut": "電路 {circuit} 光纖中斷：施工挖斷了我們的光纜。我們已熔接光纖，電路測試正常。",

  "hint.city-gear": `在產品目錄中選擇 {dc} 作為目的地，訂購一台 r-small、LR 光模組和跳線（3 個工作日）。然後在 DCIM 中選擇 {dc}：先把 {router} 安裝到 {rack}；那裡的每個操作都是一張遠端協助工單。收到完工郵件後，再訂購兩路電源，分別接 A、B 供電路。每十張工單就有一張出錯：繼續之前先在 DCIM 中檢查。`,
  "hint.snippet.city-gear": `產品目錄，{dc}：
  1 × r-small
  4 × SFP+-10G-LR
  4 × 跳線 SMF 3 m

DCIM，{dc}（遠端協助，每項一張工單）：
  把 {router} 安裝到 {rack}，U20
  然後：{router} PSU 1 → 供電路 A，PSU 2 → 供電路 B`,
  "hint.city-circuit": `每家電信業者的入口網站都在瀏覽器書籤裡。訂購一條連接 {home} 與 {dc} 的 10G 電路：安裝費立即支付，交付後開始計費。電信業者會寄來訂單郵件和每一端的 LOA，寫明 cross-connect 和占用的配線架埠。要有備援，就再向另一家電信業者訂一條。`,
  "hint.city-circuit.row": "  {site}：{carrier}，{km} km，{rtt} ms，每月 {monthly, money}，{days} 個工作日",
  "hint.snippet.city-circuit": `瀏覽器 → 電信業者入口網站 → 訂購 → 10G
{rows, lines}`,
  "hint.city-core": `用 LR 光模組把本地的 {home} {homePort} 和第二座城市的 {router} {cityPort}（遠端協助）接到電路的配線架埠。兩端各設一個 /31 位址，在 {router} 上設定迴環位址，在電路上以成本 100 執行 OSPF，並在 {router} 與每台本地路由器的迴環位址之間加入 iBGP 會話。電信業者交付電路後，"birdc show ospf neighbors" 會顯示 Full。`,
  "hint.snippet.city-core": `DCIM：
  光模組 SFP+-10G-LR 插入 {home} {homePort}，跳線 {home} {homePort} → {panelA}
  {dc}（遠端協助）：光模組 SFP+-10G-LR 插入 {router} {cityPort}，跳線 {router} {cityPort} → {panelB}

{homeNet}

# {home}：在 /etc/bird/bird.conf 中 protocol ospf 的 area 0 裡
{homeOspf}

{homeIbgp}

{cityFiles}`,
  "hint.city-upstream": `{upstream} 的埠在 {panel} 埠 1 上等著。請遠端協助把 LR 光模組插入 {router} {iface} 並接到那個埠。然後用他們郵件中的位址寫一個 .network 檔，再與 AS{asn} 建兩個 BGP 會話（每個位址族一個），匯出用我們的 announce 過濾器。{router} 上的 "birdc show protocols" 應顯示兩個都是 Established。`,
  "hint.snippet.city-upstream": `DCIM，{dc}（遠端協助）：
  光模組 SFP+-10G-LR 插入 {router} {iface}，跳線 {router} {iface} → {panel} 埠 1

{network}

{sessions}`,
  "hint.city-dual": `給 {name} 的詢價一個合理報價；簽約後，郵件動作會寄出兩份 LOA。把每個 cross-connect 訂到各自資料中心的空閒配線架埠並接好：本地接 {home}，第二座城市接 {router}（遠端協助）。把 AS{asn} 加入我們的 as-set，在每條線路上為每個位址族設定一個會話，並把他們的前綴加入每台路由器的 announce 過濾器。`,
  "hint.snippet.city-dual": `郵件：給 {name} 報價，簽約後寄出 LOA
DCIM：把 {xcA}（本地）和 {xcB}（第二座城市）送到空閒配線架埠
  光模組 SFP+-10G-LR 插入 {home} {homePort} 和 {router} eth2，各自接到對應 cross-connect 實際落地的埠
RIR 入口網站：把 AS{asn} 加入 {asSet}

{homeFiles}

{cityFiles}

# 每台路由器：在 /etc/bird/bird.conf 中替換 filter announce
{announce}`,
  "hint.city-potato": `在 {router} 上執行 "birdc show route for {probe} all"，看看現在從哪裡出去。Hot potato：給 {upstream} 的會話設定與本地首選上游相同的 local-pref，讓每座城市從本地出去。Cold potato：{upstream} 維持 local-pref 100，讓第二座城市經本地出去，並且匯出給 {name} 的路由在本地線路上的 MED 低於第二座城市的線路。`,
  "hint.snippet.city-potato": `Hot potato
# {router}：在 /etc/bird/bird.conf 中替換 {upstream} 的會話
{hot}

Cold potato
# {home}：在 /etc/bird/bird.conf 中 protocol bgp {homeSession} 之前
{near}
# 然後在 protocol bgp {homeSession} 中：export filter med_near;
# {router}：在 /etc/bird/bird.conf 中 protocol bgp {citySession} 之前
{far}
# 然後在 protocol bgp {citySession} 中：export filter med_far;

birdc show route for {probe} all`,
  "hint.city-drill": `電路被挖斷時，看看還剩下什麼：哪些會話斷了，哪些路由變了，{name} 的前綴是否仍在兩座城市都有宣告。立刻向 {carrier} 開供應商工單：熔接要等工單。下次有另一家電信業者的第二條電路，骨幹網就能維持在線。`,
  "hint.snippet.city-drill": `# 在 {home} 和 {router} 上
birdc show protocols
birdc show route for {probe} all
birdc show route for {prefix} all

工單 → 供應商工單 → {carrier}："Circuit {circuit} down, loss of light at both ends"
選用：瀏覽器 → {site} → 訂購（第二條不同路由的電路）`,
};
