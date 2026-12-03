---
title: vendor-x CLI
section: vendor-x reference
order: 1
topics: vendor-x, vx, junos, configure, commit-confirmed, rollback
---
`vendor-x` 是第二種設備系統，一種 Junos 風格的命令列。[vx-edge](ds-vx-edge.md) 執行的就是它。登入方式跟其他路由器一樣：在[終端機](app-terminal.md)分頁中執行 `ssh cr1`。這裡沒有 shell：你用指令修改設定，在 commit 之後才生效。`/var/tmp` 中的檔案讓你能在[編輯器](app-editor.md)中撰寫設定再載入；請參閱[檔案](#files)。

## 模式 {#modes}

CLI 有兩種模式，提示字元會顯示你目前所在的模式：

|提示字元|模式|可以做什麼|
|---|---|---|
|`noc@cr1>`|操作模式|查看路由器：`show bgp summary`、`show route`、`ping`、`traceroute`|
|`noc@cr1#`|設定模式|修改候選設定並 commit|

`configure` 進入設定模式；`exit` 離開。在設定模式中，每個指令之後都會有一行顯示你在[階層](vx-hierarchy.md)中的位置，例如頂層的 `[edit]`，或 `edit` 之後的 `[edit protocols bgp group bit]`。

```text
noc@cr1> configure
Entering configuration mode

[edit]
noc@cr1#
```

## 操作指令 {#operational-commands}

|指令|功能|
|---|---|
|`configure`|進入設定模式|
|`show bgp summary`|BGP 會話與路由數量；請參閱 [show 指令](vx-show.md)|
|`show route [destination] [exact] [protocol P] [table T]`|路由表|
|`show ospf neighbor`、`show ospf3 neighbor`|OSPF 鄰接關係|
|`show interfaces terse [name]`|介面及其狀態與位址|
|`show configuration [statement]`|已 commit 的設定；用管線接 `display set` 可得到 set 指令|
|`show system commit`|commit 歷史|
|`show version`|主機名稱、型號和軟體|
|`ping ADDRESS [count N] [source ADDRESS]`|除非以 `count` 指定，否則 ping 五次|
|`traceroute ADDRESS [source ADDRESS]`|通往某位址的路徑|
|`clear bgp neighbor [ADDRESS]`|重設與該鄰居的 BGP 會話，或所有會話；不印出任何內容。被 `prefix-limit teardown` 維持在 `Idle` 的會話也會重新連線|
|`file list`、`file show FILE`|`/var/tmp` 中的檔案|
|`file edit FILE`|在終端機分頁內的編輯器中開啟 `/var/tmp` 中的檔案（不存在時建立新檔）|
|`help`|簡短的指令清單|
|`exit`、`quit`|登出|

關鍵字只要不產生歧義就可以縮寫：`sh bgp sum` 就是 `show bgp summary`。CLI 不認得的字，下方會以 `^` 標出：

```text
noc@cr1> shwo version
        ^
unknown command.
```

## 設定指令 {#configuration-commands}

|指令|功能|
|---|---|
|`set STATEMENT`|新增陳述式，或修改其值|
|`delete STATEMENT`|移除陳述式及其下的一切；單獨的 `delete` 會清空目前所在的層級|
|`edit STATEMENT`|往下移到階層中的某一層；之後的 `set` 和 `delete` 都相對於它|
|`up [N]`、`top`|往上一層（或 N 層），或回到頂層|
|`show [STATEMENT]`|從目前位置顯示候選設定|
|`show` 用管線接 `compare`|候選設定相對於已 commit 設定的變更|
|`show` 用管線接 `display set`|以 `set` 指令呈現候選設定|
|`commit check`|檢查候選設定但不套用|
|`commit`|檢查並套用候選設定|
|`commit confirmed [N]`|套用，若 N 個工作日內未確認就回復|
|`commit and-quit`|commit 並離開設定模式|
|`rollback [N]`|把較早的設定載入候選設定|
|`load set FILE`|把檔案中的 `set` 和 `delete` 指令套用到候選設定|
|`save FILE`|把候選設定以 `set` 指令寫入檔案|
|`run COMMAND`|執行操作指令，例如 `run show bgp summary`|
|`exit`|回到頂層，在頂層時則離開設定模式；`exit configuration-mode` 會直接離開|

```text
[edit]
noc@cr1# edit protocols bgp group bit

[edit protocols bgp group bit]
noc@cr1# set peer-as 25834

[edit protocols bgp group bit]
noc@cr1# top
```

## 候選設定與已 commit 設定 {#candidate-and-committed-configuration}

路由器執行的是**已 commit**的設定。`set` 和 `delete` 只會改變**候選**設定，也就是你編輯的副本。在 `commit` 之前，網路上什麼都不會改變。每台路由器只有一份候選設定，由所有終端機分頁共用，離開設定模式後也會保留：候選設定中有未 commit 的變更時，`configure` 會提醒你。

`commit` 會先檢查整份候選設定。若有缺漏或錯誤，它會列出每個問題及其所屬的階層層級，且不做任何變更：

```text
noc@cr1# commit
[edit protocols bgp group bit] 'peer-as' is required
error: configuration check-out failed
```

`commit check` 執行同樣的檢查，但不套用任何東西。

## Commit 歷史與 rollback {#commit-history-and-rollback}

每次 commit 都會保留被取代的設定：最多 20 份，最新的在前。`show system commit` 會列出它們。`rollback 1` 把上次 commit 之前的設定載入候選設定，`rollback 2` 載入再前一份，依此類推；`rollback` 或 `rollback 0` 會捨棄你未 commit 的變更。rollback 的結果跟其他候選設定一樣：用 `show | compare` 查看，用 `commit` 套用。

## commit confirmed {#commit-confirmed}

`commit confirmed N` 會立即套用候選設定，但只是試用。請在 N 個工作日內（預設 1：當天）再執行一次 `commit` 來確認。若沒有人確認，隔天早上路由器就會回到先前的設定，你也會收到一封郵件。可能讓你失去連線的變更，例如在唯一的上游上套用新的匯入政策，就用這個指令。

## 說明與自動完成 {#help-and-completion}

在行尾輸入 `?` 可查看接下來能輸入什麼：

```text
noc@cr1# set protocols bgp group bit type ?
Possible completions:
  internal
  external
```

Tab 可自動完成指令、關鍵字和固定值。上、下方向鍵可瀏覽本次連線的指令歷史。

## 錯誤 {#errors}

階層不允許的 `set` 會被拒絕，並顯示層級、出錯的字和預期的內容：

```text
noc@cr1# set protocols bgp grop bit
[edit protocols bgp]
  'grop'
    syntax error, expecting <statement>
```

真正 vendor-x 有、但遊戲沒有模擬的陳述式，例如 `protocols isis` 或 `firewall`，會顯示 `not supported by the game`。請參閱[與 linux-bird 的差異](vx-differences.md)。

## 檔案 {#files}

每台 vendor-x 路由器都有一個存放設定檔的 `/var/tmp` 目錄。不含 `/` 的檔名就是指該目錄中的檔案；其他位置的檔案會被拒絕。

- `file edit cr1.set` 會在同一個分頁的[編輯器](app-editor.md)中開啟檔案，並套用 vendor-x 語法標示。用 `:w`（或 Ctrl+S）儲存，再用 `:q` 離開，就會回到 CLI。
- `load set cr1.set`（設定模式）會逐行讀取檔案。每一行都是從階層頂層開始的 `set` 或 `delete` 指令；空行和以 `#` 開頭的行會略過。只要有任何一行錯誤，就什麼都不載入，錯誤訊息會指出是哪一行。之後用 `show | compare` 查看結果，再 `commit`。
- `save cr1.set` 把候選設定以 `set` 指令寫入檔案：可作為下次編輯的起點。
- `file show cr1.set` 印出檔案內容，`file list` 列出所有檔案。

```text
noc@cr1> file edit cr1.set
noc@cr1> configure
Entering configuration mode

[edit]
noc@cr1# load set cr1.set
load complete

[edit]
noc@cr1# show | compare
```
