/** DDoS mitigation (M6 Task 5): RFC 7999 blackholing honoured by the AI upstreams, and scrubbing bought from them. */
export * from "./types.ts";
export { BLACKHOLE, NO_EXPORT, blackholeRule, blackholed, blackholedText, discarding, withBlackholing } from "./blackhole.ts";
export { SCRUB_DAYS, SCRUB_FEE, orderScrubbing, scrubbed, scrubbingView, type ScrubbingView } from "./scrubbing.ts";
