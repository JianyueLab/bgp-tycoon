import type { city as en } from "../en/city.ts";

/** M6 Task 3（第二座城市）：远程数据中心、当地上游、长途运营商、运营商门户和骨干地图。 */
export const city: { readonly [K in keyof typeof en]: string } = {
  "mail.city.dc.subject": "欢迎入驻 {dc}：您的空间已就绪",
  "mail.city.dc.body": `您好：

欢迎入驻 {city} 的 {dc}。{company} 的机柜 {racks, list} 已安装完毕，配有 A、B 两路供电，
机柜内的配线架 {panels, list} 也已就绪。

本站没有客户方驻场人员，所有物理作业都由我们的技术人员以远程协助（remote hands）工单完成：
设备上架、光模块（optic）、跳线、供电和 cross-connect（交叉连接）。每张工单收费 {fee, money}，
1 到 2 个工作日内完成。设备请发往数据中心 {site}，到货后计入您在本站的库存。`,
  "mail.city.upstream.body": `您好：

您在 {dc} 的 {upstream} transit（上游互联网接入）端口已就绪：cross-connect {xc} 已交付到
您的配线架 {panel} 端口 {port}。把它跳线到那里的一台路由器，端口即会起来。BGP 参数如下：

            IPv4               IPv6
  链路网段  {link4} {link6}
  您方      {you4} {you6}
  我方      {us4} {us6}

  我方 AS：  AS{asn}
  您方 AS：  AS{playerAsn}

请为每个地址族各建立一个 BGP 会话。我们接受您发来的 {prefix4} 和 {prefix6}，并向您发送
full table（完整路由表）。端口起来后开始计费。`,

  "mail.circuit.order.subject": "订单确认：{circuit} {speed} {a} – {b}",
  "mail.circuit.order.body": `您好：

感谢您向 {carrier} 下单。

  电路编号       {circuit}
  业务           {speed} 波长
  A 端           {a}
  B 端           {b}
  路由长度       {km} km
  预计往返时延   {rtt} ms
  可交付日期     第 {due} 天
  费用           开通费 {setup, money}（今日开票），每月 {monthly, money}，合同 {months} 个月

两端的数据中心均已收到我们的 LOA-CFA（授权书及接入点分配），详情另函发送。交付时我们会附上测试结果。`,
  "mail.circuit.loa.subject": "LOA-CFA {circuit} {end} 端：{dc}",
  "mail.circuit.loa.body": `您好：

{dc} 已授权 {carrier} 将电路 {circuit}（{end} 端）交付给 {company}：

  Cross-connect  {xc}
  分界点         配线架 {panel} 端口 {port}

该 cross-connect 现已就位，在第 {due} 天交付之前不会有光。请用插有匹配光模块的路由器端口
跳线到 {panel} 端口 {port}。`,
  "mail.circuit.live.subject": "{circuit} 已交付：投入使用",
  "mail.circuit.live.body": `您好：

{a} 与 {b} 之间的电路 {circuit}（{speed}）自今日起投入使用，并已开始计费。

测试结果：往返时延 {rtt} ms，损耗在规格范围内。

  A 端  {xcA}，配线架 {panelA} 端口 {portA}
  B 端  {xcB}，配线架 {panelB} 端口 {portB}`,

  "ledger.circuitSetup": "电路开通费 {circuit}，{carrier}",

  "error.carrier.noCity": "还没有可以连接的第二个数据中心",
  "error.carrier.route": "我们还没有通往您那个数据中心的路由",
  "error.carrier.unknown": "{carrier} 不是运营商",
  "error.carrier.speed": "{speed} 不是可选的电路速率",
  "error.carrier.noPort": "{dc} 没有可供 cross-connect 使用的空闲配线架端口",

  "browser.carrierBookmark": "{name}：长途电路",
  "carrier.tagline": "长途波长业务",
  "carrier.order": "下单",
  "carrier.circuits": "电路",
  "carrier.route": "路由",
  "carrier.routeRow": "{a} – {b}，相距 {km} km",
  "carrier.quoteLabel": "{name} 价目表：{a} – {b}",
  "carrier.speed": "速率",
  "carrier.handoff": "交付接口",
  "carrier.routeKm": "路由长度",
  "carrier.rtt": "往返时延",
  "carrier.setup": "开通费",
  "carrier.monthly": "月费",
  "carrier.lead": "交付周期",
  "carrier.term": "合同期",
  "carrier.kmRow": "{km} km",
  "carrier.rttRow": "{ms} ms",
  "carrier.leadRow": "{days} 个工作日",
  "carrier.termRow": "{months} 个月",
  "carrier.orderButton": "订购 {speed}",
  "carrier.ordered": "已订购 {circuit}：第 {day} 天可交付。",
  "carrier.orderNote": "订单会以邮件确认，并为两端各附一份 LOA。电路以 cross-connect 的形式交付到两个数据中心各自的配线架上。",
  "carrier.circuitsLabel": "在 {name} 的电路",
  "carrier.noCircuits": "还没有电路。",
  "carrier.circuit": "电路",
  "carrier.status": "状态",
  "carrier.ends": "Cross-connect",
  "carrier.status.ordered": "已订购，第 {day} 天交付",
  "carrier.status.inService": "自第 {day} 天起使用中",
  "carrier.status.cut": "中断：光缆被切断",
  "carrier.endRow": "{dc}：{xc}，配线架 {panel} 端口 {port}",

  "mapApp.backbone": "骨干网",
  "mapApp.backboneMap": "骨干网地图",
  "mapApp.cityPick": "城市",
  "mapApp.cityKm": "{name}，{km} km",
  "mapApp.longHaul": "{circuit}（{carrier}）：{km} km，往返 {rtt} ms",
  "mapApp.noLongHaul": "两座城市之间还没有长途电路：请在浏览器里向运营商订购。",
};
