# Phase 8 — Complete Rovo integration

## Implementation

- Extended the existing Forge Rovo agent into the Private Match assistant. Its instructions distinguish sourced facts from suggestions and keep consent, dataset access, cryptography, publication and business decisions in the app.
- Added six functional actions: analyze a Jira work item; discover named participant candidates; prepare a structured proposal; create a private draft after review; list pending actions or read request progress; and read a recipient-authorized finding with bounded evidence and policy summaries.
- Reused the Jira, Confluence, Teamwork Graph, recommendation and collaboration services. Issue and policy reads run as the invoking user. Rovo identity comes from Forge's function context. Every request and finding read is checked again by the collaboration service.
- The draft action validates two distinct owners, a supported operation, two contribution requirements, a computing owner who can receive the result, named recipients, Jira access and exact proposal digest. It creates a workflow 2 **private draft**. The initiator must use **Share request** in Private Match; owners still choose datasets and consent there.
- The Jira issue panel and workspace now open this same agent with a bounded issue key or request ID. A validated workspace URL is registered so actions can return a request link. The workspace opens the linked request when the URL contains `privateMatchRequestId`.
- Contextual Confluence search now covers accessible pages across the site. Supplier screening remains a sourced template, while unrelated work items can use generic collaboration.
- New supplier requests retain Confluence page IDs. A finding action can read a short policy excerpt only when the recipient can still access the same page version. Older records retain their existing policy links.

## Actions

| Action | Capability |
| --- | --- |
| Analyze verification opportunity | Jira issue, dependencies, versioned policies, Graph teams and recommendation |
| Discover participants | Jira user search and accessible Graph suggestions |
| Prepare verification draft | Validate and return exact proposal plus review digest; no write |
| Create private verification draft | Confirmed, digest-bound private draft; no invitations |
| Get verification request status | Current user's pending/recent requests or one accessible request and next action |
| Get authorized finding | Recipient-only outcome, bounded evidence and accessible policy summary |

The old diagnostic sample action is no longer offered to the production agent. The development diagnostics resolver remains available.

## Verification

- `npm test`: **50 passed**, including new input, identity, authorization, draft privacy, pending-action, result disclosure and link tests.
- Static frontend production build: passed.
- UI Kit JSX parse: passed for the changed frontends.
- `forge lint`: no issues.
- Deployed to Forge **development, version 4.5.0**.
- Basic live smoke check: reloaded FIN-1 and opened its Private Match issue panel. The new **Ask Private Match** and **Prepare with Private Match** controls rendered alongside the manual workflow.

## Manual Rovo prompts

1. On an appropriate Jira work item: “Does this work item need confidential verification? Show the Jira and policy sources.”
2. “Find the two data owners and help me prepare an overlap-only request. Show me the exact proposal before creating anything.” Confirm the reviewed draft explicitly, then open it and use **Share request**.
3. As an invited owner: “What Private Match actions need my attention?” Confirm that the request link opens the correct request; select the dataset and consent in the app.
4. As a named recipient after completion: “Explain the finding for request `<UUID>` and cite applicable policies.” As a nonrecipient, the same request must not reveal the finding.
5. For an unrelated task: “Help me compare two confidential identifier sets and return only the count.” The agent should ask for missing owners, contribution concepts and recipients.

## Limits

- Live multi-account Rovo conversations and action selection remain for manual acceptance testing. This report does not claim that the model consistently chooses the intended action in every phrasing.
- Forge's action inputs are model-extracted. The server checks the exact confirmation phrase and prepared digest, and the only Rovo write creates an initiator-only draft. The user must still review the resulting draft and explicitly share it in the app.
- Rovo cannot inspect browser-local vault or snapshot readiness. A pending private step is described as conditional; the owner opens the request to unlock or restore locally.
- Matched row references stay in the authorized Private Match view. Rovo returns only the approved operation's outcome and a reference count.
- Direct request links depend on a validated workspace URL having been registered by opening the workspace or issue panel. If unavailable, the action still returns the request ID; open **Apps → Private Match**.
- The finding action reads current Confluence policy text only when the page is accessible and remains at the recorded version. Earlier findings without page IDs return source links but no excerpt.

## Deployment

From the Forge app root, run `npm test`, `npm run build` in `static/hello-world`, `forge lint`, then `forge deploy --non-interactive --environment development`. The existing installation needs no upgrade because no scopes or egress controls changed. Run `forge install --non-interactive --upgrade --site https://one-atlas-uclu.atlassian.net --product jira --environment development` only if a future manifest change adds permissions.

## Rovo proposal input fix (December 15, 2026)

The first live conversation reached the Prepare verification draft action, but the model sent human-readable operation labels. Forge logs showed repeated `Select a supported verification operation` errors in `parseProposal`; there was no evidence of a PSI engine or policy failure. The action now normalizes a small allowlist of labels for the three existing operations into canonical `overlap`, `cardinality`, or `matched_references` values before creating the review digest. Unsupported disclosures still fail. Agent and action instructions state the exact codes, preserve the user's requested disclosure, and explain an input error accurately. A focused test covers all three labels, a matched-reference draft creation, and rejection of raw-row disclosure. The full suite passed with **51 tests**, the static build and Forge lint passed, and the fix was deployed to development as **4.6.0**. Live conversational acceptance remains for the user.
