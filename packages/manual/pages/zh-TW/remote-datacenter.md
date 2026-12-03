---
title: 遠端資料中心
section: Datacenter
order: 5
topics: remote-datacenter, second-city
---
遊戲後期，公司會進入第二座城市：另一座城市裡的一個資料中心，離總部幾百公里，有自己的 transit（上游網際網路接入）上游和自己的客戶。你在那裡沒有員工，所有實體作業都是[遠端協助](remote-hands.md)工單。

## 你會得到什麼 {#what-you-get}

資料中心的歡迎郵件會列出你的兩個機櫃（都有 A、B 兩路供電）和每個機櫃裡的一個配線架。在 [DCIM](app-dcim.md) 頂端選擇資料中心：遠端的會有標示。第二座城市的上游會寄來 BGP 資料，並把它的埠以 cross-connect（交叉連接）交付到第一個配線架的埠 1，等你跳線。埠起來後開始計費。

第二座城市的客戶和其他客戶一樣以詢價的形式出現。他們的線路落在遠端資料中心，所以他們的 cross-connect 和跳線也是遠端協助作業。

## 規劃作業 {#planning-the-work}

設備要寄往遠端站點：在[產品目錄](app-catalogue.md)裡把目的地選為那個資料中心。和總部一樣，3 個工作日到貨。

工單針對的是已經上架的設備，所以分兩輪進行：

1. 先安裝路由器，等完成郵件。
2. 再一次下其餘工單：兩個 PSU、光模組（optic），以及到上游配線架埠和到長途電路配線架埠的跳線。

每張工單收費 $150，需要 1 到 2 個工作日。大約十張裡有一張會出錯，而完成郵件照樣說已完成。設定任何東西之前都要逐一檢查：路由器上的 `ip link`、DCIM 的連線表，以及[監控](app-monitor.md)裡的接收功率。請參閱[失誤](remote-hands.md#mistakes)。

## 連接兩座城市 {#connecting-the-cities}

第二座城市的路由器透過長途電路連回總部，電路在[瀏覽器](app-browser.md)裡向電信業者訂購，請參閱[長途電路](carrier-portal.md)。電路啟用並在兩端都跳好線後，它就是你兩台路由器之間的一條普通鏈路。在上面執行 OSPF 傳遞 loopback，並在 loopback 之間執行 iBGP，和總部的兩台路由器之間一樣；請參閱 [OSPF](ospf.md) 和 [iBGP](ibgp.md)。

```bird
protocol ospf v2 backbone {
  area 0 {
    interface "eth4" { cost 100; };
    interface "lo" { stub; };
  };
}
```

給長途介面設定比城市內鏈路更高的 OSPF cost，這樣只要有不出城的路徑，就會優先走它。

## 延遲 {#latency}

光在光纖裡每毫秒大約走 200 km，而光纖路由總比直線距離長。路由長度 550 km 的電路會讓每次往返增加約 5.5 ms：跨越它的 `ping` 和 `traceroute` 都看得到。從第二座城市的上游到總部伺服器的流量要經過這條電路，從總部到第二座城市客戶的流量也一樣。流量在哪裡進出你的網路，決定了電路要承載多少流量。
