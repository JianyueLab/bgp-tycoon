---
title: vendor-x 與 linux-bird 比較
section: vendor-x reference
order: 5
topics: vx-differences
---
兩種系統都會編譯成同一個網路模型，所以 vx-edge 和 linux-bird 路由器能像真實路由器一樣在 OSPF 和 BGP 上互通。不同的是設定方式和部分預設值。

## 對照 {#side-by-side}

| |linux-bird|vendor-x|
|---|---|---|
|登入|類 bash 的 shell，`root@r1:~#`|CLI，`noc@r3>`|
|位址|`/etc/systemd/network/*.network`，`networkctl reload`|`set interfaces … family inet address`|
|路由|`/etc/bird/bird.conf`，`birdc configure`|`set routing-options …`、`set protocols …`，`commit`|
|套用|每個檔案各自套用；有問題的檔案會被拒絕|一次 `commit` 套用全部；有問題的候選設定會被拒絕|
|復原|把檔案改回去|`rollback N`、`commit confirmed`|
|回環介面|`lo`|`lo0`（OSPF 中為 `lo0.0`）|
|埠|`eth1` …|`xe-0/0/0` …、`et-0/0/48` …|
|沒有政策的 eBGP|不進也不出（RFC 8212）|不進也不出|
|沒有政策的 iBGP|BIRD 每個 channel 都需要 `import`/`export`|全部接收，送出 BGP 路由|
|Next hop self|channel 中的 `next hop self`|匯出政策中的 `then next-hop self`|
|OSPF 預設成本|10|1|
|查看|`birdc show protocols`、`birdc show route`|`show bgp summary`、`show route`|

## 轉換 {#translating}

一個 BIRD 會話及其 vendor-x 對應寫法：

```text
protocol bgp upstream_a {
  local as 64512;
  neighbor 198.51.100.0 as 64600;
  ipv4 { import all; export filter announce; };
}
```

```vendorx
set routing-options autonomous-system 64512
set routing-options static route 203.0.113.0/24 discard
set policy-options policy-statement accept-all then accept
set policy-options policy-statement announce term own from protocol static
set policy-options policy-statement announce term own then accept
set policy-options policy-statement announce then reject
set protocols bgp group upstream-a type external
set protocols bgp group upstream-a peer-as 64600
set protocols bgp group upstream-a import accept-all
set protocols bgp group upstream-a export announce
set protocols bgp group upstream-a neighbor 198.51.100.0
```

## 遊戲與真實 vendor-x 的差異 {#where-the-game-differs-from-real-vendor-x}

- `commit confirmed N` 計算的是遊戲時間的工作日，而不是分鐘。請在最後一天結束前用 `commit` 確認；否則隔天早上就會回復。
- 在第一次 `commit confirmed` 確認前又做第二次，會設定新的期限，之後的回復也只會退回一次 commit：回到第一次（仍未確認的）`commit confirmed` 的設定，而不是更早的那份。開始另一個需確認的變更之前，請先執行 `commit` 確認。
- 沒有任何 `interfaces` 陳述式的埠是關閉的。在實際硬體上，未設定的埠在管理上是啟用的。
- 只有邏輯單元 0；不支援 VLAN、聚合介面和其他單元。
- 每個 neighbor 只承載其位址所屬的位址族：IPv4 neighbor 承載 IPv4 路由，IPv6 neighbor 承載 IPv6 路由。若群組的 `family` 陳述式沒有包含某個 neighbor 的位址族，該 neighbor 就收不到任何路由。
- internal 群組匯出鏈中任何一個 term 裡的 `then next-hop self`，都會套用到該群組匯出的每條路由。
- 不支援 `next policy`、`community set`、route-filter 清單、聚合與產生的路由、OSPF 匯出與 IS-IS、MPLS、防火牆過濾器，以及其餘的系統設定。嘗試使用時 CLI 會告訴你。
- AS path 正規表示式只認得 AS 號碼、`.` 和 `.*`，並與整條路徑比對。
- 沒有 `start shell`：改用 `file edit` 在遊戲的 Editor 中開啟檔案。`save` 寫出的是 `set` 指令而不是大括號格式，`load` 也只讀取 set 格式的檔案（`load set FILE`）；不支援 `load merge`、`load override` 和 `load set terminal`。
- 沒有 `insert`、`rename`、`annotate`、`deactivate`，也沒有共用／私人設定資料庫：所有人編輯同一份候選設定。
- 不模擬封包計數器、計時器和 `Last Up/Dwn`。
