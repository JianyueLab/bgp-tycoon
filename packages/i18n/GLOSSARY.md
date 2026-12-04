# Translation glossary

Binding for every catalogue (`src/locales/*.ts`) and every manual page (`packages/manual/pages/<locale>/`).

## Never translated

Keep these exactly as in English, in every locale, in running text as well as in headings:

- Protocols and routing: BGP, iBGP, eBGP, OSPF, IPv4, IPv6, ASN, AS (as in `AS64500`), as-set, prefix length
  notation (`/24`), next hop, local-pref, `bgp_local_pref`, MED, community, blackhole community, route server,
  full table, default route, hot potato, cold potato, dual-homed, local-as, route reflector `cluster`.
- Business-of-networking terms: transit, peering, IX, commit, burst, 95th (percentile billing), cross-connect, LOA,
  meet-me room, SLA.
- Registries and security: RIR, ROA, IRR, RPKI, route object, max length.
- Hardware and units: SFP+, LR, SR, PSU, PDU, U (rack unit), Mbps, Gbps, dBm, W, MTU, LOS.
- Product and app names: BGP Tycoon, DCIM, OKR, P&L, BIRD, `birdc`, `networkctl`, vendor-x, vx-edge, Terminal
  commands and their flags.
- Everything inside code blocks, inline `code`, quoted commands (`"birdc configure"`), config snippets, file paths,
  hostnames, interface names (`eth3`, `xe-0/0/0`), mail addresses, company and person names.

The first time one of the terms above appears in a page or a mail, gloss it once in the target language in brackets,
e.g. zh-CN `transit（上游互联网接入）`, ja `transit（インターネット接続の仕入れ）`. Later uses stay bare.

## Fixed renderings

Use exactly these for common words; do not alternate synonyms. A term marked † is glossed once with the English
word in brackets on its first use in each manual page or mail, e.g. zh-CN `光模块（optic）`; UI labels stay unglossed.

| English | zh-CN | zh-TW | ja |
| --- | --- | --- | --- |
| rack | 机柜 | 機櫃 | ラック |
| datacenter | 数据中心 | 資料中心 | データセンター |
| customer | 客户 | 客戶 | 顧客 |
| enquiry | 询价 | 詢價 | 引き合い |
| optic † | 光模块 | 光模組 | 光モジュール |
| quote | 报价 | 報價 | 見積もり |
| counter-offer | 还价 | 還價 | 対案 |
| contract | 合同 | 合約 | 契約 |
| invoice (we send) | 发票 | 發票 | 請求書 |
| bill (we receive) | 账单 | 帳單 | 支払請求 |
| ticket | 工单 | 工單 | チケット |
| remote hands | 远程协助 | 遠端協助 | リモートハンズ |
| alert | 告警 | 告警 | アラート |
| upstream | 上游 | 上游 | 上流 |
| supplier | 供应商 | 供應商 | 仕入先 |
| router | 路由器 | 路由器 | ルーター |
| link | 链路 | 鏈路 | リンク |
| session (BGP) | 会话 | 會話 | セッション |
| patch panel | 配线架 | 配線架 | パッチパネル |
| patch cable | 跳线 | 跳線 | パッチケーブル |
| feed (power) | 供电路 | 供電路 | 給電系統 |
| maintenance | 维护 | 維護 | メンテナンス |
| outage | 中断 | 中斷 | 障害 |
| reputation | 声誉 | 聲譽 | 評判 |
| cash | 现金 | 現金 | 現金 |
| capital injection | 注资 | 注資 | 資本注入 |
| objective | 目标 | 目標 | 目標 |
| grade | 评级 | 評級 | 評価 |
| working day | 工作日 | 工作日 | 営業日 |
| day (game day) | 第 {day} 天 | 第 {day} 天 | {day} 日目 |
| Manual | 手册 | 手冊 | マニュアル |
| Settings | 设置 | 設定 | 設定 |
| guided mode | 引导模式 | 引導模式 | ガイドモード |
| hint | 提示 | 提示 | ヒント |
| todo (Todo app) | 待办 | 待辦 | ToDo |
| save (noun) | 存档 | 存檔 | セーブ |
| new game | 新游戏 | 新遊戲 | ニューゲーム |
| Start menu / Start button | 开始菜单 / 开始按钮 | 開始選單 / 開始按鈕 | スタートメニュー / スタートボタン |
| taskbar | 任务栏 | 工作列 | タスクバー |
| system tray | 系统托盘 | 系統匣 | タスクトレイ |
| desktop icon | 桌面图标 | 桌面圖示 | デスクトップアイコン |
| submenu | 子菜单 | 子選單 | サブメニュー |
| carrier (long-haul) | 运营商 | 電信業者 | キャリア |
| long-haul circuit | 长途电路 | 長途電路 | 長距離回線 |
| acquisition | 收购 | 收購 | 買収 |
| due diligence | 尽职调查 | 盡職調查 | デューデリジェンス |
| data room | 数据室 | 資料室 | データルーム |
| valuation | 估值 | 估值 | 企業価値 |
| offer (price, to a seller) | 出价 | 出價 | 価格の提示 |
| asking price | 要价 | 開價 | 希望価格 |
| seller | 卖方 | 賣方 | 売り手 |
| bank loan | 贷款 | 貸款 | 融資 |
| interest | 利息 | 利息 | 利息 |
| closing (of a deal) | 交割 | 交割 | クロージング |
| migration (of a network) | 迁移 | 遷移 | 移行 |
| interconnect (between two networks) | 互联 | 互聯 | 相互接続 |
| notice (on a contract) | 解约通知 | 解約通知 | 解約通知 |
| backbone | 骨干网 | 骨幹網 | バックボーン |
| loopback | 环回地址 | 迴環位址 | ループバック |

## Style

- zh-CN and zh-TW: full-width punctuation in running text, half-width around Latin terms and numbers; no space
  between Chinese characters and English terms is required, but keep `AS64500`, `200 Mbps` intact.
- ja: です・ます調 in mail and the manual; UI labels are noun phrases without です.
- Dana (the CTO) writes informally but politely; customers write formally.
- Money is formatted by the formatter (`{amount, money}`): never hardcode `$` or digit grouping in a template.
