import type { Messages } from "../en.ts";

/** Open-play mail. */
export const openPlayMail: Partial<Messages> = {
  "mail.renewed.subject": "已續約：{contract} 至第 {end} 天",
  "mail.renewed.body": `謝謝，很高興能再合作 {months} 個月。

{name}`,
  "mail.supplierRenewed.subject": "合約 {contract} 已續約至第 {end} 天",
  "mail.supplierRenewed.body": `您的 transit 合約 {contract} 將以相同條件自動續約 {months} 個月。

{name}`,
  "mail.renewal.subject": "{contract} 續約",
  "mail.renewal.body": `我們的合約 {contract} 將於第 {end} 天到期。我們希望以相同條件再續約 {months} 個月。

{name}`,
  "mail.goodbye.subject": "再見：{contract} 已結束",
  "mail.goodbye.body": `我們的合約到期未續約，因此已轉到其他供應商，並關閉了我方的鏈路。

{name}`,
  "mail.supplierMaintenance.subject": "您的 transit 埠計畫性維護，第 {day} 天",
  "mail.supplierMaintenance.body": `您好：

我們將於第 {day} 天升級您 transit 埠背後的線路卡，該埠當天將中斷。
請確認您的流量可以切換到其他上游。

Upstream {label} NOC`,
  "mail.peering.subject": "{name} 的 peering 請求",
  "mail.peering.body": `您好：

{name} 已加入 City1 IX（網際網路交換中心），希望與 {company} 建立 peering（對等互連）。我們採開放 peering 政策，
也已接入 route server。詳細資料請見 IX 入口網站。

{name} Peering`,
  "mail.pduMaintenance.subject": "計畫性維護：PDU 供電路 {feed}，第 {day} 天",
  "mail.pduMaintenance.body": `您好：

第 {day} 天我們將檢修 {racks, list} 的 {feed} 供電路 PDU，供電路 {feed} 將全天斷電。
只接供電路 {feed} 的設備將會斷電。

City1 Datacenter NOC`,
  "mail.rirAnnual.subject": "年度會費與註冊資料檢查",
  "mail.rirAnnual.body": `您的年度會費 {fee, money} 已扣款。

請確認您的 route object 與 ROA 和實際宣告的內容一致。{n, plural, =0 {每個分配都已有 ROA。} other {以下分配沒有 ROA：{without}。}}

RIR Hostmaster`,
  "mail.leak.subject": "我們的 {prefix} 經由 AS{playerAsn} 遭到劫持",
  "mail.leak.body": `您好：

我們的客戶回報，從貴方網路送往 {prefix} 的流量始終到不了我們這裡。貴方路由器把流量送到了
AS{asn}（{name}），對方向貴方宣告了我們的 prefix。請過濾貴方客戶的宣告：只接受登記在他們名下的 prefix。

此事已登記為針對 AS{playerAsn} 的資安事件。

Upstream {label} NOC`,
  "mail.leakFixed.subject": "我們誤宣告了 {prefix}",
  "mail.leakFixed.body": `抱歉：我們路由器設定中的一個筆誤宣告了不屬於我們的 {prefix}。現已修正。

{name}`,
};
