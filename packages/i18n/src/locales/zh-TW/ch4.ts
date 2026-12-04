import type { ch4 as en } from "../en/ch4.ts";

/** 第 4 章「加入 IX」：劇情郵件與引導模式提示（game `ix/story.ts`、`ix/hints.ts`）。 */
export const ch4: { readonly [K in keyof typeof en]: string } = {
  "mail.ch4.bills.subject": "我們的 transit 帳單：上月 {total, money}",
  "mail.ch4.bills.body": `你好：

上個月的 transit（上游網際網路接入）帳單如下：

{rows, lines}

一個月就是 {total, money}，而且每多一個客戶就漲一截。其中相當一部分流量來自 {ix} 上的網路，例如 {members, list}：
不論進出，每一百萬位元我們都要付給上游。

{cto} 說我們可以在交換中心直接和這些網路交換流量。我很想看到 transit 這一項降下來，請隨時告訴我進度。`,
  "mail.ch4.bills.row": "  {name}：{total, money}（95th（95 百分位計費）{p95} Mbps，commit（承諾頻寬）{commit} Mbps）",
  "mail.ch4.start.subject": "在 {short} 做 peering：我們加入 IX 吧",
  "mail.ch4.start.body": `{finance} 說得對：送往 {short} 上各網路的流量都走我們的上游，每一百萬位元都要花錢。在網際網路交換中心（IX），
我們可以透過一個埠把流量直接交給對方。

計畫如下：

1. 在 {short} 的會員入口網站（瀏覽器開啟 {site}）申請一個 {speed} 埠。{free, select, none {沒有哪台路由器還有空的 SFP+ 埠：先再上架一台路由器。} other {{dev} {iface} 是空的。}}開通費
   {setup, money}，埠開通當天起每月 {monthly, money}。
2. 跳接 {ix} 為我們訂購的 cross-connect（交叉連接）。
3. 與兩台 route server（路由伺服器）建立 IPv4 和 IPv6 的 BGP 會話，並設好像樣的匯入過濾器。
4. 向會員申請雙邊 peering（對等互連）。
5. 確保 peering 勝過 transit（上游網際網路接入），然後看流量移過來。

先從第 1 步開始，之後我會一步步寄信給你。`,
  "mail.ch4.patch.subject": "Re: 在 {short} 做 peering — 跳接 {xc}",
  "mail.ch4.patch.body": `{short} 已為我們的資料中心訂購 cross-connect（交叉連接）{xc}。請在 DCIM 中讓它送到 {panel} 的空埠
（遠端協助），在 {dev} {iface} 插入 LR 光模組（optic），再把 {iface} 跳接到 cross-connect 實際落地的配線架埠。
鏈路起來後的隔天早上埠就會開通。`,
  "mail.ch4.rs.subject": "Re: 在 {short} 做 peering — route server",
  "mail.ch4.rs.body": `埠已開通。請在 {dev} {iface} 上設定我們的 LAN 位址：

  IPv4  {v4}
  IPv6  {v6}

接著與兩台 route server（路由伺服器）rs1 和 rs2（AS{rsAsn}）建立 BGP，每台每個位址族各一個會話。只送出我們自己的路由
（announce 過濾器），並過濾收到的路由：絕不接受對端送來的預設路由或我們自己的前綴，否則交換中心上一條錯誤的宣告就會把
我們自己的流量拉走。四個會話全部建立後，我們就能收到 route server 上所有會員的路由。`,
  "mail.ch4.unfiltered.subject": "Re: 在 {short} 做 peering — 替 route server 加過濾",
  "mail.ch4.unfiltered.body": `與 route server 的會話已建立，但那裡的匯入仍會接受預設路由或我們自己的前綴（{prefix4}、{prefix6}）。
在依賴交換中心之前，請替這些會話加上拒絕它們的匯入過濾器。`,
  "mail.ch4.bilateral.subject": "Re: 在 {short} 做 peering — 雙邊會話",
  "mail.ch4.bilateral.body": `route server 搞定了：現在有 {rsCount} 個會員透過它們到達我們。

有些會員不用 route server，也有會員偏好直接建會話。請在入口網站（{site}）向至少 {target} 個會員申請雙邊 peering，
例如 {suggest, list}。{selective} 採選擇性互連政策：照樣申請，看看他們怎麼說。

接受的會員會設定好他們那一側，並寄來位址；然後在 {dev} 上用同樣的匯入過濾器加入會話。`,
  "mail.ch4.localpref.subject": "Re: 在 {short} 做 peering — peering 優先於 transit",
  "mail.ch4.localpref.body": `與 {peers, list} 的雙邊會話已建立。流量移過來之前還有一件事：會員也買 transit（上游網際網路接入），所以我們的上游
同樣帶著他們的前綴，而來自 {upstream} 的路由 local-pref（本地優先值）是 200。目前 {example} 仍從 transit 出去。

請給從交換中心學到的路由設一個比任何 transit 路由都高的 local-pref，例如 300，IPv4 和 IPv6 都要設。`,
  "mail.ch4.share.subject": "Re: 在 {short} 做 peering — 盯住占比",
  "mail.ch4.share.body": `現在 peering 勝出了。讓它跑一陣子：我希望交換中心連續 {days} 天承載我們至少 {target}% 的外部流量（transit 加 peering，
依較忙方向）。今天是 {pct}%。

監控裡 IX 埠就在 transit 鏈路旁邊。更多會員，不論經由 route server 或雙邊會話，都能提高這個占比。`,
  "mail.ch4.savings.subject": "接入 {short} 之後的 transit：數字出爐",
  "mail.ch4.savings.body": `你好：

各上游的 transit（上游網際網路接入）流量 95th（95 百分位計費），比較 IX 埠開通前 {days} 天與最近 {days} 天：

{rows, lines}

依合約價格計算，每月價值 {saving, money}：現在就少付 {burst, money} 的 burst（超額）費用，續約時把 commit（承諾頻寬）
降到與流量相符，還能再省 {commit, money}。{speed} 埠每月 {fee, money}，所以
{ahead, select, yes {我們每月淨省 {net, money}} other {我們每月仍淨虧 {net, money}，等業務成長後就能扭轉}}。

謝謝你，這是 transit 這一項第一次往好的方向走。`,
  "mail.ch4.savings.row": "  {name}：{before} Mbps → {after} Mbps（commit {commit} Mbps），每月價值 {saving, money}",
  "mail.ch4.done.subject": "Re: 在 {short} 做 peering — 完成",
  "mail.ch4.done.body": `我們 {pct}% 的流量現在走 {short}，{finance} 也寄來了 transit 的數字。送往會員的流量走捷徑，我們的 transit 鏈路
也有了成長空間。

婉拒我們的會員，等我們規模大了可能會答應；入口網站裡看得到哪些會員的流量仍走 transit。做得好。`,
  "mail.ch4.retry.subject": "再問問 {name}？",
  "mail.ch4.retry.body": `我們的外部流量已達 {mbps} Mbps，超過 {name} 要求的 {min} Mbps。請在入口網站（{site}）重新送出 peering 申請。`,

  "hint.ix-apply": `在瀏覽器開啟 {site}，於 埠 頁面申請一個 {speed} 埠。選擇 {dev} 和一個沒插光模組也沒接線的埠（{iface} 是空的）。開通費當場支付，月費從埠開通起算。交換中心會寄來我們的 LAN 位址，並訂購一條 cross-connect。`,
  "hint.ix-patch": "在 DCIM 中開啟裝有 {panel} 的機櫃，點選一個空的配線架埠，把 cross-connect {xc} 送到那裡（遠端協助，1–2 個工作日）。手邊沒有的話，趁這段時間訂購 LR 光模組和跳線。工單完成後，確認它實際落在哪裡，在 {dev} {iface} 插入光模組並跳接到那個配線架埠。埠隔天早上開通。",
  "hint.ix-rs": `在 {dev} 上，用一個 .network 檔把 {v4} 和 {v6} 設在 {iface}。在 bird.conf 中加入兩個匯入過濾器（IPv4、IPv6），拒絕預設路由、我們自己的前綴（{prefix4}、{prefix6}）以及長於 /24 或 /48 的前綴，其餘接受。接著建四個 BGP 會話：rs1 與 rs2，AS{rsAsn}，每台每個位址族各一個，用這兩個過濾器匯入、用 announce 過濾器匯出。"birdc show protocols" 應顯示四個都是 Established。`,
  "hint.ix-bilateral": `在 {site} 開啟 會員，向至少 {target} 個會員申請 peering：開放型會員會在兩個工作日內接受。{selective} 屬選擇型，在我們規模變大之前可能會婉拒。每封接受信都附有會員的位址：在 {dev} 上為每個位址族各加一個會話，使用 IX 匯入過濾器。`,
  "hint.ix-bilateral.selective": "{member}，選擇型：可能婉拒",
  "hint.ix-localpref": `在 {dev} 上執行 "birdc show route for {prefix} all"，會看到會員的前綴出現兩次：一條來自交換中心，一條來自 transit，帶著 {upstream} 的 local-pref 200。local-pref 高者勝出，所以請在兩個 IX 匯入過濾器裡把 bgp_local_pref 設到 200 以上（例如 300），再執行 "birdc configure"。`,
  "hint.ix-share": `不用設定，只要觀察：監控中 {dev} {iface} 顯示在 transit 鏈路旁邊，占比依每條鏈路較忙的方向計算。若一直偏低，就在 {site} 找出流量仍走 transit 的會員，向他們申請 peering。`,
  "hint.ix-share.row": "  {member}：{status}",
  "hint.ix-share.rs": "經由 route server",
  "hint.ix-share.bilateral": "雙邊會話",
  "hint.ix-share.pending": "申請處理中",
  "hint.ix-share.restrictive": "走 transit：限制型，不做 peering",
  "hint.ix-share.declined": "走 transit：已婉拒，要求 {min} Mbps",
  "hint.ix-share.ask": "走 transit：去申請 peering",
  "hint.snippet.ix-apply": `瀏覽器：{site} → 埠
  路由器  {dev}
  埠      {iface}
  速率    {speed}
  → 申請`,
  "hint.snippet.ix-patch": `產品目錄，{dc}：
  1 × SFP+-10G-LR
  1 × 跳線 SMF 3 m

DCIM：
  {panel} 埠 {port}：把 {xc} 送到這裡
  光模組 SFP+-10G-LR 插入 {dev} {iface}
  跳線 {dev} {iface} → {panel} 埠 {port}（或 {xc} 實際落地的埠）`,
  "hint.snippet.ix-rs": `# {dev}：/etc/systemd/network/50-{iface}.network
{network}

# {dev}：加入 /etc/bird/bird.conf
{bird}`,
  "hint.snippet.ix-bilateral": `瀏覽器：{site} → 會員 → 申請 peering
{members, lines}

# {dev}：每個會員接受後，加入 /etc/bird/bird.conf
{sessions}`,
  "hint.snippet.ix-localpref": `# {dev}：在 /etc/bird/bird.conf 中替換 IX 過濾器
{filters}

birdc show route for {prefix} all`,
  "hint.snippet.ix-share": `監控：{dev} {iface}

{rows, lines}`,
  "cast.role.peeringCoordinator": "Peering 協調人",
};
