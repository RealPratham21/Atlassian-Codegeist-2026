# Phase 2 application foundation — 5 December 2026

## Architecture

- The existing app ID and Jira issue-panel key remain unchanged. A `jira:globalPage` now supplies the Private Match workspace in Jira Apps. The issue panel provides a contextual link to it.
- Both UI Kit entry points call the same Forge resolver. The backend separates resolver definitions, Jira/Confluence/Graph API services, trusted identity, authorization, request business logic, KVS access, and the Rovo action.
- UI Kit is appropriate for this navigation and empty-state shell. The existing browser PSI proof remains isolated. When dataset selection and WebAssembly become product features, a Forge UI Kit `Frame` can host a browser-side resource within the workspace; it will require a separate security and CSP review. No dataset processing was added in Phase 2. [Forge Frame](https://developer.atlassian.com/platform/forge/ui-kit/components/frame/).
- The server derives account IDs from Forge context and confirms the current user through Jira `asUser`. Teamwork Graph memberships are shown only when the query succeeds. No team membership grants application-data access.
- Authorization has explicit owner, participant, approver, and finding-recipient checks based on account IDs stored with the protected record. Phase 1 sample requests remain owner-only and recheck Jira issue access on read. The other checks are policy foundations, not active workflows.
- The Phase 1 controls are available from the issue panel in development only. Resolver checks enforce that restriction independently of the UI. The diagnostic Rovo agent remains registered to preserve the Phase 1 action; do not deploy the diagnostic agent to production without a product decision.

## Implemented and checked

| Area | Status |
| --- | --- |
| Jira Apps workspace and contextual issue panel | Implemented. Sarah's Jira Apps workspace rendered in development version **3.7.0**; the issue panel and its backend Graph diagnostic also rendered under her account. Other accounts remain to be checked. |
| Six navigation sections, meaningful empty states, loading and retry states | Sarah's screenshot shows all six navigation tabs and the empty activity state. Loading and retry states have not been live-tested. |
| Authenticated user and available teams | Sarah's workspace displayed her name and real Compliance & Risk team via the backend Graph curated query. Daniel and Emma remain unverified in the workspace. |
| Shared backend and account-ID authorization | Implemented; focused automated tests pass. Live cross-user checks remain for the user. |
| Phase 1 diagnostics and Rovo action | Code paths preserved; Phase 1 live results are in [PHASE1_REPORT.md](PHASE1_REPORT.md). Phase 2 refactor needs a basic live regression check. |

`npm test` passed **8/8** tests. `forge lint --approve MAJOR_VERSION_RULE` passed with no issues at the initial Phase 2 deployment. The successful Forge deployment packaged both UI Kit resources and validated the manifest. There is no separate frontend build script because Forge bundles the UI Kit source directly. The original 5 December deployment had no Phase 2 browser or multi-account smoke test; later live results are recorded below.

## Live follow-up — 6 December 2026

- The development app's Teamwork Graph `echo` check passed in the Jira issue-panel diagnostics on `FIN-1`. The user-to-team query failed with `Permission checks are temporarily unavailable` under Daniel Carter. Under Sarah Mitchell on `CMP-1`, both user-to-team and user-to-issue queries failed with the same error. These are user-observed live results, not automated-test results.
- In Atlassian Administration, all four requested Teamwork Graph permissions (goals, teams, users, and work items) were visibly enabled for the app. The earlier failures did not establish that either user lacked Graph relationships.
- The user ran an independent user-to-team Cypher query in Atlassian Query Builder against `one-atlas-uclu`. It returned 23 team rows for the main admin account and one team, Compliance & Risk, for Sarah Mitchell. The same named curated GraphQL query in the site's GraphiQL explorer returned Sarah's Compliance & Risk membership. These user-observed results verify the data and both query forms outside the Forge app.
- A temporary comparison diagnostic deployed as development version **3.6.0**. Sarah's backend `asUser()` user-to-team test returned the real Compliance & Risk team, while the frontend `@forge/bridge` call failed with a `teamsV2` 403 and a null team node. This confirms the backend path now works for Sarah. It does not verify the other Graph relationships or accounts. A developer-community report describes the same backend-success/bridge-403 split; Atlassian has not confirmed the cause there. [Community report](https://community.developer.atlassian.com/t/teamwork-graph-atlassianuserinteams-returns-edges-but-every-node-fails-with-teamsv2-status-code-is-403/103977).
- The temporary browser comparison button was removed after its result was captured. Forge lint and the local 8/8 test suite passed, and the cleanup deployed as development version **3.7.0**. The app continues to use the working backend `asUser()` Graph route. No installation upgrade was needed because scopes did not change.
- Sarah's Jira Apps Overview visibly showed her signed-in name and Compliance & Risk under Organizational context in development version **3.7.0**. This verifies the backend membership result reaches the workspace UI for Sarah. The six navigation tabs and empty activity state also rendered. Other accounts, remaining relationships, and workflow controls are not verified by that screenshot.
- Forge development logs confirm the backend user-to-team and user-to-issue resolvers received `Permission checks are temporarily unavailable` with a `/graphStore/cypherQueryV2` non-null GraphQL field error on 6 December. The logs do not identify the underlying permission-check cause.
- After this diagnostic change, the local automated suite passed 8/8 tests and `git diff --check` found no whitespace errors. No scopes or dependencies changed, so no installation upgrade is required. The first sandboxed Forge lint attempt reported `Not logged in`; rerunning with normal network access succeeded.

## Dependency review

`npm audit fix --ignore-scripts` applied compatible lockfile updates. A subsequent production-dependency audit still reported **10 advisories: 2 moderate and 8 high**, primarily through Forge/Atlaskit transitive packages. `npm audit fix --force` proposed incompatible Forge package downgrades and was not used. The OpenMined proof also retains development-only transitive advisories. Review upstream fixes before a production release.

## Known limits and next steps

- Teamwork Graph `echo` worked in Phase 1 and again in the 6 December live check. Earlier Forge backend relationship queries returned `Permission checks are temporarily unavailable`, but Sarah's backend user-to-team query later succeeded. The frontend bridge path still returned a `teamsV2` 403 for that same query and user. Keep Graph reads in the backend resolver with `asUser()`; do not use the browser bridge for team membership on this site until its access behavior is resolved. Retest backend user-to-issue, team-to-member, and issue-to-goal separately, including other accounts. The workspace handles any Graph failure without inventing teams. [Curated queries](https://developer.atlassian.com/platform/teamwork-graph/curated-queries/), [Forge bridge Graph API](https://developer.atlassian.com/platform/forge/apis-reference/ui-api-bridge/requestTeamworkGraph/).
- The workspace sections contain no requests, datasets, approvals, findings, or audit records by design. Their workflows and disclosure policies belong to later phases.
- Run the short manual checklist in [README.md](README.md) as the three departmental accounts. This is the remaining acceptance gate.
