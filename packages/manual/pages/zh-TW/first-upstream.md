---
title: 實作導覽 - 你的第一個上游
section: Getting started
order: 2
topics: tutorial, walkthrough
---
這份導覽示範在 `linux-bird` 路由器上，與 transit（上游網際網路接入）供應商建立 BGP 會話的一般做法。這裡的位址只是範例；請使用供應商郵件中提供的位址。

假設供應商已把他們的路由器接到你的 `eth1`，並寄給你：

- 他們這端的鏈路位址：`212.103.28.48` 與 `2a00:9e8:11c::30`，分別在 /31 和 /127 上，
- 你這端：`212.103.28.49` 與 `2a00:9e8:11c::31`，
- 他們的 AS 號碼：25834。

你自己的 AS 是 207257，要宣告 `185.232.112.0/24` 和 `2a0e:b7c0:100::/48`。

## 1. 登入 {#1-log-in}

開啟[終端機](app-terminal.md)。第一個分頁是你的工作站。用 `ssh` 登入路由器：

```text
workstation$ ssh br1
root@br1:~#
```

## 2. 為介面設定位址 {#2-give-the-interfaces-addresses}

介面位址寫在 `/etc/systemd/network` 下的 systemd-networkd 檔案中。請參閱 [networkd 參考](networkd.md)。為 `eth1` 建立或編輯一個檔案：

```text
root@br1:~# vi /etc/systemd/network/10-eth1.network
```

```networkd 10-eth1.network
[Match]
Name=eth1

[Network]
Address=212.103.28.49/31
Address=2a00:9e8:11c::31/127
```

用同樣的方式為回環介面設定路由器自己的位址，然後套用檔案並檢查結果：

```text
root@br1:~# networkctl reload
root@br1:~# ip -br addr
root@br1:~# ping -c 3 212.103.28.48
```

如果 ping 失敗，用 `ip link` 確認鏈路已啟用。顯示 `NO-CARRIER` 的鏈路有實體問題：請參閱[接線](dc-cabling.md)。

## 3. 設定 BIRD {#3-configure-bird}

路由設定在 `/etc/bird/bird.conf`。下面這份設定會把你的前綴宣告給供應商，並接受他們送來的一切：

```bird
router id 185.232.112.1;

protocol device {}
protocol kernel { ipv4 { export all; }; }
protocol kernel { ipv6 { export all; }; }

# Hold your aggregates in the routing table so BGP has something to announce.
protocol static {
  ipv4;
  route 185.232.112.0/24 blackhole;
}

protocol static static6 {
  ipv6;
  route 2a0e:b7c0:100::/48 blackhole;
}

protocol bgp bit {
  local as 207257;
  neighbor 212.103.28.48 as 25834;
  ipv4 { import all; export where source = RTS_STATIC; };
}

protocol bgp bit6 {
  local as 207257;
  neighbor 2a00:9e8:11c::30 as 25834;
  ipv6 { import all; export where source = RTS_STATIC; };
}
```

`blackhole` 路由是常見的技巧。它們把整個彙總前綴放進路由表，讓 BGP 能匯出，同時丟棄送往你尚未使用位址的流量。通往實際主機的更細路由仍會勝出。

匯出過濾器很重要。沒有它，BIRD 不會向 eBGP 鄰居匯出任何東西（[RFC 8212](bird-bgp.md#import-and-export-defaults)）。若用 `export all`，你還會把從供應商學到的一切重新宣告回網際網路，等於替別人當 transit。只匯出你自己的前綴。

## 4. 套用並檢查 {#4-apply-and-check}

```text
root@br1:~# birdc configure
root@br1:~# birdc show protocols
root@br1:~# birdc show route
```

`birdc configure` 會先檢查檔案。有錯誤時，它會印出行號和欄位，並讓舊設定繼續運作。會話顯示 `Established` 後，測試通往網際網路的路徑：

```text
root@br1:~# traceroute 212.103.174.1
```

## 5. 第二個上游 {#5-a-second-upstream}

在 `eth2` 接上第二個供應商時，再加兩個會話。若要讓出站流量偏好某一個供應商，就在匯入過濾器中提高其路由的 local preference：

```bird
router id 185.232.112.1;

protocol device {}
protocol kernel { ipv4 { export all; }; }

protocol static {
  ipv4;
  route 185.232.112.0/24 blackhole;
}

filter from_b {
  bgp_local_pref = 200;
  accept;
}

protocol bgp bit {
  local as 207257;
  neighbor 212.103.28.48 as 25834;
  ipv4 { import all; export where source = RTS_STATIC; };
}

protocol bgp cft {
  local as 207257;
  neighbor 213.187.63.48 as 44527;
  ipv4 { import filter from_b; export where source = RTS_STATIC; };
}
```

除非過濾器修改，路由的 local preference 都是 100，數值最高者勝出。請參閱 [BGP](bgp.md#best-path-selection)。
