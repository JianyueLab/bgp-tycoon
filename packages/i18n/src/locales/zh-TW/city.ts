import type { city as en } from "../en/city.ts";

/** M6 Task 3（第二座城市）：遠端資料中心、當地上游、長途電信業者、業者入口網站與骨幹地圖。 */
export const city: { readonly [K in keyof typeof en]: string } = {
  "mail.city.dc.subject": "歡迎進駐 {dc}：您的空間已備妥",
  "mail.city.dc.body": `您好：

歡迎進駐 {city} 的 {dc}。{company} 的機櫃 {racks, list} 已安裝完成，配有 A、B 兩路供電，
機櫃內的配線架 {panels, list} 也已備妥。

本站沒有客戶方駐點人員，所有實體作業都由我們的技術人員以遠端協助（remote hands）工單完成：
設備上架、光模組（optic）、跳線、供電與 cross-connect（交叉連接）。每張工單收費 {fee, money}，
1 到 2 個工作日內完成。設備請寄往資料中心 {site}，到貨後列入您在本站的庫存。`,
  "mail.city.upstream.body": `您好：

您在 {dc} 的 {upstream} transit（上游網際網路接入）埠已備妥：cross-connect {xc} 已交付到
您的配線架 {panel} 埠 {port}。將它跳線到該處的一台路由器，埠就會起來。BGP 資料如下：

            IPv4               IPv6
  Link net  {link4} {link6}
  You       {you4} {you6}
  Us        {us4} {us6}

  Our AS:   AS{asn}
  Your AS:  AS{playerAsn}

請每個位址族各建立一個 BGP 會話。我們接受您宣告的 {prefix4} 與 {prefix6}，並向您傳送 full table。
埠起來後開始計費。`,

  "mail.circuit.order.subject": "訂單確認：{circuit} {speed} {a} – {b}",
  "mail.circuit.order.body": `您好：

感謝您向 {carrier} 訂購。

  電路編號       {circuit}
  服務           {speed} 波長
  A 端           {a}
  B 端           {b}
  路由長度       {km} km
  預估往返延遲   {rtt} ms
  可交付日期     第 {due} 天
  費用           開通費 {setup, money}（今日開立），每月 {monthly, money}，合約 {months} 個月

兩端的資料中心皆已收到我們的 LOA-CFA（授權書及接入點指配），詳情另函寄送。交付時會附上測試結果。`,
  "mail.circuit.loa.subject": "LOA-CFA {circuit} {end} 端：{dc}",
  "mail.circuit.loa.body": `您好：

{dc} 已授權 {carrier} 將電路 {circuit}（{end} 端）交付給 {company}：

  Cross-connect  {xc}
  分界點         配線架 {panel} 埠 {port}

該 cross-connect 現已就位，在第 {due} 天交付之前不會有光。請用插有相符光模組的路由器埠
跳線到 {panel} 埠 {port}。`,
  "mail.circuit.live.subject": "{circuit} 已交付：啟用中",
  "mail.circuit.live.body": `您好：

{a} 與 {b} 之間的電路 {circuit}（{speed}）自今日起啟用，並已開始計費。

測試結果：往返延遲 {rtt} ms，損耗在規格範圍內。

  A 端  {xcA}，配線架 {panelA} 埠 {portA}
  B 端  {xcB}，配線架 {panelB} 埠 {portB}`,

  "ledger.circuitSetup": "電路開通費 {circuit}，{carrier}",

  "error.carrier.noCity": "還沒有可以連接的第二個資料中心",
  "error.carrier.route": "我們還沒有通往您那個資料中心的路由",
  "error.carrier.unknown": "{carrier} 不是電信業者",
  "error.carrier.speed": "{speed} 不是可選的電路速率",
  "error.carrier.noPort": "{dc} 沒有可供 cross-connect 使用的空閒配線架埠",

  "browser.carrierBookmark": "{name}：長途電路",
  "carrier.tagline": "長途波長服務",
  "carrier.order": "訂購",
  "carrier.circuits": "電路",
  "carrier.route": "路由",
  "carrier.routeRow": "{a} – {b}，相距 {km} km",
  "carrier.quoteLabel": "{name} 價目表：{a} – {b}",
  "carrier.speed": "速率",
  "carrier.handoff": "交付介面",
  "carrier.routeKm": "路由長度",
  "carrier.rtt": "往返延遲",
  "carrier.setup": "開通費",
  "carrier.monthly": "月費",
  "carrier.lead": "交付期",
  "carrier.term": "合約期",
  "carrier.kmRow": "{km} km",
  "carrier.rttRow": "{ms} ms",
  "carrier.leadRow": "{days} 個工作日",
  "carrier.termRow": "{months} 個月",
  "carrier.orderButton": "訂購 {speed}",
  "carrier.ordered": "已訂購 {circuit}：第 {day} 天可交付。",
  "carrier.orderNote": "訂單會以郵件確認，並為兩端各附一份 LOA。電路以 cross-connect 的形式交付到兩個資料中心各自的配線架上。",
  "carrier.circuitsLabel": "在 {name} 的電路",
  "carrier.noCircuits": "還沒有電路。",
  "carrier.circuit": "電路",
  "carrier.status": "狀態",
  "carrier.ends": "Cross-connect",
  "carrier.status.ordered": "已訂購，第 {day} 天交付",
  "carrier.status.inService": "自第 {day} 天起啟用",
  "carrier.status.cut": "中斷：光纜被切斷",
  "carrier.endRow": "{dc}：{xc}，配線架 {panel} 埠 {port}",

  "mapApp.backbone": "骨幹網",
  "mapApp.backboneMap": "骨幹網地圖",
  "mapApp.cityPick": "城市",
  "mapApp.cityKm": "{name}，{km} km",
  "mapApp.longHaul": "{circuit}（{carrier}）：{km} km，往返 {rtt} ms",
  "mapApp.noLongHaul": "兩座城市之間還沒有長途電路：請在瀏覽器向電信業者訂購。",
};
