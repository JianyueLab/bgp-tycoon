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
};

const manual = {
  "manual.fallback": "このページはまだ翻訳されていないため、英語で表示しています。",
};

/** M1–M2 story mail (game `mail.ts`). */
const storyMail = {
  "mail.welcome.subject": "{company} へようこそ",
  "mail.welcome.body": `ようこそ！

city1 データセンターにある当社最初のルーター {host} の運用をお願いします。当社のリソースは以下のとおりです。

  AS 番号：         AS{asn}
  IPv4 プレフィックス：{prefix4}
  IPv6 プレフィックス：{prefix6}

Upstream A（AS{upAsn}）はすでに {host} の {iface} に配線済みです。リンクアドレスが書かれた開通メールが
受信トレイに届いているはずです。

最初の仕事：Upstream A と IPv4・IPv6 の両方で BGP（経路交換プロトコル）を確立し、当社の二つのプレフィックスを広報してください。
Terminal を開いて "ssh {host}" を実行します。インターフェースの設定は /etc/systemd/network/*.network にあり
（"networkctl reload" で適用）、BGP の設定は /etc/bird/bird.conf にあります（"birdc configure" で適用）。
状況は "birdc show protocols" と "birdc show route" で確認できます。

毎日お金がかかる（ラック、transit（インターネット接続の仕入れ））ので、あまり時間をかけずにいきましょう。

Dana`,
  "mail.provisioning.subject": "transit ポートの準備ができました（AS{asn}）",
  "mail.provisioning.body": `お世話になっております。

Upstream {label} の transit（インターネット接続）ポートが、貴社の {iface} で開通しました。BGP の情報は以下のとおりです。

            IPv4               IPv6
  Link net  {link4} {link6}
  You       {you4} {you6}
  Us        {us4} {us6}

  弊社 AS：  AS{asn}
  貴社 AS：  AS{playerAsn}

BGP セッションはアドレスファミリーごとに一つずつ張ってください。弊社は貴社から {prefix4} と {prefix6} を受け入れ、
full table（全経路）をお送りします。

Upstream {label} Provisioning`,
  "mail.tracerouteAsk.subject": "Re: ようこそ — セッションが確立しました",
  "mail.tracerouteAsk.body": `お見事です。Upstream A 側で両方のセッションが Established になり、当社のプレフィックスも受信されています。

次に、そこを経由してインターネットに到達できることを確かめましょう。{host} から

  traceroute {target}

を実行し、最後まで届くことを確認してください。

Dana`,
  "mail.tracerouteDone.subject": "Re: ようこそ — インターネットにつながりました",
  "mail.tracerouteDone.body": `traceroute が届きました。当社はインターネットにつながりました！

上流が 1 社だけだと、一つの故障で障害になります。そこで 2 社目を発注しました。明日 Upstream B が {iface} に
配線し、詳細をメールで送ってきます。

Dana`,
  "mail.secondUpstream.subject": "2 社目の上流：B を優先する",
  "mail.secondUpstream.body": `Upstream B（AS{asn}）が {iface} に配線されました。アドレスは先方の開通メールに書かれています。

B と IPv4・IPv6 の両方でセッションを確立し、A もそのまま動かしておいてください。B のほうが 1 Mbps あたり安いので、
B が生きている間は送信トラフィックを B から出したいと考えています。B からの経路に A からの経路より高い
local preference を設定してください（import フィルターで bgp_local_pref を指定）。たとえば {probe} は B 経由で出るはずです。

Dana`,
  "mail.finished.subject": "Re: 2 社目の上流：B を優先する",
  "mail.finished.body": `両方の上流が確立し、送信トラフィックは B を優先するようになりました。B が落ちても自動的に A へ切り替わります。

これで当社のネットワークが自立しました。明日は 2 台目のルーターです。1 台の機器が単一障害点にならないようにします。

ありがとう！
Dana`,
  "mail.secondRouter.subject": "2 台目のルーター：r2",
  "mail.secondRouter.body": `今はまだすべてが 1 台の機器を通っています。同じデータセンターの別ラックに、2 台目のルーター r2 を追加しましょう。

1. Catalogue から注文します：r-small を 1 台、SFP+-10G-LR の optic（r1–r2 リンクの両端に 1 個ずつと、
   のちに Upstream B を移す r2 の eth2 用に 1 個）、シングルモードのパッチケーブルを数本。
2. 納品されたら（3 営業日）DCIM を開き、Rack 2 に "r2" として搭載します。PSU の一方を PDU A から、
   もう一方を PDU B から給電し、optic を挿して、パッチパネル（Rack 1 の p1、Rack 2 の p2）経由で
   r1 eth3 と r2 eth3 を配線してください。

optic、パッチパネル、電源についてはマニュアルにページがあります。

Dana`,
  "mail.r2Racked.subject": "Re: 2 台目のルーター：r2",
  "mail.r2Racked.body": `r2 は搭載済み、二重給電で、r1 とのリンクも点灯しました。次は 2 台のルーターを一つのネットワークにします。

- r2 にループバック（203.0.113.2/32、2001:db8:100::2/128）を設定し、r1–r2 リンクにアドレスを振ります（例：10.0.12.0/31）。
- r1 と r2 の間で eth3 上に OSPF を動かし、ループバックは stub インターフェースにします。
- ループバック間で iBGP（AS{asn}）を張ります。"source address" はローカルのループバックにし、
  互いの上流に到達できるよう "next hop self" を指定します。

Terminal から "ssh r2.city1" でログインできます。"birdc show ospf neighbors" と "birdc show protocols" で確認してください。

Dana`,
  "mail.moveB.subject": "Re: 2 台目のルーター：r2 — Upstream B の移設",
  "mail.moveB.body": `OSPF と iBGP が確立しました。最後の仕上げです。r1 が落ちても両方の上流を失わないよう、Upstream B を r2 に収容します。

データセンターに、B の cross-connect（構内配線）を Rack 2 のパネル p2 ポート 1 へ移すよう依頼しました（リモートハンズ、期限 {due} 日目）。
p2 ポート 1 を r2 eth2 へパッチし、eth2 のアドレスと B のセッションを r1 から r2 へ移してください。B の優先（local-pref）は
維持し、r1 に向けては next hop self を指定します。r1 からの {probe} が r2 と B を経由して出れば完了です。

Dana`,
  "mail.maintenanceNotice.subject": "計画メンテナンス：PDU 給電系統 A（{day} 日目）",
  "mail.maintenanceNotice.body": `お世話になっております。

{day} 日目に、Rack 1 と Rack 2 の A 系統 PDU を点検します。給電系統 A は終日停止します。
B 系統にも電源がつながっている機器は稼働を続けますが、A 系統のみから給電されている機器は電源が落ちます。

City1 Datacenter NOC`,
  "mail.maintenanceDone.subject": "Re: 計画メンテナンス：PDU 給電系統 A — 完了",
  "mail.maintenanceDone.body": `お世話になっております。

A 系統のメンテナンスが完了し、給電を再開しました。

City1 Datacenter NOC`,
  "mail.m2Finished.hitSubject": "PDU メンテナンスでルーターが停止しました",
  "mail.m2Finished.hitBody": `A 系統のメンテナンスで、{hit, list} が終日オフラインになりました。{n, plural, other {A 系統のみから給電されていたためです。}}
DCIM で PSU を確認し、両方の給電系統を使うようにしてください。次のメンテナンスは何事もなく済むはずです。

Dana`,
  "mail.m2Finished.subject": "ルーター 2 台、給電 2 系統、上流 2 社",
  "mail.m2Finished.body": `A 系統のメンテナンスは何の影響もなく終わりました。すべてのルーターが B 系統で稼働し続けました。

2 つのラックに 2 台のルーター、どちらも二重給電で、それぞれに上流があります。お見事です。

Dana`,
};

/** ja catalogue; a missing key falls back to `en`. */
export const messages: Messages = { ...common, ...settings, ...manual, ...storyMail, ...businessMail, ...m3Mail, ...openPlayMail, ...systemMail, ...faults, ...tickets, ...ledger, ...okr, ...monitor, ...hints, ...uiShell, ...uiApps, ...senders, ...errors };
