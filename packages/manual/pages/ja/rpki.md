---
title: RPKI
section: Concepts
order: 4
topics: rpki, roa
---
BGP は言われたことを信じます。どのネットワークも、間違いでも故意でも、任意のプレフィックスを広報して、他人宛てのトラフィックを引き込めます。これを経路ハイジャックと呼びます。

RPKI（Resource Public Key Infrastructure）により、アドレスブロックの保有者は ROA（Route Origin Authorisation）と呼ばれる署名付きの宣言を公開できます。ROA は「このプレフィックスは、この最大長まで、この AS が発信してよい」と述べるものです。

経路を検証するネットワークは、各広報を公開された ROA と比較します。

|状態|意味|
|---|---|
|valid|ROA がプレフィックスをカバーし、長さが max length 以内で、発信元 AS が一致する|
|invalid|ROA がプレフィックスをカバーしているが、発信元 AS か長さが一致しない|
|not found|プレフィックスをカバーする ROA がない|

多くのネットワークは invalid な経路を捨てます。ここから 2 つのことが言えます。

- 広報するすべてのプレフィックスに ROA を作成し、ほかのネットワークが自社アドレス空間のハイジャックを捨てられるようにします。
- ROA の max length が許すより詳細なプレフィックスを広報すると、検証するネットワークはそれを捨てます。広報する前に ROA を更新してください。

## ゲーム内では {#in-the-game}

ROA は [ブラウザ](app-browser.md) の RIR ポータルで作成します。上流と IX の route server は、送られてきたものを自分の RPKI キャッシュがその日の朝に公開した ROA と照合し、invalid な経路を捨てます。そのため、誤った ROA は翌日にはプレフィックスをインターネットから消してしまいます。

自分のルーターでも、受け取った経路を検証できます。各上流は公開の RPKI キャッシュを運用しており、毎朝 ROA を公開します。そのため、今日作成した ROA が検証するルーターに届くのは明日です。`linux-bird` ルーターは [BIRD の RPKI](bird-rpki.md)、`vendor-x` ルーターは [vendor-x の経路検証](vx-rpki.md)、あわせて [RIR と IRR](registry.md) を参照してください。
