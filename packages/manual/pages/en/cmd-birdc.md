---
title: birdc
section: Command reference
order: 10
topics: birdc
---
`birdc` sends one command to the running BIRD and prints its reply. Interactive mode is not supported; always give the command on the line.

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

## show protocols

```text
root@br1:~# birdc show protocols
BIRD 2.15 ready.
Name       Proto      Table      State  Since         Info
device1    Device     ---        up     00:00:00
static1    Static     ---        up     00:00:00
bit BGP        ---        up     00:00:00      Established
```

For BGP the Info column shows the session state, and the reason when it is not up. See [BGP](bgp.md#session-states). `show protocols all NAME` adds the neighbour address and AS, the neighbour's router id, the last error, and per channel the filters and route counts. For an RPKI cache it shows the cache state; see [RPKI in BIRD](bird-rpki.md#seeing-invalid-routes).

## show route

Lists BIRD's routes per table (`master4`, `master6`, then the first ROA table of each type). The best route for a prefix is marked `*`. In brackets are the protocol, the preference, and for BGP the origin AS and origin code (`i` IGP, `e` EGP, `?` incomplete). OSPF routes show ` I` (inside the area) or ` IA` (from another area), the preference and metric, and the router id of the router that advertised them.

- `for ADDRESS` (or `for PREFIX`) shows the longest prefix that covers it: the route the router uses.
- A prefix alone shows only that network, or `Network not found`. An address alone is a syntax error.
- `protocol NAME` limits the list to one protocol.
- `export NAME` lists the routes BIRD sends to BGP neighbour NAME, after its export filter: what that neighbour receives from you.
- `table NAME` lists one table, for example a ROA table: `show route table r4`.
- `filtered` lists the routes import filters rejected, for channels with `import keep filtered`.
- `count` prints only how many, per table: `X of Y routes for Z networks`, the routes shown of the routes in the table, then a total over several tables.
- `where CONDITION` lists the routes for which a filter condition holds, e.g. `birdc 'show route where roa_check(r4, net, bgp_path.last) = ROA_INVALID'`. It comes last on the line. Quote the whole command: the shell does not accept `(` unquoted, and birdc joins its arguments into one line.
- `all` adds attributes: `BGP.as_path`, `BGP.next_hop`, `BGP.local_pref`, `BGP.med`, `BGP.community` and the OSPF metric.

## show ospf

- `show ospf neighbors [NAME]` lists each OSPF neighbour with its router id, priority, state and role, interface and address. Adjacent neighbours are `Full`. On a switch, two routers that are neither DR nor BDR stay `2-Way`, which is normal; see [OSPF](ospf.md#broadcast-segments).
- `show ospf interface [NAME]` shows each OSPF interface: its type (`ptp` for a cable to a router, `broadcast` for a switch or a loopback), area, state (`PtP`, `DR`, `Backup`, `DROther`, `Loopback`), priority and cost, and on broadcast interfaces the DR and BDR.
- `show ospf state [NAME]` prints the link-state database of each area: every router it reaches, with its distance and its links (`router`, `network`, `stubnet`, and `xnetwork` for routes an area border router summarises into the area), and every switch segment with its DR. `show ospf topology [NAME]` is the same without stub networks and summaries.

## show interfaces

`show interfaces` lists the interfaces BIRD knows through its device protocol: state, index, flags, MTU, and every address with its scope; `Preferred` marks the address BIRD uses for that family. `show interfaces summary` prints one line per interface with the preferred IPv4 and IPv6 address. Without `protocol device` the list is empty.

```text
root@br1:~# birdc show interfaces summary
root@br1:~# birdc show ospf interface
```

## configure

`birdc configure` reads `/etc/bird/bird.conf`. On success it prints `Reconfigured`. On an error it prints the message with line and column and keeps the old configuration. `configure check` only tests the file. `configure soft` is the same as `configure`. Reading another file (`configure "file"`) is not supported.

```text
root@br1:~# birdc configure check
root@br1:~# birdc show route for 212.103.174.1 all
root@br1:~# birdc show protocols all bit
```

## enable, disable, restart, reload

- `birdc disable NAME` stops a protocol: BIRD withdraws its routes, a BGP neighbour sees `Administrative shutdown`, and `show protocols` shows it `down`. It stays down until `birdc enable NAME`, a successful `birdc configure`, or `systemctl restart bird`.
- `birdc enable NAME` starts a protocol again: one you disabled, one a route limit with action `disable` shut down, or one `disable after error` stopped. It prints `NAME: enabled`; any other protocol answers `NAME: already enabled`.
- `birdc restart NAME` restarts a protocol: a BGP session drops and comes back, and the Since column shows the restart.
- `birdc reload [in|out] NAME` runs the protocol's filters again. The game already reruns every filter whenever something changes, so this only prints `NAME: reloading`.

`all` instead of a name acts on every protocol. Each command logs a line in `/var/log/bird.log`, such as `Disabling protocol NAME`. A successful `birdc configure` (or `systemctl reload bird`) also starts every disabled protocol again, changed file or not, and logs `Enabling protocol NAME` between `Reconfiguring` and `Reconfigured`.
