# Phase 7.5 — Product experience and Forge resource optimization

## What changed

- A shared `nextAction` model derives the next owner action or waiting state from the request record, signed-in account and, when the local frame is open, vault and snapshot availability. Overview, Requests, Approvals, Findings and the Jira issue panel use the same status logic.
- Jira issue requests open in the same `RequestDetails` component used by the workspace. Creation opens the newly created request. The request itself can show local dataset registration, restoration, vault unlock and private computation, without sending owners to another tab.
- Overview now shows actionable requests, owner progress, ongoing work, recent findings and recent activity. Approvals shows only pending participation or approval decisions. Full scope, evidence and activity are loaded or expanded on demand.
- Current request lists use small, per-account membership projections. Full records remain available through the existing authorized detail resolver. Old membership entries without projections still work through a legacy read fallback.

## Resource findings and changes

Before this phase, the workspace and Jira panel each fetched every full request every 10 seconds. The local frame fetched every full request and every dataset every 5 seconds, including when no computation could advance. A full authorized request presentation also inspected both dataset versions. Long activity and evidence fields made those reads grow over time.

Now the workspace and issue panel fetch summaries on entry, focus, explicit refresh and at most every 60 seconds while an active collaboration is visible. Full details load only for an opened request or a changed request version. The Audit Log loads full records only when opened. The local frame fetches summaries with backoff from 15 to 120 seconds only for active authorized computation, and fetches the full request and dataset metadata only when its owner has a local step. Completed, cancelled and rejected requests are outside its queue. Summary updates are included in the same conditional KVS transaction as request changes; they add a few small writes per mutation in exchange for eliminating repeated large reads. Result references and evidence are omitted from summaries.

Forge Realtime was evaluated. Cross-module delivery between Jira panels, the workspace and owner frames would require carefully scoped channel tokens and a polling fallback for disconnected browsers. The bounded summary queries are simpler for this single-site deployment and preserve the existing authorization model. No external infrastructure was added.

## Verification and limits

- `npm test`: 45 passed, including next-action states, result redaction and summary listing without full-record reads.
- Static frontend production build: passed.
- UI Kit JSX parse: passed.
- `forge lint`: no issues.
- Development deployment: version 4.4.0. No manifest scope or egress change; installation upgrade is unnecessary.
- Jira issue panel smoke check: updated panel rendered after reload. A full two-account, live PSI run remains for user acceptance.

Earlier requests retain their data and use the legacy projection fallback until a later mutation. An owner must still keep a browser open with the correct encrypted local snapshot and unlocked vault when their private step is due. The client-reported PSI outcome has no independent cryptographic proof at the Forge coordinator.

## Deployment

From the Forge app root, run `npm test`, then `npm run build` in `static/hello-world`, `forge lint`, and `forge deploy --non-interactive --environment development`. The CLI's supported environment flags are `-e` or `--environment`; `--e` is not accepted. Reinstall only if a future manifest change adds scopes or egress controls.

## Manual acceptance

1. Open a Jira issue as the initiator, create a suggested or manual verification, and confirm it opens inline.
2. Open the request as each owner. Select an existing registered dataset or register/restore one in the request, then confirm participation.
3. Check that each owner sees the correct waiting or local action; unlock the local vault in the request. Leave both owners' request views open and observe private execution progress.
4. Confirm the authorized recipient sees the approved finding and evidence; an unauthorized viewer must see neither result nor references.
5. Switch among Overview, Requests, Approvals and Findings after a mutation. Check that completed requests no longer show participation or computation actions.
