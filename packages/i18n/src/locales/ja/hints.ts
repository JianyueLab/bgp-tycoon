import type { hints as en } from "../en/hints.ts";

/** Guided-mode hints, level 1 (game `hints.ts`). */
export const hints: { readonly [K in keyof typeof en]: string } = {
  "hint.upstream-a": `{r1} での作業は 2 つ、アドレスと BGP です。{upstream} のメールにある「You」のアドレスを .network ファイルで {iface} に設定し、"networkctl reload" を実行します。次に bird.conf で自社の 2 つのプレフィックスを広報し（static の blackhole 経路とエクスポートフィルター）、「Us」のアドレス（AS{asn}）に向けてアドレスファミリーごとに BGP セッションを 1 つずつ追加します。"birdc configure" で適用し、"birdc show protocols" で両方が Established になるまで確認してください。`,
  "hint.traceroute": `設定は不要です。{r1} にログインし、メールにあるアドレスへ traceroute を実行します。最初のホップで止まる場合は "birdc show route for {target}" を確認してください。経路は {proto} から来ているはずです。`,
  "hint.prefer-b": `{first} と同じ作業を {iface} で行います。{short} のアドレスを書いた .network ファイルと、BGP セッションをさらに 2 つ追加します。{short} を優先するには、インポートフィルターでその経路の bgp_local_pref を既定値の 100 より高くします。local preference が最も高い経路が選ばれます。"birdc show route for {probe} all" で確認してください。`,
  "hint.r2-order": "まず発注し、納品メールを待ちます（3 営業日。「一日を終える」で日を進めます）。DCIM で {r2} を在庫からラック {rack2} へドラッグし、各 PSU をクリックして給電系統 A と B を選びます。{r1} eth3、{r2} eth3、{r2} eth2 をクリックして LR 光モジュールを挿し、ケーブルを {r1} eth3 → {p1}、{p1} → {p2}（同じポート番号）、{p2} → {r2} eth3 とドラッグします。",
  "hint.r2-core": `{r2} にはループバック用の .network ファイルと eth3 のアドレス、{r1} には eth3 の反対側のアドレスを設定します。次に両ルーターで eth3 上に OSPF を設定し（ループバックは stub インターフェース）、互いのループバックを学習させます。さらにループバック間に "source address" と "next hop self" を指定した iBGP セッションを張ります。{r2} には固有の router id が必要です。両方で "birdc show ospf neighbors"（Full）と "birdc show protocols"（ibgp が Established）を確認してください。`,
  "hint.move-b": "リモートハンズのメールを待ってから、DCIM で {p2} のポート 1 を {r2} eth2 へパッチします。{iface} の .network ファイルと {proto} のセッションを {r1} から {r2} へ移します（{r1} の eth2 は ActivationPolicy=down で停止）。モニターで {r2} eth2 に LOS が出たら、接続テーブルで cross-connect が実際にどこに引き込まれたかを確認し、DCIM から修正を発注してください。",
  "hint.maintenance": "入力は不要です。メンテナンス日までに、すべてのルーターで PSU の一方を給電系統 A に、もう一方を B につないでおいてください。DCIM のラック表示で各 PSU の給電系統がわかります。単一給電の機器には、モニターがアラートを出します。",
  "hint.m3-quote": "メールで引き合いの見積もりフォームを開きます。規模に見合った相場価格付近から始め、commit 単価は自社の transit 仕入れ値より高くしてください。顧客の希望以内の納期も有利に働きます。対案が来たら、たいていは受諾して問題ありません。",
  "hint.m3-deliver": "契約メールから LOA を送り、DCIM で {p1} の空きポートへ cross-connect を発注します。その後 {r1} eth4 に LR 光モジュールを挿し、そのポートへパッチします。顧客から接続情報のメールが届いたら、RIR ポータルで AS{asn} を自社の as-set に追加し、{r1} eth4 に自社側のリンクアドレスを設定し、顧客のプレフィックスだけをインポートするセッションをアドレスファミリーごとに 1 つ追加します。上流に届くよう、それらのプレフィックスをエクスポートフィルターにも加えてください。",
  "hint.m3-visible": `上流には 2 つのことが必要です。自社の as-set に AS{asn} が含まれていること（上流のフィルターはそこから生成されます）と、{r1} が {prefix4} と {prefix6} を上流へエクスポートしていることです。{r1} で "birdc show route export {proto}" を実行すると送信中の経路を一覧できます。`,

  "hint.theCustomer": "顧客",
  "hint.snippet.prefer-b": `{network}

# /etc/bird/bird.conf に追加（{proto} と {proto}6 は残す）
{sessions}`,
  "hint.snippet.r2-order": `カタログ、{dc}：
  1 × r-small
  3 × SFP+-10G-LR
  4 × パッチケーブル SMF 3 m

DCIM：
  {r2}（r-small）を {rack2} の空き U に設置
  {r2} PSU 1 → 給電系統 A、PSU 2 → 給電系統 B
  SFP+-10G-LR を {r1} eth3、{r2} eth3、{r2} eth2 に挿入
  ケーブル {r1} eth3 → {p1} ポート 12
  ケーブル {p1} ポート 12 → {p2} ポート 12
  ケーブル {p2} ポート 12 → {r2} eth3`,
  "hint.snippet.r2-core": `{r1net}

# {r1}：/etc/bird/bird.conf に追加
{r1core}

{r2files}

# {r2}：/etc/bird/bird.conf
{r2bird}`,
  "hint.snippet.move-b": `DCIM：ケーブル {p2} ポート 1 → {r2} eth2

{r1net}

# {r1}：/etc/bird/bird.conf から {proto} と {proto}6 を削除

# {r2}：/etc/systemd/network/20-eth2.network
{r2net}

# {r2}：/etc/bird/bird.conf に追加
{sessions}`,
  "hint.snippet.maintenance": `DCIM、ラック {rack1} と {rack2} の {r1} と {r2}：
  PSU 1 → 給電系統 A
  PSU 2 → 給電系統 B`,
  "hint.snippet.m3-quote": `{name} の見積もりフォーム：
  ポート       1000 Mbps
  Commit       200 Mbps
  Commit 単価  1 Mbps あたり $6.00
  Burst 単価   1 Mbps あたり $7.50
  契約期間     12 か月
  納期         15 営業日`,
  "hint.snippet.m3-deliver": `RIR ポータル：as-set {asSet} の members に AS{asn} を追加

{net}

# {r1}：/etc/bird/bird.conf の広報フィルターを置き換え
{filter}

# {r1}：/etc/bird/bird.conf に追加
{sessions}`,
  "hint.snippet.m3-visible": `RIR ポータル：as-set {asSet} の members に AS{asn} を追加

# {r1}（{second} は {r2}）：/etc/bird/bird.conf
{filter}`,
  "hint.no-free-port": `自社ルーターの SFP+ ポートはすべて光モジュールかケーブルで埋まっていて、使えるポートがありません。カタログでルーターを
もう 1 台購入し（r-medium には SFP+ ポートが 24 あります）、ラックに設置して両系統から給電し、ネットワークにつないでから戻って
きてください。参考設定はそのルーターのポートを選びます。`,
  "hint.snippet.no-free-port": `{routers} に空いている SFP+ ポートがありません。
カタログ：r-medium（または r-small）を 1 台と SFP+-10G-LR 光モジュールを注文
DCIM（納品後）：ラックに設置し、PSU 1 を給電系統 A、PSU 2 を給電系統 B につなぐ
2 台目のルーターと同じように自社ルーターとリンクし、ループバック、OSPF、iBGP を設定`,
};
