# Private Match — context intelligence

This repository extends the existing Forge app (app ID is unchanged) with a Jira Apps workspace and contextual issue panel. The issue panel can analyze its current Jira work item and show a sourced draft verification proposal. The workspace Datasets tab now supports owner-only metadata registration and browser-local CSV preparation. It does not submit verification requests, collect approvals, run matching, or publish findings. Phase 1 diagnostics remain behind **Show developer diagnostics** in the development issue panel.

## Phase 4 dataset acceptance

The Datasets tab runs CSV parsing and integrity commitment inside a Custom UI `Frame`. Forge receives only explicit metadata: name, description, type, mapped column names, counts, commitment, and optional team context. The original CSV and owner recovery key remain on the owner's device. See [PHASE4_REPORT.md](PHASE4_REPORT.md) for the exact trust boundary and limitations.

1. After deployment, sign in as Daniel and open **Apps → Private Match → Datasets**. Register `datasets/supplier_banking_register.csv` as a supplier banking register. Default mappings should resolve; expect 6 rows, 1 selected, zero errors. Download and privately retain the recovery JSON before registering. After registration, note the dataset ID and version 1.
2. As Emma in a separate session, register `datasets/employee_payroll_register.csv` as an employee payroll register. Expect 7 rows, 6 selected, zero errors. Retain her separate recovery JSON.
3. Refresh each session. Each account should see only its own metadata. Sarah should see neither dataset. Team context may be unavailable without blocking registration.
4. For each owner, open dataset details. Reselect the original CSV and the corresponding recovery JSON; **Verify selected snapshot** should pass. Change one byte in a local copy of the CSV; verification should fail. A different recovery file should fail.
5. Register an updated version of one dataset. Expect the same dataset ID, a new version number, and both versions in history. Archive it; history remains visible, while new versions are unavailable.

From the repository root, build the browser resource and check the app before deploying:

```powershell
cd static/hello-world
npm ci
npm run build
cd ../..
npm test
forge lint
forge deploy --non-interactive -e development
```

The Phase 4 manifest adds a static resource but no scopes or egress controls, so a Forge installation upgrade is not required. `forge lint` and `forge deploy` need the signed-in CLI session and network access. Use Node 22 or 24 for the supported CLI runtime.

## Phase 3 manual acceptance

The development issue panel has an **Analyze this work item** button. Analysis runs only when pressed. The resolver derives the acting account and issue key from Forge context, reads Jira and Confluence as that user, and queries Teamwork Graph from the backend. The proposal is informational and never grants access.

1. As Daniel, open `FIN-1`, expand **Private Match**, and press **Analyze this work item**. Check that the issue, supplier reference, accessible linked work items, policy links and versions, recommended departments, comparison scope, approvals, disclosure proposal, and missing owner names reflect actual Jira and NTOPS content. Press **Review verification proposal** to inspect the full draft. Do not treat a result as verified merely because it appears.
2. Open an unrelated issue and analyze it. Expect **No supported verification opportunity**. Open an issue that hints at a supplier bank change but lacks enough issue or policy evidence. Expect **More context needed**, with an explanation instead of a fabricated proposal.
3. Repeat on issues visible to Emma and Sarah. Each account should see only Jira and Confluence content it can read. Graph failures should appear as context warnings while policy-backed analysis remains available. Confirm that a restricted linked work item is not disclosed through its summary.
4. Check that policy links open the cited page and that the shown version matches Confluence. Check the FIN-1 dependency against the actual linked work item. The app does not assert a named data owner from team membership or issue assignment; unresolved owners remain in **To resolve**.

Run the checks below before any further deployment. The project has no separate frontend build script; `forge deploy` bundles the UI Kit resources and validates the manifest. The Phase 3 change adds no scopes or dependencies, so the existing installation needs no upgrade.

```powershell
npm test
forge lint
forge deploy --non-interactive -e development
```

See [PHASE3_REPORT.md](PHASE3_REPORT.md) for implemented behavior, automated results, and live items still unverified.

## Phase 2 manual acceptance checklist

The development version **3.8.0** is deployed on `one-atlas-uclu.atlassian.net`. Teamwork Graph reads use the backend resolver with Forge `asUser()`. No new scopes were added, so the existing Jira/Confluence installation did not need a scope upgrade.

1. In Jira, open **Apps → Private Match**. Expect the workspace to load with your actual display name and six sections: Overview, Verification Requests, Datasets, Approvals, Findings, and Audit Log.
2. Open each section. Expect a meaningful empty state and no fabricated records. On Overview, expect actual accessible team names if Teamwork Graph returns them, or a clear unavailable message if its relationship permission check still fails.
3. Open an issue you can view and expand the **Private Match** issue panel. Expect its real issue key, summary, project, assignee, signed-in user, and an **Open Private Match workspace** button. Click the button and expect the Jira Apps workspace.
4. In the development issue panel, select **Show developer diagnostics**. Run **Jira context and identity**, **Confluence policy discovery**, **Forge storage: create/read**, and the Rovo permission probe. Graph relationships use the backend resolver with Forge `asUser`.
5. Repeat steps 1–4 as Daniel (FIN), Emma (PAY), and Sarah (CMP) in separate sessions. For the Phase 1 cross-user checks, enter a sample request ID created by another account and expect a generic denial. Probe a known existing issue in a private space that the signed-in user cannot see; expect `accessible: false` with 403/404. You will perform these account checks; no cross-user live result is claimed here.

