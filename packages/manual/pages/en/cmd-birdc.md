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

Lists BIRD's routes per table (`master4`, `master6`, then the first ROA table of each type). The best route for a prefix is marked `*`. In brackets are the protocol, the preference, and for BGP the origin AS and origin code (`i` IGP, `e` EGP, `?` incomplete).

- `for ADDRESS` shows the longest prefix that covers the address: the route the router uses.
- `protocol NAME` limits the list to one protocol.
- `export NAME` lists the routes BIRD sends to BGP neighbour NAME, after its export filter: what that neighbour receives from you.
- `table NAME` lists one table, for example a ROA table: `show route table r4`.
- `filtered` lists the routes import filters rejected, for channels with `import keep filtered`.
- `where CONDITION` lists the routes for which a filter condition holds, e.g. `birdc 'show route where roa_check(r4, net, bgp_path.last) = ROA_INVALID'`. It comes last on the line. Quote the whole command: the shell does not accept `(` unquoted, and birdc joins its arguments into one line.
- `all` adds attributes: `BGP.as_path`, `BGP.next_hop`, `BGP.local_pref`, `BGP.med`, `BGP.community` and the OSPF metric.

## show ospf neighbors

Lists each OSPF neighbour with its router id, state (`Full` when adjacent), interface and address.

## configure

`birdc configure` reads `/etc/bird/bird.conf`. On success it prints `Reconfigured`. On an error it prints the message with line and column and keeps the old configuration. `configure check` only tests the file. `configure soft` is the same as `configure`. Reading another file (`configure "file"`) is not supported.

```text
root@br1:~# birdc configure check
root@br1:~# birdc show route for 212.103.174.1 all
root@br1:~# birdc show protocols all bit
```

## enable

`birdc enable NAME` starts again a BGP protocol that a route limit with action `disable` shut down, and prints `NAME: enabled`; BIRD logs `Enabling protocol NAME`. If the neighbour still sends too many routes, the limit shuts it down again. Any other protocol answers `NAME: already enabled`. `enable all` does it for every protocol. `disable` and `restart` are not supported. A successful `birdc configure` (or `systemctl reload bird`) also starts every such protocol again, changed file or not, and logs `Enabling protocol NAME` between `Reconfiguring` and `Reconfigured`.
