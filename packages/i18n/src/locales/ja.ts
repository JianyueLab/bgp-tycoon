import type { Messages } from "./en.ts";
import { businessMail } from "./ja/business-mail.ts";
import { errors } from "./ja/errors.ts";
import { faults, tickets } from "./ja/faults.ts";
import { hints } from "./ja/hints.ts";
import { ledger } from "./ja/ledger.ts";
import { m3Mail } from "./ja/m3-mail.ts";
import { monitor } from "./ja/monitor.ts";
import { okr } from "./ja/okr.ts";
import { openPlayMail } from "./ja/open-play-mail.ts";
import { senders } from "./ja/senders.ts";
import { systemMail } from "./ja/system-mail.ts";
import { uiApps } from "./ja/ui-apps.ts";
import { uiShell } from "./ja/ui-shell.ts";
import { ix } from "./ja/ix.ts";
import { ch4 } from "./ja/ch4.ts";
import { todo } from "./ja/todo.ts";
import { ipam } from "./ja/ipam.ts";
import { calendar } from "./ja/calendar.ts";
import { city } from "./ja/city.ts";
import { ch6 } from "./ja/ch6.ts";
import { sideM6 } from "./ja/side-m6.ts";
import { ch5 } from "./ja/ch5.ts";
import { acq } from "./ja/acq.ts";
import { deal } from "./ja/deal.ts";
import { board } from "./ja/board.ts";
import { ch7 } from "./ja/ch7.ts";

const common = {
  "common.day": "{day} 日目",
  "common.verbatim": "{text}",
};

const settings = {
  "settings.display": "表示",
  "settings.scale": "拡大率",
  "settings.fontSize": "フォントサイズ",
  "settings.px": "px",
  "settings.language": "言語",
  "settings.languageLabel": "言語",
  "settings.game": "ゲーム",
  "settings.confirmEndDay": "一日を終える前に確認する",
};

const manual = {
  "manual.fallback": "このページはまだ翻訳されていないため、英語で表示しています。",
};

