# Compliance

> **Not legal advice.** This document describes what the software enforces. It does not say what the law requires of any particular sender. The privacy policy, terms and SMS terms in the app are **placeholders**. Counsel must review them, and must review this whole program (TCPA, CTIA guidelines, carrier A2P 10DLC policies, state mini-TCPA laws, GDPR/CCPA where relevant) before anyone sends a real message.

## What the product enforces

### Consent capture

- **SMS consent stands alone.** It is its own checkbox, never pre-checked, and never a condition of getting content. Server-side policy (`applyPolicy`) rebuilds the checkbox and the disclosure on every save. Neither AI output nor manual edits can remove them, pre-check them or reword them.
- **The disclosure** names the brand, the message frequency and that "Msg & data rates may apply". It explains STOP and HELP and links to the workspace's privacy policy and SMS terms. The text comes from the workspace and newsletter configuration.
- **Evidence is append-only.** Every opt-in, confirmation and opt-out writes a `consent_events` row. Each row holds:
  - the exact disclosure and checkbox text shown;
  - the widget version;
  - the page URL, with query strings reduced to UTM parameters;
  - a hashed IP and the user agent;
  - a timestamp.

  Database triggers reject updates and deletes.
- **Double opt-in** (on by default). The subscriber stays `pending` until they reply Y/YES to a confirmation text. Pending subscribers never receive issues.
- **Imported contacts are never texted on the strength of the import.** The importer must attest to how the list was collected, and imported rows become eligible only after the person opts in themselves.
- **Email.** It is stored as contact/CRM data. Signal does not send marketing email.

### Opt-out and help

- These keywords are honored immediately, across every newsletter in the workspace:
  - STOP, STOPALL, STOP ALL
  - UNSUBSCRIBE, CANCEL, END, QUIT, REVOKE
  - OPTOUT, OPT OUT

  An opt-out writes a hashed suppression entry, ends any running automations and cancels queued messages for that number.
- **HELP and INFO** are answered by Twilio's opt-out management (Default or Advanced Opt-Out), configured with the customer's help text in their Twilio account. Signal records them but does not send a second reply.
- **Free-form opt-outs** such as "please stop texting me" aren't handled by carriers. Signal suppresses them automatically and flags them for review.
- **START, UNSTOP and SUBSCRIBE** restore a known number's existing subscriptions and lift its suppression, recording a consent event. They never create new subscribers.
- Twilio sends the STOP/START confirmations. Signal syncs the suppression state and never sends duplicates.
- **Issues** get "Reply STOP to opt out." appended unless the body already contains equivalent language.
- **Suppression is checked twice:** when an issue is dispatched and again right before each message goes to the provider.

### Sending guardrails

- **Quiet hours.** Messages are deferred to 08:00–21:00 in the recipient's time zone. Workspaces can narrow that window but can't widen it.
- **Confirmed count.** Before any issue is scheduled, the sender types the exact eligible recipient count, and the audience is recalculated when the issue sends.
- **Pre-send review** flags:
  - public link shorteners and raw-IP links (blocking);
  - unknown merge fields;
  - spam-trigger phrasing and all-caps text;
  - length, Unicode encoding and segment cost;
  - unusually large audiences.
- **Abuse limits.** Sending pauses automatically when opt-out rates or failure rates cross thresholds. Platform admins can pause any workspace.
- **Live sends need all of these:**
  - the `FEATURE_LIVE_SMS` release flag;
  - a sender approved for A2P 10DLC (BYO Twilio);
  - an active subscription.
- **US numbers only for now.** Non-US numbers are skipped and reported.

### Data rights

- **Export.** Subscribers can be exported as CSV, and exports are audited.
- **Erasure** clears the subscriber's personal fields, rendered message bodies, signup URLs, tags and CRM mappings. Hashed SMS and email suppressions stay, so the person is never re-added. Consent events stay as hashed evidence. Every erasure is audited.
- **The website SDK** sets no cookies and does no fingerprinting or cross-site tracking. Its storage is first-party and can be limited to the session or turned off.

## What still needs a human

| Item | Owner |
| --- | --- |
| Review and replace the placeholder Privacy Policy, Terms and SMS Terms | Counsel |
| Confirm the disclosure template satisfies CTIA and carrier requirements for each use case | Counsel / compliance |
| A2P 10DLC brand and campaign registration (in each customer's Twilio account) | Customer, with guidance |
| Decide the data-retention periods for messages, events and logs, then implement scheduled purges | Product + counsel |
| DPA and subprocessor list (hosting, Twilio, Stripe, Anthropic, HubSpot) | Counsel |
| Decide whether to support non-US numbers and the consent rules that come with them | Product + counsel |
| A process for handling consent disputes and evidence requests | Operations |
