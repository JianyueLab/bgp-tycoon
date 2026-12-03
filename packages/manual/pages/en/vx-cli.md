---
title: vendor-x CLI
section: vendor-x reference
order: 1
topics: vendor-x, vx, junos, configure, commit-confirmed, rollback
---
`vendor-x` is the second device personality, a command line in the style of Junos. The [vx-edge](ds-vx-edge.md) runs it. You reach it like any router: `ssh cr1` from a [Terminal](app-terminal.md) tab. There is no shell: you change the configuration with commands, and it takes effect when you commit it. Files in `/var/tmp` let you write a configuration in the [editor](app-editor.md) and load it; see [Files](#files).

## Modes

The CLI has two modes, and the prompt shows which one you are in:

|Prompt|Mode|What you do there|
|---|---|---|
|`noc@cr1>`|operational|look at the router: `show bgp summary`, `show route`, `ping`, `traceroute`|
|`noc@cr1#`|configuration|change the candidate configuration and commit it|

`configure` enters configuration mode; `exit` leaves it. In configuration mode every command is followed by a line that shows where you are in the [hierarchy](vx-hierarchy.md), for example `[edit]` at the top or `[edit protocols bgp group bit]` after an `edit`.

```text
noc@cr1> configure
Entering configuration mode

[edit]
noc@cr1#
```

## Operational commands

|Command|What it does|
|---|---|
|`configure`|Enter configuration mode|
|`show bgp summary`|BGP sessions and route counts; see [show commands](vx-show.md)|
|`show route [destination] [exact] [protocol P] [table T]`|The routing table|
|`show ospf neighbor`, `show ospf3 neighbor`|OSPF adjacencies|
|`show interfaces terse [name]`|Interfaces, their state and addresses|
|`show configuration [statement]`|The committed configuration; pipe it to `display set` for set commands|
|`show system commit`|Commit history|
|`show version`|Host name, model and software|
|`ping ADDRESS [count N] [source ADDRESS]`|Five pings unless `count` says otherwise|
|`traceroute ADDRESS [source ADDRESS]`|The path to an address|
|`clear bgp neighbor [ADDRESS]`|Resets the BGP session with that neighbor, or every session; prints nothing. A session a `prefix-limit teardown` keeps `Idle` reconnects|
|`file list`, `file show FILE`|Files in `/var/tmp`|
|`file edit FILE`|Open a file in `/var/tmp` in the editor, inside the Terminal tab (a new file when it does not exist)|
|`help`|A short list of commands|
|`exit`, `quit`|Log out|

Keywords can be shortened as long as they stay unambiguous: `sh bgp sum` is `show bgp summary`. A word the CLI does not know is marked with `^` under it:

```text
noc@cr1> shwo version
        ^
unknown command.
```

## Configuration commands

|Command|What it does|
|---|---|
|`set STATEMENT`|Add a statement, or change the value of one|
|`delete STATEMENT`|Remove a statement and everything under it; `delete` alone empties the level you are at|
|`edit STATEMENT`|Move down to a level of the hierarchy; later `set` and `delete` are relative to it|
|`up [N]`, `top`|Move up one (or N) levels, or to the top|
|`show [STATEMENT]`|The candidate configuration, from where you are|
|`show` piped to `compare`|What the candidate changes against the committed configuration|
|`show` piped to `display set`|The candidate as `set` commands|
|`commit check`|Check the candidate without applying it|
|`commit`|Check and apply the candidate|
|`commit confirmed [N]`|Apply it, and roll it back unless confirmed within N working days|
|`commit and-quit`|Commit and leave configuration mode|
|`rollback [N]`|Load an earlier configuration into the candidate|
|`load set FILE`|Apply the `set` and `delete` commands in a file to the candidate|
|`save FILE`|Write the candidate to a file as `set` commands|
|`run COMMAND`|Run an operational command, e.g. `run show bgp summary`|
|`exit`|Back to the top, or out of configuration mode from the top; `exit configuration-mode` leaves at once|

```text
[edit]
noc@cr1# edit protocols bgp group bit

[edit protocols bgp group bit]
noc@cr1# set peer-as 25834

[edit protocols bgp group bit]
noc@cr1# top
```

## Candidate and committed configuration

The router runs its **committed** configuration. `set` and `delete` only change the **candidate**, a copy you edit. Nothing on the network changes until `commit`. There is one candidate per router, shared by every Terminal tab, and it survives leaving configuration mode: `configure` tells you when it holds uncommitted changes.

`commit` first checks the whole candidate. If something is missing or wrong, it prints every problem with the hierarchy level it belongs to and changes nothing:

```text
noc@cr1# commit
[edit protocols bgp group bit] 'peer-as' is required
error: configuration check-out failed
```

`commit check` runs the same checks without applying anything.

## Commit history and rollback

Each commit keeps the configuration it replaced: up to 20, newest first. `show system commit` lists them. `rollback 1` loads the configuration before the last commit into the candidate, `rollback 2` the one before that, and so on; `rollback` or `rollback 0` throws away your uncommitted changes. A rollback is a candidate like any other: look at it with `show | compare` and apply it with `commit`.

## commit confirmed

`commit confirmed N` applies the candidate at once, but only on trial. Confirm it by running `commit` again within N working days (default 1: the same day). If nobody does, the next morning the router goes back to the configuration it had before, and you get a mail. Use it for changes that could cut you off, such as a new import policy on your only upstream.

## Help and completion

End a line with `?` to see what can come next:

```text
noc@cr1# set protocols bgp group bit type ?
Possible completions:
  internal
  external
```

Tab completes commands, keywords and fixed values. Up and Down walk through the session's history.

## Errors

A `set` the hierarchy does not allow is refused with the level, the word and what was expected:

```text
noc@cr1# set protocols bgp grop bit
[edit protocols bgp]
  'grop'
    syntax error, expecting <statement>
```

Real vendor-x statements that the game does not model, such as `protocols isis` or `firewall`, say `not supported by the game`. See [differences from linux-bird](vx-differences.md).

## Files

Each vendor-x router has a `/var/tmp` directory for configuration files. A file name without a `/` means a file there; files elsewhere are refused.

- `file edit cr1.set` opens the file in the [editor](app-editor.md) in the same tab, with vendor-x highlighting. Save it with `:w` (or Ctrl+S) and quit with `:q` to get back to the CLI.
- `load set cr1.set` (configuration mode) reads the file line by line. Each line is a `set` or `delete` command, from the top of the hierarchy; blank lines and lines starting with `#` are skipped. If any line is wrong, nothing is loaded and the error names the line. Then look at the result with `show | compare` and `commit` it.
- `save cr1.set` writes the candidate to the file as `set` commands: a starting point for the next edit.
- `file show cr1.set` prints a file, and `file list` lists them.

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
