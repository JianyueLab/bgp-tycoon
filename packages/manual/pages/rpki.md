---
title: RPKI
section: Concepts
order: 4
topics: rpki, roa
---
BGP believes what it is told. Any network can announce any prefix, by mistake or on purpose, and pull in traffic meant for someone else. This is called a hijack.

RPKI (Resource Public Key Infrastructure) lets the holder of an address block publish signed statements, called ROAs (Route Origin Authorisations). A ROA says: this prefix, up to this maximum length, may be originated by this AS.

Networks that validate routes compare each announcement with the published ROAs:

|State|Meaning|
|---|---|
|valid|a ROA covers the prefix, the length is within the maximum, and the origin AS matches|
|invalid|a ROA covers the prefix, but the origin AS or the length does not match|
|not found|no ROA covers the prefix|

Many networks drop invalid routes. Two consequences follow:

- Create ROAs for every prefix you announce, so others can drop hijacks of your space.
- When you announce a more specific prefix than your ROA's maximum length allows, validating networks will drop it. Update the ROA before announcing.

## In the game

ROAs are created in the RIR portal in the [Browser](app-browser.md). Your upstreams and the IX route servers validate what you send them against the ROAs and drop invalid routes, so a wrong ROA takes your prefix off the Internet at once. The `linux-bird` routers in the game do not validate routes themselves: `protocol rpki`, ROA tables and `roa_check` are not supported. See [Unsupported BIRD features](bird-unsupported.md#rpki) and [RIR and IRR](registry.md).
