---
title: 演練 - 應對劫持
section: Business
order: 6
topics: tutorial-incident, hijack-response, post-incident-review
---
遲早會有人在沒有權利的情況下宣告你或你客戶的位址空間。本演練跟隨第 5 章：一個客戶前綴的劫持和一次 route leak（路由洩漏）同時經由同一個不謹慎的上游到來。我們確認發生了什麼，簽發 ROA（授權哪個 AS 可以發起某前綴的簽章），開啟路由起源驗證，讓上游修好它的過濾，加上 import limit，最後寫事後檢討。範例使用 AS207257、上游 BIT（AS25834）和客戶 Brightlane Hosting（AS197678，`198.19.1.0/24`）；請使用你自己郵件裡的名稱、位址和時間。概念請參閱 [RPKI](rpki.md) 和 [路由洩漏](leaks.md)。

## 1. 確認劫持 {#1-confirm-the-hijack}

不要猜，看路由器實際在做什麼。向客戶的某個位址做 traceroute，然後問 BIRD 它用的是哪條路由：

```text
root@br1:~# traceroute 198.19.1.1
traceroute to 198.19.1.1 (198.19.1.1), 30 hops max, 60 byte packets
 1  212.103.28.48 (212.103.28.48)  0.969 ms  0.957 ms  0.985 ms
 2  212.103.254.1 (212.103.254.1)  5.993 ms  6.100 ms  6.237 ms
 3  212.103.254.5 (212.103.254.5)  11.246 ms  11.224 ms  11.279 ms
 4  * * *
root@br1:~# birdc show route for 198.19.1.1 all
BIRD 2.15 ready.
Table master4:
198.19.1.0/25        unicast [bit 00:00:00] * (100) [AS146614?]
	via 212.103.28.48 on eth1
	Type: BGP univ
	BGP.origin: Incomplete
	BGP.as_path: 25834 146614
	BGP.next_hop: 212.103.28.48
	BGP.local_pref: 100
```

送往客戶的流量沒有到客戶那裡，而是從 BIT 出去，並在那裡消失。勝出的路由是 `198.19.1.0/25`，比客戶的 `/24` 更具體，由 AS146614 發起：這是劫持。最長匹配勝過任何 BGP 優先順序，所以 local-pref 幫不上忙。`birdc show protocols all bit` 顯示另一個症狀：從 BIT 匯入的路由比平常多得多，路徑經過一個夾在 BIT 和你另一個上游之間的網路。這就是洩漏。

## 2. 為每個前綴建立 ROA {#2-roas-for-every-prefix}

只有當 ROA 說明了誰可以發起某個前綴時，路由器才能丟棄劫持。在 RIR 入口網站（[瀏覽器](app-browser.md)）的 **ROA** 分頁，為你宣告的每個前綴各建立一個：

|前綴|max length|起源|
|---|---|---|
|`185.232.112.0/24`|24|AS207257|
|`2a0e:b7c0:100::/48`|48|AS207257|
|`198.19.1.0/24`|24|AS197678|
|`2a0e:46c0:c001::/48`|48|AS197678|

客戶的位址空間與服務商無關（PI），但你是它的贊助 LIR：由你以客戶的 AS 為起源簽發它的 ROA，入口網站裡以該客戶為維護者列出。max length 要等於前綴長度：如果 `198.19.1.0/24` 的 ROA 允許到 `/25`，劫持者只要偽造客戶的 AS，它的 `/25` 就會立刻變成 valid。起源寫錯更糟：你的上游會立即丟棄該前綴。

RPKI 快取在隔天早上發布 ROA。

## 3. RPKI 與 ROV {#3-rpki-and-rov}

路由起源驗證（ROV）是指：每條經 eBGP 進來的路由都與 ROA 比對，invalid 的路由被拒絕。每個上游都運行一個公開的 RPKI 快取，CTO 的郵件裡列出了它們。給每台路由器設定它自己上游的快取：位於另一台路由器後面的快取看到的來源位址是你的內部鏈路位址，無法回應。然後在每個 eBGP 會話上做驗證，上游、客戶和對等方都一樣：

