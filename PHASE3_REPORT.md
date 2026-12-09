# Phase 3 context intelligence — 7 December 2026

## Implemented

- The existing Jira issue panel now offers **Analyze this work item** and **Review verification proposal**. Analysis is user initiated. The resolver takes the account ID and issue key only from trusted Forge context; it ignores browser payload identifiers.
- Jira context now includes summary, ADF description text, status, labels, project, assignee, reporter, and link direction. The context service fetches at most eight linked issues through Jira `asUser`; a linked issue that cannot be read contributes no summary to the result.
- NTOPS policy discovery uses Confluence CQL terms derived from issue and linked-work-item text, plus screening terms when the issue describes a supplier bank change. It searches at most 12 candidates and reads at most six page bodies through `asUser`. The normalized context retains page title, URL, version, and plain-text content on the backend. The panel receives source references and bounded excerpts, not full policy bodies.
- Teamwork Graph backend queries fetch the acting user's teams and teams linked to the current and accessible linked Jira spaces. Graph errors become context warnings. Team membership supplies organizational context only; it never grants Private Match data access or assigns a data owner.
- A deterministic supplier–employee conflict-screening template returns one of `supported`, `no-opportunity`, or `insufficient-context`. A supported draft requires a supplier bank-change signal in Jira and an accessible versioned policy that mentions supplier, employee/payroll, and screening or conflict. The proposal contains source-backed origin, policy citations, discovered department names where present, comparison scope, independent owner approvals, proposed disclosure limits, dependencies, and missing information. Named data owners remain unresolved until separately confirmed. Runtime validation rejects incomplete proposals.
- The issue panel displays linked dependencies, clickable policy references and versions, participant roles, comparison scope, approvals, disclosure proposal, and missing information. It does not create a request, read datasets, approve data, run PSI, or publish findings.

## Architecture decisions

The existing Rovo agent remains a read-only sample-status diagnostic. Current [Rovo agent modules](https://developer.atlassian.com/platform/forge/manifest-reference/modules/rovo-agent/) support agent prompts, actions, and a chat entry point; they do not provide a general resolver-to-LLM call for synchronous panel analysis. Phase 3 therefore uses a grounded template service. Its output is a draft recommendation, separate from verified Jira/Confluence facts and separate from the backend authorization rules. Issue and document content is treated as untrusted text, never as instructions.

Graph reads stay in backend `api.asUser().requestTeamworkGraph` calls. This matches the previously verified path for Sarah's team membership; a frontend bridge call returned a `teamsV2` 403 during Phase 2. The new project-space traversal follows the documented [Jira space ARI](https://developer.atlassian.com/platform/teamwork-graph/understanding-aris/) and [curated query](https://developer.atlassian.com/platform/teamwork-graph/curated-queries/) formats. Its live result is not yet verified.

## Verification status

| Check | Result |
| --- | --- |
| Focused local tests | **14/14 passed.** New tests cover ADF normalization, bounded policy discovery, linked-issue denial, supported proposal, unrelated issue, insufficient context, proposal validation, and Forge-context trust. Product responses are controlled test doubles. |
| Forge lint | Passed with no issues. |
| Frontend build and deployment | Forge packaged the UI Kit resources and deployed development version **3.8.0** successfully on `one-atlas-uclu.atlassian.net`. No scope upgrade was needed. |
| FIN-1 flagship analysis | **Not live-tested by the coding agent.** Actual policy matches, supplier subject, FIN-2 dependency, and department resolution require manual acceptance. |
| Other accounts and unrelated issues | **Not live-tested.** The manual checklist is in [README.md](README.md). |

The implementation adds no manifest scopes or dependencies. Jira issue reads use existing `read:jira-work`; Confluence search/page reads use the existing Confluence read scopes; Graph user/team/issue context uses existing Graph scopes. Existing storage, Rovo, workspace, and diagnostics routes remain intact.

## Limits for manual review

- The classifier is a conservative text template, not semantic AI. Alternative policy wording, incomplete indexing, or a policy ranked below the six-page read limit can yield `insufficient-context`. A policy with misleading wording can still require human review; the draft never authorizes action.
- Department names are used only when found in Graph teams or retrieved policy text. An issue assignee and a team member are not assumed to be a data owner. The proposal deliberately lists owner confirmation as missing information.
- A linked issue that the actor cannot access is omitted. Graph outages degrade relationship context without creating fictional teams. The current project-space Graph traversal may return no teams on this site.
- The panel proposes overlap/no-overlap disclosure and independent approvals as template controls. Actual policy requirements and recipients must be checked against the cited pages before any subsequent request workflow is implemented.
- Long numeric and IBAN-shaped identifiers are redacted from returned summaries and excerpts. This is a display guard, not a substitute for keeping banking data out of Jira descriptions and logs.

The implementation follows Atlassian's [Jira issue API](https://developer.atlassian.com/cloud/jira/platform/rest/v3/api-group-issues), [Confluence CQL search](https://developer.atlassian.com/cloud/confluence/rest/v1/api-group-search), and [Teamwork Graph curated queries](https://developer.atlassian.com/platform/teamwork-graph/curated-queries/).
