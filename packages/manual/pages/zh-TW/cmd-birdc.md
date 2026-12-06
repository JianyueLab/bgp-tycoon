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
  show route [all] [for ADDRESS|PREFIX] [table NAME] [protocol NAME] [export NAME]
             [filtered] [where CONDITION]
                                     routes in BIRD's tables; all adds attributes
  show ospf neighbors [NAME]         OSPF neighbours
  show status                        version and router id
  configure [check]                  apply /etc/bird/bird.conf (check: only test it)
  enable NAME|all                    start again a protocol a route limit disabled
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

依路由表（`master4`、`master6`，接著是每種類型的第一個 ROA 表）列出 BIRD 的路由。每個前綴的最佳路由標有 `*`。括號內是協定、優先權，BGP 還會附上起源 AS 和起源代碼（`i` IGP、`e` EGP、`?` incomplete）。

- `for ADDRESS` 顯示涵蓋該位址的最長前綴：也就是路由器實際使用的路由。
- `protocol NAME` 只列出單一協定的路由。
- `export NAME` 列出 BIRD 經過匯出過濾器後送給 BGP 鄰居 NAME 的路由，也就是這個鄰居從你這裡收到的內容。
- `table NAME` 只列出一個表，例如 ROA 表：`show route table r4`。
- `filtered` 列出被匯入過濾器拒絕的路由，僅限設定了 `import keep filtered` 的 channel。
- `where CONDITION` 列出符合某個過濾器條件的路由，例如 `birdc 'show route where roa_check(r4, net, bgp_path.last) = ROA_INVALID'`。它必須放在行尾。shell 不接受沒有引號的 `(`，所以要用引號把整條命令括起來；birdc 會把各個參數接成一行命令。
- `all` 會加上屬性：`BGP.as_path`、`BGP.next_hop`、`BGP.local_pref`、`BGP.med`、`BGP.community` 以及 OSPF metric。

## show ospf neighbors {#show-ospf-neighbors}

列出每個 OSPF 鄰居的 router id、狀態（建立鄰接時為 `Full`）、介面和位址。

## configure {#configure}

`birdc configure` 會讀取 `/etc/bird/bird.conf`。成功時印出 `Reconfigured`。有錯誤時印出含行號和欄位的訊息，並保留舊設定。`configure check` 只測試檔案。`configure soft` 與 `configure` 相同。不支援讀取其他檔案（`configure "file"`）。

```text
root@br1:~# birdc configure check
root@br1:~# birdc show route for 212.103.174.1 all
root@br1:~# birdc show protocols all bit
```

## enable {#enable}

`birdc enable NAME` 會重新啟動被 action 為 `disable` 的路由數量上限關閉的 BGP protocol，並印出 `NAME: enabled`；BIRD 會記下 `Enabling protocol NAME`。如果鄰居送來的路由仍然太多，上限會再次把它關閉。其他 protocol 回答 `NAME: already enabled`。`enable all` 會對所有 protocol 執行。不支援 `disable` 和 `restart`。成功執行 `birdc configure`（或 `systemctl reload bird`）時，不論檔案是否改過，也會重新啟動所有這樣的 protocol，並在 `Reconfiguring` 與 `Reconfigured` 之間記下 `Enabling protocol NAME`。
