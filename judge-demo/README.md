# Private Match judge walkthrough

All identifiers and people in these files are synthetic. Use two distinct Atlassian users: **Owner A** controls supplier data and **Owner B** controls payroll data. A third user can be an optional reviewer. Keep each owner's browser profile, CSV, recovery JSON, and vault passphrase separate.

## 1. Install and prepare the site

The app owner deploys this existing Forge app to production; an administrator installs it into Jira on the test site. The commands, prerequisites, and sharing distinction are in the [main README](../README.md#install-and-judge-test). The site needs Jira. To test issue-based policy recommendations, it also needs Confluence with a page readable by the analyzing user. To test the agent, the site must have Rovo available and the user must be allowed to use it. Teamwork Graph suggestions can be unavailable without blocking a manual request. No known project key, Confluence space, team, or account ID is required.

Create a Jira issue in any project the testers can access. Copy the title and body of [sample-jira-work-item.md](sample-jira-work-item.md) into it; use the site's newly assigned issue key. Optionally create a Confluence page in any accessible space with [sample-confluence-policy.md](sample-confluence-policy.md), preserving its title and screening language. Policy discovery searches accessible content and records the actual page version. A current policy is needed for the supplier-screening recommendation; the standalone workflow below works without one.

## 2. Register the private datasets

For **each** owner, open **Apps → Private Match → Datasets** in that owner's browser profile.

1. Enter and retain a vault passphrase of at least 12 characters, then select **Unlock local vault**. The same passphrase is needed to reopen that browser's encrypted vault.
2. Select **Register dataset** and choose the appropriate CSV. Owner A uses [supplier-banking.csv](supplier-banking.csv), type **Supplier banking register**. Owner B uses [employee-payroll-match.csv](employee-payroll-match.csv), type **Employee payroll banking register**. The bundled header names match the default mappings. Review the mapping and validation summary.
3. Download and privately retain the recovery JSON. Complete **Save dataset** and wait for the successful registration message and the new dataset card. Keep the original CSV and any post-registration recovery download. The JSON download alone is not registration.
4. Confirm the dataset card shows **Active**, **Version 1**, and **Snapshot ready in this browser**. If a snapshot is missing on a later visit or in a different browser, open **Manage dataset** and restore it with that exact original CSV and matching recovery JSON. Unlock the vault first. Do not send these files to another owner.

Expected validation: supplier file has **3 rows, 2 selected** (`pending_change`); matching payroll file has **3 rows, 2 selected** (`active`). In the issue-backed request, the proposal can further filter the supplier contribution to `VND-101`, leaving one supplier row. The inactive payroll row must not count as a match.

## 3. Create and share a request

**Issue route:** Open the sample Jira issue, expand **Private Match**, and analyze the work item. If the optional policy is accessible, review the sourced supplier-screening opportunity and choose **Start Verification**. Fill in or check the proposal, named people, disclosure, and dataset requirements. If the policy is absent, use the panel's manual verification path.

**Standalone route:** In **Apps → Private Match → Verification Requests**, select **Create verification**. Give the request a title and business purpose, plus a short collaboration summary safe for both owners to read. Choose **Overlap: yes/no** for the first run. Select Owner A and Owner B as the two data owners, describe the supplier and active payroll comparison requirements, and name at least Owner A as an **Authorized result recipient** (the computing owner must be a recipient). Add an optional reviewer and other authorized recipients only if needed. If the creator is an owner, they may select their dataset and comparison field in **Your participation** now; otherwise they can do this after sharing.

After **Create request** succeeds, open its shared detail view and select **Share request**. Creating a draft alone does not invite anyone. The issue route may require the additional `VND-101` and `active` filters shown in its proposal; check the scope before sharing. The shared request appears in each named owner's **Approvals** or **Verification Requests** view.

## 4. Confirm participation and complete private verification

1. Owner A opens the request, reads **Review scope and policies**, selects their own supplier dataset version and `proposed_bank_id`, then selects **Confirm & Participate**. Owner B independently selects their payroll dataset version and `bank_id` and confirms. For a generic manual request, use an optional record filter if the intended scope is narrower than the registered selection.
2. Once both owners confirm, the request enters private verification. Each owner opens **Datasets** or the request's **Open local data and continue verification** area, unlocks their own vault, and restores the exact selected snapshot if requested. Use **Check for next step** if the browser has not resumed automatically. Keep the relevant browser open while its turn runs. Owners may work at different times; the other owner's browser does not have to be open simultaneously.
3. Watch the same request's progress until it is **Completed**. An interrupted or expired attempt may offer a retry. Do not use a new request or invent a result if a browser step is still waiting.
4. A named result recipient opens **Findings** or the full request. The first run should report **overlap detected**; for a matched-reference request, it should identify Owner A's `VND-101` row only. The result does not identify Owner B's employee row. If a reviewer is a named recipient, they can inspect the authorized finding, record a review decision, and link an existing Jira issue with issue security for restricted follow-up. The app does not create that restricted issue. The originator may publish an outcome-free summary back to the source Jira issue.

The computing owner inherently learns the exact intersection count and responding-set size even when named recipients are shown only the yes/no indicator. Choose a disclosure that your test participants have explicitly accepted.

## 5. No-overlap run and other outputs

Owner B can register [employee-payroll-no-overlap.csv](employee-payroll-no-overlap.csv) as a **separate** employee payroll dataset. It has **3 rows, 2 selected**. Create a **new** request using Owner A's supplier dataset and this no-overlap dataset, then repeat sharing, confirmation, and browser steps. The expected intersection count is **0** and the overlap indicator is **no**. The inactive `DEMO-MATCH-001` row in this file must be excluded.

To demonstrate the other supported outputs, create separate requests with **Intersection count** (expected **1** for the matching payroll dataset) and **Computing owner’s matched record references** (expected **`VND-101`** when the supplier data owner is the computing owner and the request filters to that supplier). Each operation requires a fresh shared scope and both owners' confirmation. The latter never discloses responding-owner row references.

## 6. Rovo check

Open the **Private Match** Rovo agent from Jira. Ask: “Does this work item need confidential verification?” while viewing the sample issue. With the optional accessible Confluence policy, the agent should cite the actual Jira and policy sources and identify remaining people or scope details; without it, it should say that a policy-backed recommendation is unavailable. Ask it to **help prepare a confidential comparison request**. It can search people and prepare a reviewable proposal. It creates a **private draft only after you explicitly confirm that exact proposal**; then use the app to share and complete it. Ask for your pending Private Match actions or an authorized finding after completion. It cannot read your local CSV, provide a result to an unauthorized account, or perform the owner browser steps.

## Expected boundaries

- A positive PSI result is a review signal, not proof of fraud or automatic approval. PSI's configured false-positive rate is `0.000001`, and the stored outcome is client-reported rather than independently proven.
- A user outside the named recipients can see only the progress that their role permits, not the confidential finding. Jira and Confluence reads follow each signed-in user's product permissions.
- The recovery JSON contains a secret. Keep it private with the original CSV and vault passphrase. Refreshing the browser does not turn Forge metadata into raw rows; restore the local snapshot when needed.
- Confluence and Rovo are optional to the generic two-owner flow. Their absence limits contextual discovery and agent testing, respectively.
