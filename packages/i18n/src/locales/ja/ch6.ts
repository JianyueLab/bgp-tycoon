import type { ch6 as en } from "../en/ch6.ts";

/** 第 6 章「2 つ目の都市」：シナリオメール、ガイドモードのヒント、長距離回線の切断（game `city/story.ts`、`city/hints.ts`）。 */
export const ch6: { readonly [K in keyof typeof en]: string } = {
  "mail.ch6.budget.subject": "{city} の予算",
  "mail.ch6.budget.body": `お疲れさまです。

{cto} さんは {city} への進出を考えています。顧客から入金がある前の、毎月の費用は次のとおりです。

  {upstream} の transit（インターネット接続の仕入れ、commit）：  {transit, money}
  10G 長距離回線、最安：                                       {cheap, money}
  10G 長距離回線、最高：                                       {dear, money}

月 {budget, money} を予算として確保しました。transit の commit と、必要になった場合に備えて別々のキャリアの回線 2 本分です。
1 本なら安く済みます。それで足りるかどうかは、あなたと {cto} さんで決めてください。初期費用とリモートハンズの作業は別途、一度きりです。`,
  "mail.ch6.lead.subject": "2 都市にまたがる案件：{name}",
  "mail.ch6.lead.body": `お疲れさまです！

大型案件です。{name} はここと {city} にオフィスがあり、両方のインターネット接続を当社に任せたいそうです。{home} に 1 回線、
{dc} に 1 回線、どちらも同じ AS です。どちらかの都市が落ちても、もう一方で支えなければなりません。先方の IT 担当は電話で
「dual-homed（デュアルホーム）」と 4 回も言っていました。

約 {mbps} Mbps です。引き合いはもう受信箱に届いています。これは逃したくありません！`,
  "mail.ch6.relead.subject": "{name} はまだ関心があります",
  "mail.ch6.relead.body": `お疲れさまです！

{name} は前回契約しませんでしたが、両方の都市での接続をまだ希望しています。新しい引き合いが届きました。今回は妥当な見積もりを
お願いします。`,
  "mail.ch6.start.subject": "2 つ目の都市：{city}",
  "mail.ch6.start.body": `{city} に拠点を開きます。ここから {km} km です。{dc} にラックを 2 本（{racks, list}）確保しましたが、現地にスタッフは
いません。物理作業はすべてリモートハンズのチケットになります。

計画は次のとおりです。

1. ルーターを {dc} に送り、リモートハンズにラック搭載と電源接続を頼みます。名前は {router} にしましょう。
2. 2 つのデータセンターを結ぶ長距離回線をキャリアに発注します。
3. その上で OSPF と iBGP を動かします。
4. {city} の transit 上流を開通させます。
5. {name} を両方の回線で開通させます（詳細は {sales} さんに）。
6. 都市間のトラフィックがどこで当社ネットワークに出入りするかを決めます。

{finance} さんから予算が届いています。まずはルーターから。進み具合に合わせてまた連絡します。`,
  "mail.ch6.circuit.subject": "Re: 2 つ目の都市：{city} — 長距離回線",
  "mail.ch6.circuit.body": `{router} は {dc} に搭載されました。次は都市間の回線です。3 社のキャリアが、それぞれ自社の光ファイバールートで提供しています。

{rows, lines}

直通ルートは高くて速く、遠回りは安くて遅いです。納期が長いので、今すぐ発注してください。別のキャリアの別ルートでもう 1 本
あれば、1 本のファイバーが切れてもバックボーンは止まりません。最初は 1 本で十分です。`,
  "mail.ch6.circuit.row": "  {carrier}（{short}）：{km} km、{rtt} ms、10G で月 {monthly, money}、{days} 営業日",
  "mail.ch6.core.subject": "Re: 2 つ目の都市：{city} — バックボーン",
  "mail.ch6.core.body": `回線 {circuit} を発注しました。キャリアの引き渡しは {due} 日目です。cross-connect は両方の meet-me room にすでに
来ています。こちらは {xcA}、2 つ目の都市は {xcB} です。今のうちに LR 光モジュール（optic）で両端をつないでおけば、
引き渡しの日にリンクが上がります。

その後、回線上でループバック用に OSPF を動かし（コストは都市内のリンクより高く）、{router} と本拠地のルーターの間で iBGP を
張ってください。上流を持つルーターはすべて、{router} とのセッションが必要です。`,
  "mail.ch6.upstream.subject": "Re: 2 つ目の都市 — {upstream}",
  "mail.ch6.upstream.body": `バックボーンが上がりました。次は {upstream} です。先方のポートは {panel} ポート 1 の cross-connect {xc} です。
{router} につなぎ（リモートハンズ）、先方のメールにあるアドレスを設定して、AS{asn} と BGP を張り、当社のプレフィックスを広報して
ください。transit の課金はポートが上がった最初の朝から始まります。`,
  "mail.ch6.dual.subject": "Re: 2 つ目の都市 — {name} を両方の回線で",
  "mail.ch6.dual.body": `{dc} にトラフィックが流れ始めました。次は {name}（AS{asn}）です。契約したら LOA を 2 通送ってください。
回線は 2 本、各都市に 1 本です。

  {home}：{xcA}、当社側 {oursA}、先方 {peerA}
  {dc}：{xcB}、当社側 {oursB}、先方 {peerB}

各回線でアドレスファミリーごとに BGP セッションを 1 つ、両方にいつものインポートフィルター、そして AS{asn} を当社の as-set に
追加します。両方の都市のルーターが先方のプレフィックスを受け取れば完了です。`,
  "mail.ch6.potato.subject": "Re: 2 つ目の都市 — hot potato か cold potato か",
  "mail.ch6.potato.body": `{name} は両方の都市で開通しました。最後の設計の問題です。トラフィックはどこで当社ネットワークを出るべきでしょうか。

- Hot potato（ホットポテト）：各都市ができるだけ早く自分の上流に渡します。バックボーンの負荷は小さく、{city} のトラフィックは
  {upstream} が運びます。
- Cold potato（コールドポテト）：すべてのトラフィックを 1 つの都市の上流から出し、残りはバックボーンで運びます。MED で
  {name} にも同じ道を選ばせ、その都市の回線にトラフィックを送ってもらいます。

当社のルーターがどこから出るかは local-pref が、{name} がどちらの回線を使うかは MED が決めます。どちらかを選んでください。
ルーターを確認します。`,
  "mail.ch6.drill.subject": "Re: 2 つ目の都市 — 切断への備えは？",
  "mail.ch6.drill.body": `確認しました。当社は {potato, select, hot {hot potato：各都市が自分の上流から出ています} other {cold potato：すべてのトラフィックが 1 つの都市から出て、{name} も MED で従っています}}。

長距離回線は {circuits, plural, one {1 本} other {# 本}}です。キャリアから、今月はルート沿いで道路工事があると連絡がありました。
ファイバーが切れても、キャリアが融着するまで {name} はどこからでも到達できなければなりません。注意して見ていてください。`,
  "mail.ch6.cut.subject": "回線 {circuit} がダウン",
  "mail.ch6.cut.body": `{circuit} が今朝落ちました。両端とも光が来ていません。{carrier} からはまだ何の連絡もありません。

{carrier}（{short}）に仕入先チケットを起票してください。知らせれば SLA 内に融着しますが、誰も知らせなければずっと後になります。
その間、{name} にすべての上流から到達できるか確認してください。`,
  "mail.ch6.failed.subject": "Re: 2 つ目の都市 — {name} が落ちました",
  "mail.ch6.failed.body": `回線は戻りましたが、切断中 {name} にどこからでも到達できたわけではありません。まさにそれが先方の払っている対価です。
欠けていた経路（片方の回線のセッション、広報、フィルター）を突き止めて直してください。

キャリアは {day} 日目ごろにも工事があると見込んでいます。`,
  "mail.ch6.done.subject": "Re: 2 つ目の都市：{city} — 完了",
  "mail.ch6.done.body": `ファイバーは融着され、{name} は何も気づきませんでした。{mode, select, backbone {2 本目の回線がずっとバックボーンを支え、トラフィックは当社ネットワークの中にとどまりました。} other {バックボーンが落ちても、各都市の上流がそれぞれの回線を運びました。インターネットは遠回りしましたが、問題なく動きました。}}

これで当社は 2 都市のネットワークになり、{potato, select, hot {hot} other {cold}} potato で運用しています。{finance} さんが数字を
知りたがるでしょう。お見事です。`,
  "mail.ch6.finance.subject": "{city}：最初の数字",
  "mail.ch6.finance.body": `お疲れさまです。

{name} は回線 2 本分を払っており、当社はファイバー切断の間もそれを維持しました。現在借りている長距離回線は {circuits, plural, one {1 本} other {# 本}}です。
{mode, select, backbone {今月は 2 本目の回線が元を取りました。} other {回線 1 本と各都市の transit で足りました。2 本目は余裕ができたときのためにリストに残しておきます。}}`,
  "mail.enquiry.dual": "{a} と {b}、それぞれに 1 回線（dual-homed）",
  "fault.cause.longhaul-cut": "回線 {circuit} のファイバー切断：工事で当社のケーブルが掘り起こされました。ファイバーを融着し、回線の試験に問題はありません。",

  "hint.city-gear": `カタログで配送先に {dc} を選び、r-small、LR 光モジュール、パッチケーブルを注文します（3 営業日）。次に DCIM で {dc} を選び、まず {router} を {rack} に搭載します。そこでの操作はすべてリモートハンズのチケットです。完了メールが届いたら、電源 2 系統を給電系統 A と B に接続するよう依頼します。10 件に 1 件は間違えるので、先に進む前に DCIM で確認してください。`,
  "hint.snippet.city-gear": `カタログ、{dc}：
  1 × r-small
  4 × SFP+-10G-LR
  4 × パッチケーブル SMF 3 m

DCIM、{dc}（リモートハンズ、1 件ずつチケット）：
  {router} を {rack} の U20 に搭載
  その後：{router} PSU 1 → 給電系統 A、PSU 2 → 給電系統 B`,
  "hint.city-circuit": `各キャリアのポータルはブラウザのブックマークにあります。{home} と {dc} を結ぶ 10G 回線を発注します。初期費用はすぐに支払い、課金は引き渡しから始まります。キャリアから注文確認と各端の LOA が届き、cross-connect と使うパッチパネルのポートが書かれています。冗長化するなら、別のキャリアにもう 1 本発注します。`,
  "hint.city-circuit.row": "  {site}：{carrier}、{km} km、{rtt} ms、月 {monthly, money}、{days} 営業日",
  "hint.snippet.city-circuit": `ブラウザ → キャリアのポータル → 注文 → 10G
{rows, lines}`,
  "hint.city-core": `本拠地の {home} {homePort} と 2 つ目の都市の {router} {cityPort}（リモートハンズ）を LR 光モジュールで回線のパッチパネルのポートにつなぎます。両端に /31 のアドレスを 1 つずつ、{router} にループバックを設定し、回線上でコスト 100 の OSPF を動かし、{router} と本拠地の各ルーターのループバック間に iBGP セッションを追加します。キャリアが回線を引き渡すと "birdc show ospf neighbors" に Full と表示されます。`,
  "hint.snippet.city-core": `DCIM：
  光モジュール SFP+-10G-LR を {home} {homePort} へ、ケーブル {home} {homePort} → {panelA}
  {dc}（リモートハンズ）：光モジュール SFP+-10G-LR を {router} {cityPort} へ、ケーブル {router} {cityPort} → {panelB}

{homeNet}

# {home}：/etc/bird/bird.conf の protocol ospf の area 0 の中
{homeOspf}

{homeIbgp}

{cityFiles}`,
  "hint.city-upstream": `{upstream} のポートは {panel} ポート 1 で待っています。リモートハンズに LR 光モジュールを {router} {iface} に挿してそのポートにつないでもらいます。次に先方のメールのアドレスで .network ファイルを書き、AS{asn} と BGP セッションを 2 つ（アドレスファミリーごとに 1 つ）張り、当社の announce フィルターでエクスポートします。{router} の "birdc show protocols" で両方が Established になるはずです。`,
  "hint.snippet.city-upstream": `DCIM、{dc}（リモートハンズ）：
  光モジュール SFP+-10G-LR を {router} {iface} へ、ケーブル {router} {iface} → {panel} ポート 1

{network}

{sessions}`,
  "hint.city-dual": `{name} の引き合いに妥当な見積もりを出します。契約すると、メールの操作で LOA が 2 通送られます。各 cross-connect をそれぞれのデータセンターの空きパッチパネルポートに引き込んでもらい、本拠地では {home}、2 つ目の都市では {router}（リモートハンズ）につなぎます。AS{asn} を当社の as-set に追加し、各回線でアドレスファミリーごとにセッションを設定して、すべてのルーターの announce フィルターに先方のプレフィックスを加えます。`,
  "hint.snippet.city-dual": `メール：{name} に見積もりを出し、契約したら LOA を送る
DCIM：{xcA}（本拠地）と {xcB}（2 つ目の都市）を空きパッチパネルポートへ
  光モジュール SFP+-10G-LR を {home} {homePort} と {router} eth2 へ、それぞれの cross-connect が届いた場所につなぐ
RIR ポータル：AS{asn} を {asSet} に追加

{homeFiles}

{cityFiles}

# すべてのルーター：/etc/bird/bird.conf の filter announce を置き換え
{announce}`,
  "hint.city-potato": `{router} で "birdc show route for {probe} all" を実行すると、今どこから出ているかが分かります。Hot potato：{upstream} のセッションに本拠地で優先している上流と同じ local-pref を付け、各都市が地元から出るようにします。Cold potato：{upstream} は local-pref 100 のままにして 2 つ目の都市を本拠地経由で出し、{name} へエクスポートする経路の MED を本拠地の回線で 2 つ目の都市の回線より低くします。`,
  "hint.snippet.city-potato": `Hot potato
# {router}：/etc/bird/bird.conf の {upstream} のセッションを置き換え
{hot}

Cold potato
# {home}：/etc/bird/bird.conf の protocol bgp {homeSession} の前に
{near}
# その後 protocol bgp {homeSession} の中で：export filter med_near;
# {router}：/etc/bird/bird.conf の protocol bgp {citySession} の前に
{far}
# その後 protocol bgp {citySession} の中で：export filter med_far;

birdc show route for {probe} all`,
  "hint.city-drill": `回線が切れたら、何が残っているかを見ます。どのセッションが落ち、どの経路が移り、{name} のプレフィックスがまだ両方の都市で広報されているか。すぐに {carrier} に仕入先チケットを起票してください。融着はチケット待ちです。次回に備え、別のキャリアの 2 本目の回線があればバックボーンは止まりません。`,
  "hint.snippet.city-drill": `# {home} と {router} で
birdc show protocols
birdc show route for {probe} all
birdc show route for {prefix} all

チケット → 仕入先チケット → {carrier}："Circuit {circuit} down, loss of light at both ends"
任意：ブラウザ → {site} → 注文（2 本目、別ルートの回線）`,
};
