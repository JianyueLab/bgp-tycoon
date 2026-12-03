---
title: ブラウザ
section: Apps
order: 10
topics: browser, portal
---
ブラウザでは、取引先企業の Web ポータルを開けます。アドレスバーにアドレスを入力し、Enter キーを押すか **移動** をクリックします。**戻る** で前のページに戻り、**ホーム** でブックマークを表示します。

|アドレス|サイト|
|---|---|
|`portal.rir.example`|地域インターネットレジストリ（RIR）のポータル。アドレス、ROA、IRR オブジェクトを扱います|
|`portal.bastion-transit.net`、`portal.contfibre-transit.net`|transit（インターネット接続の仕入れ）の仕入先の顧客ポータル|
|`my.amix.net`|AMIX のメンバーポータル|

各サイトには独自のセクションがあり、ヘッダーの下に並んでいます。

## RIR ポータル {#rir-portal}

- **リソース:** 保有しているアドレスブロック（route object や ROA がないものには警告が付きます）、追加の割り当て申請とその状況、根拠を添えて IPv4 または IPv6 ブロックを申請するフォーム、RIR から追加情報を求められたときの返信フォームがあります。[RIR と IRR](registry.md#applying-for-addresses) を参照してください。
- **ROA:** 自分のアドレス空間の ROA（経路の正当な発信元を示す署名）を作成・削除します。[RPKI](rpki.md) を参照してください。
- **IRR オブジェクト:** `route` と `route6` オブジェクト（それぞれ RPKI 状態付き）と as-set です。上流と route server はこれをもとにプレフィックスフィルターを作るため、ここでの変更はすぐにネットワークに反映されます。[RIR と IRR](registry.md#irr-objects) を参照してください。

顧客が管理しているオブジェクトは、その顧客がメンテナーとして表示されます。削除できるのはその顧客だけです。

## 仕入先ポータル {#supplier-portals}

各 transit 仕入先のポータルには、ポートの状態、その仕入先との契約、支払請求とその明細および 95th（95 パーセンタイル課金）、価格表が表示されます。新しいポートや commit の変更はポータルではなく、仕入先の担当営業を通して行います。[課金](billing.md) を参照してください。

## IX ポータル {#ix-portal}

エクスチェンジのメンバー（AS 番号、peering ポリシー、peering LAN アドレス）、route server、ポート価格、peering リクエストが表示されます。ポートを持つ前から閲覧できます。[インターネットエクスチェンジ](ix.md) を参照してください。