/** M1–M2 story mail (game `mail.ts`). */
const storyMail = {
  "mail.welcome.subject": "{company} へようこそ",
  "mail.welcome.body": `ようこそ！

{dc} にある当社最初のルーター {host} の運用をお願いします。当社のリソースは以下のとおりです。

  AS 番号：         AS{asn}
  IPv4 プレフィックス：{prefix4}
  IPv6 プレフィックス：{prefix6}

{upstream}（AS{upAsn}）はすでに {host} の {iface} に配線済みです。リンクアドレスが書かれた開通メールが
受信トレイに届いているはずです。

最初の仕事：{upstream} と IPv4・IPv6 の両方で BGP（経路交換プロトコル）を確立し、当社の 2 つのプレフィックスを広報してください。
ターミナルを開いて "ssh {host}" を実行します。インターフェースの設定は /etc/systemd/network/*.network にあり
（"networkctl reload" で適用）、BGP の設定は /etc/bird/bird.conf にあります（"birdc configure" で適用）。
状況は "birdc show protocols" と "birdc show route" で確認できます。

毎日お金がかかる（ラック、transit（インターネット接続の仕入れ））ので、あまり時間をかけずにいきましょう。

（このゲームに登場する会社・人物・ネットワーク・アドレスはすべて架空のものです。）`,
  "mail.provisioning.subject": "transit ポートの準備ができました（AS{asn}）",
  "mail.provisioning.body": `お世話になっております。

{upstream} の transit（インターネット接続）ポートが、貴社の {iface} で開通しました（cross-connect {xc}）。BGP の情報は以下のとおりです。

            IPv4               IPv6
  Link net  {link4} {link6}
  You       {you4} {you6}
  Us        {us4} {us6}

  弊社 AS：  AS{asn}
  貴社 AS：  AS{playerAsn}

BGP セッションはアドレスファミリーごとに 1 つずつ張ってください。弊社は貴社から {prefix4} と {prefix6} を受け入れ、
full table（全経路）をお送りします。`,
  "mail.tracerouteAsk.subject": "Re: ようこそ — セッションが確立しました",
  "mail.tracerouteAsk.body": `お見事です。{upstream} 側で両方のセッションが Established になり、当社のプレフィックスも受信されています。

次に、そこを経由してインターネットに到達できることを確かめましょう。{host} から

  traceroute {target}

を実行し、最後まで届くことを確認してください。`,
  "mail.tracerouteDone.subject": "Re: ようこそ — インターネットにつながりました",
  "mail.tracerouteDone.body": `traceroute が届きました。当社はインターネットにつながりました！

上流が 1 社だけだと、1 つの故障で障害になります。そこで 2 社目を発注しました。明日 {upstream} が {iface} に
配線し、詳細をメールで送ってきます。`,
  "mail.secondUpstream.subject": "2 社目の上流：{short} を優先する",
  "mail.secondUpstream.body": `{upstream}（AS{asn}）が {iface} に配線されました。アドレスは先方の開通メールに書かれています。

{short} と IPv4・IPv6 の両方でセッションを確立し、{firstShort} もそのまま動かしておいてください。{short} のほうが 1 Mbps あたり安いので、
{short} が生きている間は送信トラフィックを {short} から出したいと考えています。{short} からの経路に {firstShort} からの経路より高い
local preference を設定してください（インポートフィルターで bgp_local_pref を指定）。たとえば {probe} は {short} 経由で出るはずです。`,
  "mail.finished.subject": "Re: 2 社目の上流：{short} を優先する",
  "mail.finished.body": `両方の上流が確立し、送信トラフィックは {short} を優先するようになりました。{short} が落ちても自動的に {firstShort} へ切り替わります。

これで当社のネットワークが自立しました。明日は 2 台目のルーターです。1 台の機器が単一障害点にならないようにします。

ありがとう！`,
  "mail.secondRouter.subject": "2 台目のルーター：{router}",
  "mail.secondRouter.body": `今はまだすべてが 1 台の機器を通っています。同じデータセンターの別ラックに、2 台目のルーター {router} を追加しましょう。

1. カタログから注文します：r-small を 1 台、SFP+-10G-LR の光モジュール（optic。{first}–{router} リンクの両端に 1 個ずつと、
   のちに {upstream} を移す {router} の eth2 用に 1 個）、シングルモードのパッチケーブルを数本。
2. 納品されたら（3 営業日）DCIM を開き、ラック {rack2} に "{router}" として搭載します。PSU の一方を PDU A から、
   もう一方を PDU B から給電し、光モジュールを挿して、パッチパネル（ラック {rack1} の {panel1}、ラック {rack2} の {panel2}）経由で
   {first} eth3 と {router} eth3 を配線してください。

光モジュール、パッチパネル、電源についてはマニュアルにページがあります。`,
  "mail.r2Racked.subject": "Re: 2 台目のルーター：{router}",
  "mail.r2Racked.body": `{router} は搭載済み、二重給電で、{first} とのリンクも点灯しました。次は 2 台のルーターを 1 つのネットワークにします。

- {router} にループバック（{lo4}/32、{lo6}/128）を設定し、{first}–{router} リンクにアドレスを振ります（例：10.0.12.0/31）。
- {first} と {router} の間で eth3 上に OSPF を動かし、ループバックは stub インターフェースにします。
- ループバック間で iBGP（AS{asn}）を張ります。"source address" はローカルのループバックにし、
  互いの上流に到達できるよう "next hop self" を指定します。

ターミナルから "ssh {host}" でログインできます。"birdc show ospf neighbors" と "birdc show protocols" で確認してください。`,
  "mail.moveB.subject": "Re: 2 台目のルーター：{router} — {short} の移設",
  "mail.moveB.body": `OSPF と iBGP が確立しました。最後の仕上げです。{first} が落ちても両方の上流を失わないよう、{upstream} を {router} に収容します。

データセンターに、先方の cross-connect（構内配線）{xc} をラック {rack} のパネル {panel} ポート 1 へ移すよう依頼しました（リモートハンズ、期限 {due} 日目）。
{panel} ポート 1 を {router} eth2 へパッチし、eth2 のアドレスと {short} のセッションを {first} から {router} へ移してください。{short} の優先（local-pref）は
維持し、{first} に向けては next hop self を指定します。{first} からの {probe} が {router} と {short} を経由して出れば完了です。`,
  "mail.maintenanceNotice.subject": "計画メンテナンス：PDU 給電系統 A（{day} 日目）",
  "mail.maintenanceNotice.body": `お世話になっております。

{day} 日目に、ラック {racks, list} の A 系統 PDU を点検します。給電系統 A は終日停止します。
B 系統にも電源がつながっている機器は稼働を続けますが、A 系統のみから給電されている機器は電源が落ちます。`,
  "mail.maintenanceDone.subject": "Re: 計画メンテナンス：PDU 給電系統 A — 完了",
  "mail.maintenanceDone.body": `お世話になっております。

A 系統のメンテナンスが完了し、給電を再開しました。`,
  "mail.m2Finished.hitSubject": "PDU メンテナンスでルーターが停止しました",
  "mail.m2Finished.hitBody": `A 系統のメンテナンスで、{hit, list} が終日オフラインになりました。{n, plural, other {A 系統のみから給電されていたためです。}}
DCIM で PSU を確認し、両方の給電系統を使うようにしてください。次のメンテナンスは何事もなく済むはずです。`,
  "mail.m2Finished.subject": "ルーター 2 台、給電 2 系統、上流 2 社",
  "mail.m2Finished.body": `A 系統のメンテナンスは何の影響もなく終わりました。すべてのルーターが B 系統で稼働し続けました。

2 つのラックに 2 台のルーター、どちらも二重給電で、それぞれに上流があります。お見事です。`,
  "mail.withSignature": `{body}

{signature}`,
};

/** The cast (game `cast.ts`): roles, signatures and team mailboxes. Person and company names stay as they are. */
const cast = {
  "cast.role.ceo": "CEO",
  "cast.role.cto": "CTO",
  "cast.role.finance": "経理責任者",
  "cast.role.sales": "営業部長",
  "cast.role.intern": "ネットワークインターン",
  "cast.role.dcDuty": "当直マネージャー",
  "cast.role.upstreamNoc": "NOC エンジニア",
  "cast.role.upstreamAm": "アカウントマネージャー",
  "cast.role.ixOps": "IX 運用担当",
  "cast.role.hostmaster": "ホストマスター",
  "cast.role.hostingCustomer": "インフラ責任者",
  "cast.role.broadbandCustomer": "運用マネージャー",
  "cast.signature": `{org}
{role}　{name}`,
  "cast.signature.team": "{org} {team}",
  "cast.team.noc": "NOC",
  "cast.team.provisioning": "開通担当",
  "cast.team.billing": "請求担当",
  "cast.team.peering": "Peering 担当",
  "cast.team.orders": "受注担当",
  "cast.team.board": "取締役会",
};

/** ja catalogue; a missing key falls back to `en`. */
export const messages: Messages = { ...common, ...settings, ...manual, ...storyMail, ...cast, ...businessMail, ...m3Mail, ...openPlayMail, ...systemMail, ...faults, ...tickets, ...ledger, ...okr, ...monitor, ...hints, ...uiShell, ...uiApps, ...senders, ...errors, ...ix, ...ch4, ...todo, ...ipam, ...calendar, ...city, ...ch6, ...sideM6, ...ch5, ...acq, ...deal, ...board, ...ch7 };
