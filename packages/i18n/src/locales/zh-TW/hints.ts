import type { Messages } from "../en.ts";

/** Guided-mode hints, level 1, and the instructions around level-3 snippets. Configuration stays as it is. */
export const hints: Partial<Messages> = {
  "hint.upstream-a": `r1 上分兩部分：先位址，再 BGP。把 Upstream A 郵件中的 "You" 位址寫進 {iface} 的 .network 檔，執行 "networkctl reload"。接著在 bird.conf 裡宣告我們的兩個 prefix（靜態 blackhole 路由加上 export filter），並為每個位址族各加一個 BGP 會話，指向 "Us" 位址、AS{asn}。用 "birdc configure" 套用，觀察 "birdc show protocols" 直到兩個都顯示 Established。`,
  "hint.traceroute": `不需要設定：登入 r1，對郵件中的位址執行 traceroute。如果停在第一跳，檢查 "birdc show route for {target}" — 路由應該來自 upstream_a。`,
  "hint.prefer-b": `和 Upstream A 一樣，在 {iface} 上：一個寫有 B 位址的 .network 檔，再加兩個 BGP 會話。要優先走 B，就在 B 的 import filter 中把 bgp_local_pref 設得比預設的 100 高；local-pref 最高者勝出。用 "birdc show route for {probe} all" 檢查。`,
  "hint.r2-order": "先下單，再等到貨郵件（3 個工作日；按 End day）。在 DCIM 中把 r2 從庫存拖進 Rack 2，點選每個 PSU 分別選擇供電路 A 和供電路 B，點選 r1 eth3、r2 eth3 和 r2 eth2 插入 LR optic，然後拖曳線纜 r1 eth3 → p1、p1 → p2（相同埠號）以及 p2 → r2 eth3。",
  "hint.r2-core": `r2 上：一個 loopback 的 .network 檔和 eth3 的位址；r1 上是 eth3 的另一端。接著在兩台路由器上透過 eth3 跑 OSPF（loopback 設為 stub 介面），讓彼此學到對方的 loopback，並在兩個 loopback 之間建立 iBGP 會話，設定 "source address" 與 "next hop self"。r2 需要自己的 router id。在兩台上檢查 "birdc show ospf neighbors"（Full）和 "birdc show protocols"（ibgp Established）。`,
  "hint.move-b": "等遠端協助郵件到了，再到 DCIM 把 p2 port 1 跳到 r2 eth2。把 {iface} 的 .network 檔和 upstream_b 會話從 r1 搬到 r2（在 r1 上用 ActivationPolicy=down 關閉 eth2）。如果 Monitor 顯示 r2 eth2 有 LOS，連線表會告訴你 cross-connect 實際接到了哪裡：在 DCIM 下單修正。",
  "hint.maintenance": "不需要輸入指令：在維護日之前，確認每台路由器一個 PSU 接供電路 A、另一個接供電路 B。DCIM 的機櫃視圖會顯示每個 PSU 的供電路；Monitor 會對只接單一供電路的設備發出告警。",
  "hint.m3-quote": "在 Mail 中打開該詢價的報價表單。從符合其規模的市場價格附近開始，commit 價格要高於我們的 transit 成本；交付時間不超過客戶要求會有幫助。如果對方還價，通常接受就好。",
  "hint.m3-deliver": "從合約郵件寄出 LOA，在 DCIM 中把 cross-connect 訂到 p1 的空埠，然後在 r1 eth4 插入 LR optic 並跳線到該埠。客戶寄來資料後：在 RIR 入口網站把 AS{asn} 加入我們的 as-set，把我方鏈路位址設在 r1 eth4，並為每個位址族加一個只匯入客戶 prefix 的 BGP 會話。把這些 prefix 加入宣告用的 filter，讓上游收到。",
  "hint.m3-visible": `上游需要兩件事：我們的 as-set 裡有 AS{asn}（他們的過濾器依此建立），以及 r1 向他們匯出 {prefix4} 和 {prefix6}。在 r1 上執行 "birdc show route export upstream_a" 會列出我們送出的路由。`,

  "hint.theCustomer": "客戶",
  "hint.snippet.prefer-b": `{network}

# 加入 /etc/bird/bird.conf，保留 upstream_a 和 upstream_a6
{sessions}`,
  "hint.snippet.r2-order": `Catalogue，City1 資料中心：
  1 × r-small
  3 × SFP+-10G-LR
  4 × 跳線 SMF 3 m

DCIM：
  將 r2（r-small）安裝在 rack2 任一空的 U
  r2 PSU 1 → 供電路 A，PSU 2 → 供電路 B
  在 r1 eth3、r2 eth3、r2 eth2 插入 SFP+-10G-LR optic
  接線 r1 eth3 → p1 port 12
  接線 p1 port 12 → p2 port 12
  接線 p2 port 12 → r2 eth3`,
  "hint.snippet.r2-core": `{r1net}

# r1：加入 /etc/bird/bird.conf
{r1core}

{r2files}

# r2：/etc/bird/bird.conf
{r2bird}`,
  "hint.snippet.move-b": `DCIM：接線 p2 port 1 → r2 eth2

{r1net}

# r1：從 /etc/bird/bird.conf 移除 upstream_b 和 upstream_b6

# r2：/etc/systemd/network/20-eth2.network
{r2net}

# r2：加入 /etc/bird/bird.conf
{sessions}`,
  "hint.snippet.maintenance": `DCIM，Rack 1 和 Rack 2，r1 與 r2：
  PSU 1 → 供電路 A
  PSU 2 → 供電路 B`,
  "hint.snippet.m3-quote": `{name} 的報價表單：
  埠速率        1000 Mbps
  Commit        200 Mbps
  Commit 單價   每 Mbps $6.00
  Burst 單價    每 Mbps $7.50
  合約期        12 個月
  交付          15 個工作日`,
  "hint.snippet.m3-deliver": `RIR 入口網站：as-set {asSet} members += AS{asn}

{net}

# r1：在 /etc/bird/bird.conf 中替換宣告用的 filter
{filter}

# r1：加入 /etc/bird/bird.conf
{sessions}`,
  "hint.snippet.m3-visible": `RIR 入口網站：as-set {asSet} members += AS{asn}

# r1（Upstream B 則是 r2）：/etc/bird/bird.conf
{filter}`,
};
