---
title: birdc
section: Command reference
order: 10
topics: birdc
---
`birdc` 把一個指令送給執行中的 BIRD，並印出它的回應。不支援互動模式；請一律在命令列上直接給出指令。

```help birdc
Usage: birdc COMMAND
  show protocols [all] [NAME]        protocol states; all adds BGP and RPKI details
  show route [all] [[for] ADDRESS|PREFIX] [table NAME] [protocol NAME] [export NAME]
             [filtered] [count] [where CONDITION]
                                     routes in BIRD's tables; all adds attributes,
                                     count prints only how many
  show interfaces [summary]          interfaces BIRD knows
  show ospf interface|neighbors|state|topology [NAME]
                                     OSPF interfaces, neighbours and database
  show status                        version and router id
  configure [check]                  apply /etc/bird/bird.conf (check: only test it)
  enable|disable|restart NAME|all    start, stop or restart a protocol
  reload [in|out] NAME|all           run a protocol's filters again
  help                               this summary
Words can be shortened while they stay unambiguous: birdc s p, birdc sh ro all.
```

## show protocols {#show-protocols}

```text
root@br1:~# birdc show protocols
BIRD 2.15 ready.
Name       Proto      Table      State  Since         Info
device1    Device     ---        up     00:00:00
static1    Static     ---        up     00:00:00
bit BGP        ---        up     00:00:00      Established
```

對 BGP 而言，Info 欄顯示會話狀態，未建立時也會顯示原因。請參閱 [BGP](bgp.md#session-states)。`show protocols all NAME` 會額外顯示鄰居位址與 AS、鄰居的 router id、最後一次錯誤，以及每個 channel 的過濾器和路由數量。對 RPKI 快取伺服器，它會顯示快取伺服器的狀態，請參閱 [BIRD 中的 RPKI](bird-rpki.md#seeing-invalid-routes)。

## show route {#show-route}

依路由表列出 BIRD 的路由（`master4`、`master6`，接著是每種類型的第一個 ROA 表）。前綴的最佳路由標有 `*`。方括號中是協定、偏好值，BGP 還有起源 AS 與 origin 代碼（`i` IGP、`e` EGP、`?` incomplete）。OSPF 路由顯示 ` I`（區域內）或 ` IA`（來自其他區域）、偏好值與度量，以及宣告它的路由器的 router id。

- `for ADDRESS`（或 `for PREFIX`）顯示涵蓋它的最長前綴：也就是路由器實際使用的路由。
- 只寫前綴時只顯示這個網路，沒有則顯示 `Network not found`。只寫位址是語法錯誤。
- `protocol NAME` 只列出一個協定的路由。
- `export NAME` 列出 BIRD 經過匯出過濾器後送給 BGP 鄰居 NAME 的路由：即該鄰居從你這裡收到的內容。
- `table NAME` 列出一個表，例如 ROA 表：`show route table r4`。
- `filtered` 列出被匯入過濾器拒絕的路由，適用於設定了 `import keep filtered` 的 channel。
- `count` 只依表顯示數量：`X of Y routes for Z networks`，即顯示的路由數、表中的路由數與網路數，有多個表時最後給出總計。
- `where CONDITION` 列出符合過濾條件的路由，例如 `birdc 'show route where roa_check(r4, net, bgp_path.last) = ROA_INVALID'`。它要寫在行尾。請把整個指令加上引號：shell 不接受未加引號的 `(`，而 birdc 會把參數接成一行。
- `all` 加上屬性：`BGP.as_path`、`BGP.next_hop`、`BGP.local_pref`、`BGP.med`、`BGP.community` 與 OSPF 度量。

## show ospf {#show-ospf}

- `show ospf neighbors [NAME]` 列出每個 OSPF 鄰居的 router id、優先權、狀態與角色、介面與位址。已建立鄰接的鄰居為 `Full`。在交換器上，既不是 DR 也不是 BDR 的兩台路由器之間保持 `2-Way`，這是正常的；請參閱 [OSPF](ospf.md#broadcast-segments)。
- `show ospf interface [NAME]` 顯示每個 OSPF 介面：類型（接到路由器的線纜為 `ptp`，交換器或回環為 `broadcast`）、區域、狀態（`PtP`、`DR`、`Backup`、`DROther`、`Loopback`）、優先權與成本，broadcast 介面上還顯示 DR 與 BDR。
- `show ospf state [NAME]` 印出每個區域的鏈路狀態資料庫：能到達的每台路由器及其距離與鏈路（`router`、`network`、`stubnet`，以及區域邊界路由器彙總進該區域的路由 `xnetwork`），以及每個交換器網段及其 DR。`show ospf topology [NAME]` 與之相同，但不含 stub 網路與彙總路由。

## show interfaces {#show-interfaces}

`show interfaces` 列出 BIRD 透過 device 協定知道的介面：狀態、索引、旗標、MTU，以及每個位址與它的範圍；`Preferred` 標出 BIRD 在該位址族中使用的位址。`show interfaces summary` 每個介面一行，顯示偏好的 IPv4 與 IPv6 位址。沒有 `protocol device` 時清單是空的。

```text
root@br1:~# birdc show interfaces summary
root@br1:~# birdc show ospf interface
```

## configure {#configure}

`birdc configure` 會讀取 `/etc/bird/bird.conf`。成功時印出 `Reconfigured`。有錯誤時印出含行號和欄位的訊息，並保留舊設定。`configure check` 只測試檔案。`configure soft` 與 `configure` 相同。不支援讀取其他檔案（`configure "file"`）。

```text
root@br1:~# birdc configure check
root@br1:~# birdc show route for 212.103.174.1 all
root@br1:~# birdc show protocols all bit
```

## enable, disable, restart, reload {#enable-disable-restart-reload}

- `birdc disable NAME` 停止一個協定：BIRD 撤回它的路由，BGP 鄰居看到 `Administrative shutdown`，`show protocols` 顯示它為 `down`。它會一直停著，直到 `birdc enable NAME`、一次成功的 `birdc configure` 或 `systemctl restart bird`。
- `birdc enable NAME` 重新啟動一個協定：你停掉的、動作為 `disable` 的路由數量上限停掉的，或 `disable after error` 停掉的。它輸出 `NAME: enabled`；其他協定回答 `NAME: already enabled`。
- `birdc restart NAME` 重新啟動一個協定：BGP 工作階段斷開後重新建立，Since 欄顯示重新啟動的時間。
- `birdc reload [in|out] NAME` 重新執行協定的過濾器。遊戲在任何變化時都會重新執行所有過濾器，所以它只輸出 `NAME: reloading`。

用 `all` 代替名稱會作用於所有協定。每個指令都會在 `/var/log/bird.log` 中記一行，例如 `Disabling protocol NAME`。成功的 `birdc configure`（或 `systemctl reload bird`）無論檔案是否變更，也會重新啟動所有被停掉的協定，並在 `Reconfiguring` 與 `Reconfigured` 之間記錄 `Enabling protocol NAME`。
