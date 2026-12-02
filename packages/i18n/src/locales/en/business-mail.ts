/** Business mail (game `business/mails.ts`). */
export const businessMail = {
  "mail.enquiry.what.hosting": "We run a few racks of web and application servers and most of our traffic goes out to visitors.",
  "mail.enquiry.what.eyeball": "We sell home broadband in the city; most of our traffic comes in from the Internet to our subscribers.",
  "mail.enquiry.what.enterprise": "We need dependable Internet access for our offices and a few public services.",
  "mail.enquiry.subject": "Enquiry: {mbps} Mbps IP transit with BGP",
  "mail.enquiry.body": `Hello {company},

{what} We are looking for IP transit in City1 Datacenter:

  Expected traffic:   about {mbps} Mbps at peak
  BGP:                yes, we have our own AS (AS{asn}) and prefixes
  Delivery:           within {days} working days of signing
  Term:               {months} months

Could you send us a quote (port speed, commit, commit and burst price per Mbps, term, delivery time)?
We would like an answer by day {due}.

{name}`,
  "mail.counter.subject": "Re: Enquiry: {mbps} Mbps IP transit — counter-offer",
  "mail.counter.body": `Thank you for the quote. It is a little above what we hoped for. We can sign today at:

  Commit:  {commit} Mbps at {commitRate, money} per Mbps
  Burst:   {burstRate, money} per Mbps over commit (95th percentile)
  Port {port} Mbps, {months} months, delivery in {days} working days.

Accept it, or send us a new quote by day {due}.

{name}`,
  "mail.answer.subject": "Re: Enquiry: {mbps} Mbps IP transit",
  "mail.answer.decline": `Thank you for the quote, but we have decided to go with another provider.

{name}`,
  "mail.answer.expired": `We did not hear back from you in time and have signed with another provider.

{name}`,
  "mail.signed.subject": "Signed: {port} Mbps transit ({contract})",
  "mail.signed.body": `Good news: we accept your quote. Contract {contract} is signed:

  Port {port} Mbps, commit {commit} Mbps at {commitRate, money}, burst {burstRate, money}
  Term {months} months, delivery due day {due} (late delivery: {penalty, money} per working day)

Please send the Letter of Authorisation to the datacenter so our cross-connect to you can be ordered.
Your provisioning ticket is {ticket}.

{name}`,
  "mail.loa.subject": "LOA received: {name}, cross-connect {xc}",
  "mail.loa.body": `Hello,

We received {company}'s Letter of Authorisation for {name}. Their circuit is in our meet-me room as
cross-connect {xc}, not yet delivered to you.

Order it onto a free patch panel port in your racks from DCIM (a remote hands job). Then insert an optic in a
router port and patch it to that panel port.

City1 Datacenter NOC`,
  "mail.cabled.subject": "Our BGP details (AS{asn})",
  "mail.cabled.body": `Hello,

Our side of the cross-connect is lit. BGP details:

            IPv4               IPv6
  Link net  {link4} {link6}
  You       {you4} {you6}
  Us        {us4} {us6}

  Our AS:        AS{asn}
  Your AS:       AS{playerAsn}
  Our prefixes:  {prefix4}, {prefix6}

Our route objects and ROAs for both prefixes are in the IRR (origin AS{asn}). Please send us a full table
(or at least a default route) and announce our prefixes onwards.
{vx}
{name}`,
  "mail.cabled.vx": `
Our router is a vx-edge (vendor-x). For reference, our side of the session:

{snippet}

The policy names are ours; yours will differ.
`,
  "mail.live.subject": "We are live ({contract})",
  "mail.live.body": `Our sessions with you are up and we see your routes. Thank you!

We count the service as delivered from day {live}; billing starts then.{late, plural, =0 {} one { That was # working day late.} other { That was # working days late.}}

{name}`,
  "mail.cancel.subject": "Cancelled: {contract}",
  "mail.cancel.body": `Our port was due on day {due} and is still not working {late} working days later. We cannot wait any longer:
we cancel contract {contract} and have signed with another provider.

{name}`,
} as const;
