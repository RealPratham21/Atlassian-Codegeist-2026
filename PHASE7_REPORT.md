# Phase 7 — Asynchronous Collaboration, Findings and Evidence

## Delivery

The existing Forge development app now supports owner steps separated by browser closure or days. OpenMined PSI still runs only in the relevant owner's unlocked browser. Forge stores bounded opaque protocol envelopes for an attempt, with an eight-day expiry for a seven-day session. The client's PSI key remains encrypted in that account's local IndexedDB vault. The app resumes the next due step when the owner returns, unlocks the vault and opens the Datasets tab, including an interruption between session creation and the first message. Expired or lost-key attempts can retry once; a third attempt requires a new approved request scope.

Request creators can select an overlap indicator, unique intersection count, or computing-owner matched record references. The third option uses OpenMined's intersection-revealing mode. The browser maps returned positions to the exact normalized, filtered, deduplicated local input order and sends only approved references. It never infers the other owner's row references. The chosen operation, recipients, roles and intrinsic disclosures are in the scope each owner confirms. A material scope change resets consent.

Completion freezes version 1 of an evidence snapshot: identity, scope revision/digest, owner dataset versions and commitments, approvals, policies, protocol configuration and timestamps, and the recipient-scoped result. Review decisions and restricted work-item links append as separate activity. Completed requests cannot be revised or cancelled. Older completed findings remain available, although evidence snapshots are generated only for completions after Phase 7.

Findings and request details now distinguish a successful calculation from a favourable business decision. The supplier screening template recommends restricted investigation for a positive overlap. Generic requests make no template-specific business claim. The Overview, Approvals, Findings and Jira issue panel derive their labels from the same request state. Nonrecipients can see completion without receiving the result or evidence finding.

An originator can publish one deliberately outcome-free summary to the source Jira issue. Publication reserves the action and searches for its marker before writing, so a lost response can be retried without another comment. A reviewer or recipient can link an existing review issue only when Jira reports an issue security level; the finding itself is not copied there. Jira calls use the acting user.

## Checks

- `npm test`: 42 passed, 0 failed.
- `npm run build --prefix static/hello-world`: passed.
- `forge lint -e development --approve MAJOR_VERSION_RULE`: no issues.
- Forge development deployment: version 4.2.0, with the existing Jira installation upgraded for `write:jira-work`.

## Manual acceptance path

1. Daniel creates a new request from FIN-1, selects the desired operation and recipients, and contributes his existing registered dataset. He may close his browser.
2. Emma opens the request later, reviews the precise scope, and contributes her registered dataset. Each owner opens Datasets and unlocks their own vault when needed. No simultaneous browser session is required.
3. Daniel returns when prompted. The remaining browser-local step resumes automatically. Check that the request, Overview and issue panel show the same completion status.
4. A named recipient opens Findings and verifies the approved outcome, applicable policy links and evidence. A nonrecipient should see completion without confidential result details.
5. Sarah records a review decision and, if relevant, links an existing Jira work item that has an issue security level. Daniel may publish the safe source-issue summary once.
6. Repeat with a generic CSV request using count and matched-reference operations. Confirm references identify only rows from the computing owner's dataset.

## Boundaries and limitations

- Browser-local PSI cannot progress while the required owner is offline or their vault is locked. This is asynchronous coordination, not unattended server-side computation.
- The computing owner inherently learns the exact intersection count and responding set size; the responding owner learns the computing set size. Matched-reference mode reveals the computing owner's matching positions, not the responding owner's rows. OpenMined's configured false-positive rate is `0.000001`.
- The output is a client-reported PSI computation, not an independently verified cryptographic proof. A compromised client could submit a false authorized result. Forge never receives raw datasets, recovery JSON or PSI private keys.
- A generic dataset owner must ensure their designated reference field does not itself contain a raw comparison identifier or other data outside the approved disclosure scope. The app rejects a reference field that is the same mapped field as the comparison identifier.
- At most two bounded attempts are permitted per approved revision. A lost local vault or stale attempt beyond that requires a new request and consent. The existing registered CSV/recovery backups remain necessary for restoring a lost local snapshot.
- The optional follow-up release of responding-owner row fields is not implemented. That requires a separate explicit owner-mediated disclosure. This phase links an existing restricted Jira review issue; it does not create one or automatically copy confidential findings to Jira.
- No Jira issue transition, payment release or business clearance is automated.
