# Private Match privacy policy

**Developer:** RealPratham21, the owner of the [Private Match source repository](https://github.com/RealPratham21/Atlassian-Codegeist-2026). **Support and privacy requests:** [GitHub Issues](https://github.com/RealPratham21/Atlassian-Codegeist-2026/issues). Do not post personal data, banking details, CSV files, recovery files, or secrets in a public issue; request a private follow-up channel instead.

## Data used

Private Match reads Jira work items and user information that the signed-in user can access, including issue descriptions, links, status, project and participant details. It can post a user-requested, outcome-free verification comment to a Jira issue. For contextual recommendations, it reads accessible Confluence policy pages, their titles, text, URLs and versions, and Teamwork Graph user, team and project relationships. The optional Rovo agent receives user prompts and uses app actions to analyze accessible context, prepare drafts, show request progress and explain findings authorized for that user. Atlassian operates Jira, Confluence, Teamwork Graph, Rovo and Forge under its own terms and privacy notices.

## Data stored by the app

Forge storage holds dataset registry metadata: owner account ID, optional team ID/name, dataset name and description, CSV column mappings and filters, row counts, versions, timestamps and a keyed integrity commitment. Names, descriptions, headers and filter values may themselves contain personal or confidential information if entered by a user. Forge does **not** receive the original CSV, its raw rows or the recovery secret during registration.

Forge also holds verification requests and member summaries: creator, owner, reviewer and recipient account IDs and display names; Jira issue keys; purpose, shared summary, selected dataset IDs/versions, scope, consent, policy links/versions, status and timestamps. Request activity records contain actor account IDs, actions and times. Authorized findings and evidence snapshots include the approved result, scope, participant/contribution metadata and review decisions. Depending on the selected output, a result may include an overlap indicator, intersection count or **computing owner's own matched record references**. References must not be treated as anonymous data. Forge temporarily holds bounded, opaque PSI protocol messages for the browser-to-browser workflow.

Each owner's browser stores encrypted CSV snapshots, recovery material and temporary PSI key material in its local IndexedDB vault. The vault uses a passphrase-derived key and AES-GCM encryption; the passphrase is not saved by the app. The downloaded recovery JSON contains a secret, and the original CSV and downloaded backups are managed by the owner outside the vault. Losing the passphrase or backups can make an existing snapshot unusable.

## Comparison and disclosure

After both owners confirm the scope, OpenMined Private Set Intersection runs in their browsers. Forge relays protocol messages and stores only the approved output, not the owners' raw comparison sets. Named result recipients can view the finding. Other authorized request participants may view progress without the result. The computing owner necessarily learns the exact intersection count and responding-set size; the responding owner learns the computing-set size. Matched-reference mode reveals only the computing owner's row references, not the responding owner's rows. A positive result requires human review and is not proof of wrongdoing or a compliance decision.

## Retention, deletion, logs and transfers

PSI protocol messages have an eight-day Forge storage expiry and are also removed by normal completion, failure or retry paths. Requests, dataset metadata, findings, review decisions and activity history have **no automatic time-based deletion**. Archiving a dataset or closing a request retains its history. The request activity list is bounded to its latest 100 entries, but this is not a retention period. The app currently has no user-facing deletion or export flow, no automatic personal-data erasure/refresh flow, and no automatic purge of a browser's saved dataset snapshots. Clearing browser site data removes local vault entries on that device; it does not remove Forge records or downloaded files. Contact support about a privacy request without putting sensitive details in a public issue.

The application does not deliberately log raw CSV contents, recovery secrets or PSI private keys. Atlassian/Forge may retain platform and operational logs under their own policies. The app declares no external egress or third-party storage endpoint: app data is processed in the user's browser and Atlassian's Forge and product services. Rovo prompts and action outputs are processed through Atlassian's Rovo service. Users should avoid placing confidential values in Jira issues, prompts, dataset names or support tickets.

## Limits and evaluation

Security depends on Atlassian account permissions, honest participant choices, a trusted browser/device, retained recovery material and the integrity of the client running PSI. The dataset commitment checks exact bytes against registration; it does not establish that the data is genuine, complete or current. PSI uses a configured false-positive rate of `0.000001`. The stored finding is reported by the computing browser, with no independent cryptographic proof of correct execution. The app has no compliance certification. The `judge-demo` files contain invented identifiers for evaluation; testers should use them instead of real banking or payroll records.

**Atlassian user privacy status:** The app persists account IDs and display names. Atlassian's [Forge user privacy guide](https://developer.atlassian.com/platform/forge/user-privacy-guidelines/) requires periodic personal-data reporting and handling of erase/refresh responses for stored user data. That reporting and erasure flow is **not implemented** in this version; this policy does not imply that it is.