```bird
roa4 table r4;
roa6 table r6;

protocol rpki rpki_bit {
  roa4 { table r4; };
  roa6 { table r6; };
  remote 212.103.174.10 port 3323;
  retry keep 90;
  refresh keep 900;
  expire keep 7200;
}

filter announce { if source = RTS_STATIC then accept; if net ~ [ 198.19.1.0/24 ] then accept; reject; }

protocol bgp bit {
  local as 207257;
  neighbor 212.103.28.48 as 25834;
  ipv4 { import where roa_check(r4, net, bgp_path.last) != ROA_INVALID; export filter announce; };
}

protocol bgp cust_brightlane {
  local as 207257;
  neighbor 10.255.1.1 as 197678;
  ipv4 { import where roa_check(r4, net, bgp_path.last) != ROA_INVALID && (net ~ [ 198.19.1.0/24 ]); export all; };
}
```

既有的 import 過濾器把檢查作為第一條敘述：`if roa_check(r4, net, bgp_path.last) = ROA_INVALID then reject;`（IPv6 通道裡用 `r6`）。`birdc show protocols` 顯示快取為 `up` 和 `Established`；客戶的 ROA 發布後，劫持路由就不在路由表裡，而出現在 `birdc show route filtered` 中。沒有人簽發 ROA 的路由是 unknown，照樣通過。vendor-x 路由器請參閱 [vendor-x 路由驗證](vx-rpki.md)。細節見 [BIRD 中的 RPKI](bird-rpki.md)。

## 4. 向上游提交工單 {#4-tickets-with-the-upstream}

你的路由器現在安全了，但上游仍在接受它客戶的劫持路由，並傳給網際網路的其餘部分。只有上游能修好這一點。在 [工單](app-tickets.md) 的 **供應商工單** 中，向它的 NOC 提交工單：誰宣告了什麼，從什麼時候開始，為什麼是錯的（RPKI invalid），以及你希望他們做什麼（過濾該客戶的會話）。上游一次只處理你的一張工單：等它答覆第一張之後，再把洩漏作為第二張提交。如果工單涉及的並不是他們的故障，會收費，所以先確認。

兩個問題都修好後，上游會寄來一份故障原因報告（RFO），寫明每個問題的開始和結束時間：留著它寫檢討。

## 5. import limit {#5-import-limits}

洩漏的網路對你的上游做的事，你的某個客戶或對等方也可能對你做。import limit 會在一個會話突然送來遠多於應有數量的路由時把它停下。給每個客戶和對等通道都加上：高於該會話現在送出的數量，低於 full table，動作是 block、restart 或 disable 會話。不要給上游加：上游送來的就是 full table。

```bird unsupported
protocol bgp cust_brightlane {
  local as 207257;
  neighbor 10.255.1.1 as 197678;
  ipv4 { import where net ~ [ 198.19.1.0/24 ]; export all; import limit 10 action block; };
}
```

在路由器支援 import limit 之前，第 5 章會跳過這一步。

## 選擇性：用更具體的前綴對抗 {#optional-compete-with-the-more-specifics}

在 ROA 到達快取之前，你可以自己宣告同樣的更具體前綴，指向客戶。你的路由器會優先使用自己的路由，同時收到兩者的網路也有了選擇：

```bird
protocol static compete4 {
  ipv4;
  route 198.19.1.0/25 via 10.255.1.1;
  route 198.19.1.128/25 via 10.255.1.1;
}
```

這是應急措施。你的上游可能會丟棄這些宣告（你的 IRR 和 ROA 資料不涵蓋它們），而且劫持修好後你必須撤回：刪除該 protocol 並執行 `birdc configure`。只要它們還在外面，CTO 就不會關閉事件。

## 6. 事後檢討 {#6-the-post-incident-review}

RFO 到達後，CTO 會要求寫檢討：郵件下方的一個表單，分四部分。

- **原因**：只勾選真正的原因。
- **時間線**：劫持和洩漏開始與結束的日期和時間，取自 RFO。日期正確且相差半小時以內算滿分。
- **我們做了什麼**：只選你真正做過的。聲稱做了跳過的步驟，與漏寫做過的步驟扣分一樣多。
- **我們要改什麼**：能預防它或更早發現它的措施。削弱驗證的想法會扣分。

CTO 當即評級（A 到 D），財務負責人補充事件的代價。好的檢討會提升你在客戶中的聲譽，差的會損害聲譽。