If the workspace or panel fails, capture the visible error and run `forge logs -e development --since 15m -n 100` from the repository root. Do not include confidential inputs or policy bodies in shared bug reports.

## Setup and local checks

Use Node 22 or 24 for the Forge CLI. From the repository root:

```powershell
npm ci --ignore-scripts
npm test
forge lint
```

`--ignore-scripts` avoids a failing Windows postinstall in an OpenMined build helper. The published PSI JavaScript/WASM bundle is already present in the package. Review the scopes in `manifest.yml` before adding permissions.

The development deployment and installation were completed on `one-atlas-uclu.atlassian.net`. To redeploy code changes:

```powershell
forge deploy --non-interactive -e development
```

If the manifest gains scopes or egress controls, upgrade Jira **after** deployment and connect Confluence if needed:

```powershell
forge install --non-interactive --upgrade --site one-atlas-uclu.atlassian.net --product Jira --environment development --confirm-scopes
forge install --non-interactive --site one-atlas-uclu.atlassian.net --product Confluence --environment development --confirm-scopes
```

The CLI installed this app into both Jira and Confluence for the development environment. Do not run the second command again unless that connection is missing. Run `forge install list -e development` to inspect installations. The CLI accepts `-e` or `--environment`; it rejects `--e` on this machine.

## Manual testing with the three accounts

Use separate browser profiles or sign out between accounts, so the acting user is unambiguous. Open an issue each account can view in its private Jira space, then open **Private Match** in the issue panel and select **Show developer diagnostics**.

| Account | Own space | Tests to run |
| --- | --- | --- |
| Daniel Carter | FIN | All panel buttons on a FIN issue. Save the sample request UUID. |
| Emma Wilson | PAY | All buttons on a PAY issue. Attempt to read Daniel's UUID. |
| Sarah Mitchell | CMP | All buttons on a CMP issue. Attempt to read Daniel's UUID. |

For each account:

1. **Jira context and identity:** Check the returned account ID, display name, issue key, project, assignee, description, and links against Jira. An empty link list is a valid API result, not proof of link retrieval on a linked issue.
2. **Restricted issue access:** Enter the key of a *known existing* issue in another private space that this account must not see. A 403/404 with `accessible: false` is the expected denial. Also try one issue the account can see; it should return `accessible: true`. The panel leaves denials as **needs-review**, since a nonexistent key also returns 404.
3. **Confluence policy discovery:** Confirm NTOPS pages appear with content, URLs, and version numbers. Compare the count and versions with the six prepared pages. The diagnostic retrieves the first 25 search results; `hasMore: true` means pagination would be needed.
4. **Teamwork Graph:** Run connectivity, user to team, team to member, user to issue, and issue to goal separately. Record both errors and empty edge lists. A successful `echo` establishes connectivity only. A populated edge list is needed to verify a relationship on this site. Assigned issues and Goals may differ from the prepared Jira links.
5. **Forge storage:** Create a sample request, record its UUID, refresh or reopen the issue panel, and read it again. Under Emma and Sarah, enter Daniel's UUID; both reads should fail. Create and read a fresh request under each account to show owner access. No banking identifiers are stored.
6. **Rovo:** Use the status permission button for the same UUID, then open the **Private Match Diagnostic** agent in Rovo and ask for that request's status. Repeat under another account with Daniel's UUID; the agent should return `unavailable`. The button checks the shared backend permission path; only the agent conversation checks actual Rovo invocation.

If a deployed check fails, run `forge logs -e development --since 15m -n 100`. Avoid copying policy bodies or account data into bug reports. The app itself does not log them.

## Isolated browser PSI proof

From the repository root, start a local HTTP server and open `http://127.0.0.1:8765/psi-poc/` in a browser on the same computer:

```powershell
python -m http.server 8765 --bind 127.0.0.1
```

Select `datasets/supplier_banking_register.csv` and `datasets/employee_payroll_register.csv` in the two file inputs. Press **Run positive match** and **Run negative match**. Browser File APIs read the CSVs locally; the server serves only code. The demo runs OpenMined PSI in the browser and shows only cardinality, expected result, pass/fail, and serialized message sizes. Expected cardinalities are 1 and 0. The test uses exact encrypted elements (`Raw` container), not raw identifiers. Do not replace the synthetic files with real departmental data. Stop the server with Ctrl+C when finished.

See [PHASE1_REPORT.md](PHASE1_REPORT.md) for Phase 1 live results and [PHASE2_REPORT.md](PHASE2_REPORT.md) for the foundation design and limits.
