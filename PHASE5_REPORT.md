# Phase 5 — Collaboration requests and independent approvals

## Implemented

- Added a generic CSV dataset registration path with a chosen comparison field, optional reference and filter, and `identifier-v1` or `exact-v1` normalization. Generic recovery files use `PrivateMatchRecoveryV2`; existing supplier/payroll `PrivateMatchRecoveryV1` registrations and recovery files remain supported. CSV bytes and recovery secrets stay in the owner's browser and files.
- Added a reusable persistent request model in Forge Custom Entities. The initiator creates a private draft, explicitly invites two named data owners and optional reviewers, and names result recipients. Manual workspace, manual Jira panel, and proposal based Jira panel creation use the same backend service.
- Added user selection with UI Kit UserPicker, Jira user search and account ID validation. Teamwork Graph provides optional team and member suggestions. Graph membership does not grant access.
- Each owner selects only from their own active dataset registry, chooses an exact version and registered comparison field, and confirms a request filter. The supplier template requires the cited supplier reference and active payroll rows; these rules live outside the generic request service. Either legacy presets or generic CSV datasets with the required field mapping may be used.
- Both contributions are required before either owner can approve. Each approval binds the current revision and SHA-256 digest of the full review scope. A material revision or changed contribution clears approvals. Conditional storage transactions and change numbers reject stale updates.
- The backend enforces request visibility, contributor actions, reviewer read access, cancellation, rejection, and readiness. Drafts remain visible only to the initiator. The originating Jira key is hidden from other participants; they see the initiator's shared summary instead. Authorized requests report computation readiness only while both selected dataset versions remain active.
- Filled the workspace Overview, Verification Requests and Approvals sections, and added creation and associated request views to the existing Jira issue panel. The panel's prior analysis is preserved.

## Automated and deployment checks

| Check | Result |
| --- | --- |
| `npm test` | 24 passed, including new request transition, authorization, stale approval, trusted issue context, supplier filter, generic CSV and recovery tests |
| `npm run build` in `static/hello-world` | Compiled successfully |
| `forge lint` | No issues found |
| `forge deploy --non-interactive -e development` | Succeeded, app version 3.14.0 |
| `forge storage entities indexes list -e development` | `collaboration-request` indexes ACTIVE |

These checks do not prove that the complete workflow succeeds inside the live Jira UI. No three-account acceptance test has been run by the developer.

## Deployment and acceptance testing

The development deployment is already on the existing Private Match app at `one-atlas-uclu.atlassian.net`. No new product scopes or egress permissions were added, so no installation upgrade was needed. If redeploying from this branch, run `npm test`, `npm run build` from `static/hello-world`, then `forge lint` and `forge deploy --non-interactive -e development` from the app root. If Forge asks for an installation upgrade on a later change, use `forge install --non-interactive --upgrade --site one-atlas-uclu.atlassian.net --product jira --environment development`.

1. As Daniel, open FIN-1. Analyze it, choose **Create request from this proposal**, select Daniel and Emma as the two owners, Sarah as reviewer, and at least one explicit result recipient. Create the draft, review its shared summary, then invite participants. A manual **Start confidential collaboration** option should also be available on every issue.
2. As Daniel, open the request and select his active supplier dataset and exact version. The request filter must be the supplier reference from FIN-1. Confirm the contribution; this is not approval.
3. As Emma, open Private Match → Approvals. She should see the invitation but not Daniel's dataset registry. Select her active payroll dataset and exact version; the required filter is `status equals active`. Confirm her contribution.
4. As Daniel and Emma separately, review the complete request scope and approve revision shown. After one approval the status remains **Awaiting approvals**; after both it becomes **Authorized**, with readiness shown if both datasets remain active.
5. As Sarah, open Verification Requests and confirm she can monitor the request but cannot select a dataset or approve. Check that she sees the shared summary and not restricted Jira issue details. Check an unrelated account cannot read a guessed request ID.
6. Revise purpose or recipients after approval and confirm both approvals clear. Archive a selected dataset and confirm the authorized request reports that computation is blocked.
7. For a generic case, each owner registers a separate arbitrary CSV dataset using the same normalization, then creates a standalone request from the workspace. Confirm both owner contributions and approvals follow the same states without supplier-specific rules. Neither CSV nor recovery JSON is needed during contribution.

## Limits and next phase

- Teamwork Graph suggestions are best effort. Jira search and explicit account selection remain usable when Graph is unavailable. Jira user search and UserPicker depend on the invoking user's site permissions; this requires live testing.
- The supplier proposal requires a detectable supplier reference. If the issue lacks one, create a manual request after confirming the intended scope.
- Request metadata, including selected filters and commitments, is shared with explicitly invited participants. Do not enter raw banking identifiers in a summary, filter value or title.
- Phase 5 records approvals and readiness only. It does not load CSVs for a comparison, execute PSI, generate findings, publish to Jira or add Rovo actions. Those remain for later phases.

## Official Atlassian references

- [Forge Custom Entity transactions](https://developer.atlassian.com/platform/forge/storage-reference/entities-transactions/)
- [Custom Entity manifest](https://developer.atlassian.com/platform/forge/storage-reference/entities-manifest/)
- [Jira user search](https://developer.atlassian.com/cloud/jira/platform/rest/v3/api-group-user-search/)
- [UI Kit UserPicker](https://developer.atlassian.com/platform/forge/ui-kit/components/user-picker/)
