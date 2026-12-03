/** RIR and vendor-x mail (game `registry/index.ts`, `vendorx.ts`). */
export const systemMail = {
  "mail.rir.approved.subject": "[{app}] IPv{af} assignment approved: {prefix}",
  "mail.rir.approved.body": `Your request {app} has been approved. {prefix} is now registered to AS{asn}.

Before announcing it, create a {route} object and a ROA in the RIR portal:
upstreams and route servers build their prefix filters from IRR data and drop RPKI-invalid routes.

RIR Hostmaster`,
  "mail.rir.info.subject": "[{app}] More information needed",
  "mail.rir.info.body": `We cannot approve request {app} (an IPv{af} /{len}) as submitted.

Please reply in the RIR portal with a fuller justification (what the addresses are for, at least
40 characters), or ask for a smaller block: we assign at most twice what you already hold plus one
block (/{block}).

RIR Hostmaster`,
  "mail.vxRollback.subject": "{dev}: commit confirmed was not confirmed, rolled back",
  "mail.vxRollback.body": `The last commit on {host} was a 'commit confirmed' that nobody confirmed in time.
The previous configuration is active again (rollback 1 holds the unconfirmed one).

To keep a change after 'commit confirmed', run 'commit' again before the deadline.`,
} as const;
