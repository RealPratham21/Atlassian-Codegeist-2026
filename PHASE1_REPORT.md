# Phase 1 technical feasibility — 5 December 2026

## Automated and deployment checks

- The existing app ID and Jira issue-panel module were retained. Forge lint passed with the scope-change approval rule. Forge deployed version **3.4.0** to **development**, upgraded its Jira installation, and installed its optional Confluence connection on `one-atlas-uclu.atlassian.net`.
- Five local automated tests passed. They exercise Jira permission response handling, Confluence search/page transformation, GraphQL error handling, owner-only storage reads, and OpenMined PSI with one positive and zero negative synthetic matches. Atlassian API responses and KVS in these tests are controlled test doubles.
- The published OpenMined Node bundle completed a cryptographic PSI message exchange using the repository CSVs. Only serialized protocol messages crossed the simulated client/server boundary in the test.
- `node --check` passed for the backend entry and standalone browser demo after the live debugging fixes.

## Live results on 5 December 2026

These checks ran on `FIN-1` while signed in as **Prathamesh Bhamare**. They do not establish Daniel's, Emma's, or Sarah's permissions.

| Capability | Observed live result | Remaining validation |
| --- | --- | --- |
| Jira identity and context | The UI Kit panel rendered. The user-context API returned Prathamesh's identity and real `FIN-1` issue, FIN project, description, assignee, and issue data. | Run as Daniel, Emma, and Sarah; use a known existing restricted issue to verify denial. |
| Confluence | CQL discovery in NTOPS returned 10 pages, with page body, URL, metadata, and version from real Confluence responses. | Confirm the six prepared policies and access under each departmental account. |
| Teamwork Graph | The named `echo` query returned `Private Match`, confirming API connectivity. All four relationship probes failed with `Permission checks are temporarily unavailable`; the user-to-issue field selection error was corrected and retested. | Resolve the Graph permission service/grant issue, then test populated relationships. Connectivity alone does not verify them. |
| Forge storage | Created request `c29b6727-9be0-4e5c-a5ad-963190e568f9`; owner read returned `pending` and continued to work after two deployments. | Reopen in a new session, then verify denial under Emma and Sarah. |
| Rovo | The custom agent appeared in Rovo Chat, invoked its GET action, and returned the owner's actual `pending` status. | Verify `unavailable` for the same ID under another account. |
| Browser PSI | In Chrome, both selected synthetic CSVs ran through OpenMined's browser WebAssembly build. Positive returned **1** and negative returned **0**; both displayed `passed: true`. | Departmental separation and a production threat model remain outside this proof. |

The storage and Rovo cross-user authorization checks remain automated-test results only. The restricted Jira issue denial has not been observed under a non-admin account.

## Limits and architectural recommendations

- **Graph is Preview.** Its curated catalog supports the implemented relationships, but it has no direct Jira issue to Confluence page traversal. Register a persisted Cypher query for that traversal after validating the actual relationship and obtaining a query key. The issue-to-goal query is the supported related-content probe. Its live failure and the other relationship failures report a temporarily unavailable permission check; investigate the organization grant and service status before interpreting any relationship data. Graph scopes are per object type. [Curated queries](https://developer.atlassian.com/platform/teamwork-graph/curated-queries/), [scopes](https://developer.atlassian.com/platform/teamwork-graph/scopes/).
- **Storage is diagnostic only.** The current owner-only rule deliberately denies cross-user reads. Production approval coordination will need an explicit participant/role policy and authorization checks for every read and transition. KVS is installation-scoped, not a user-level authorization system. [Forge KVS](https://developer.atlassian.com/platform/forge/storage-reference/kvs/).
- **PSI is an isolated proof, not a production protocol.** The demo runs both parties in one browser and discloses intersection cardinality. It does not prove departmental separation, malicious-party resistance, request authentication, rate limiting, or protection against repeated low-entropy banking-ID guesses. The exact encrypted-element container avoids Bloom/GCS false positives but increases message size. For production, use separately controlled participants, reviewed protocol parameters, authenticated channels, query limits and output policy, plus an independent cryptographic review. Do not treat ordinary hashing as PSI. [OpenMined protocol](https://github.com/OpenMined/PSI), [RFC 9497 OPRF security model](https://www.rfc-editor.org/rfc/rfc9497.html).
- **Dependency follow-up:** The local npm install reported 18 dependency advisories (2 moderate, 15 high, 1 critical); `npm audit --omit=dev` found 10 in runtime dependencies (2 moderate, 8 high). These include current `@forge/react` and `@forge/bridge` transitives. Review vendor fixes and the production dependency tree before release. Installation on Windows required `--ignore-scripts` because a transitive `protoc-gen-js` postinstall failed; the prebuilt PSI bundle worked in the Node test.

## Source references

The implementation follows Atlassian's current [Jira issue API](https://developer.atlassian.com/cloud/jira/platform/rest/v3/api-group-issues/), [Confluence CQL search API](https://developer.atlassian.com/cloud/confluence/rest/v1/api-group-search), [Confluence page API](https://developer.atlassian.com/cloud/confluence/rest/v2/api-group-page), [Teamwork Graph Forge API](https://developer.atlassian.com/platform/teamwork-graph/call-the-teamwork-graph-api/), [Rovo action manifest](https://developer.atlassian.com/platform/forge/manifest-reference/modules/rovo-action/), and [Forge context security](https://developer.atlassian.com/platform/forge/app-context-security/).
