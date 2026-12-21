# Private Match

Private Match is a Forge app for a confidential, two-owner comparison of registered CSV snapshots. A Jira issue can provide business context for a request, or a user can start a standalone verification in **Apps → Private Match**. Each owner confirms the exact dataset version and comparison scope. Their browsers exchange bounded Private Set Intersection (PSI) messages asynchronously; named recipients see only the selected finding. A match calls for review, not automatic business clearance or an allegation.

## What is included

- **Jira workspace and issue panel:** request creation, invitations, participation, progress, authorized findings, review decisions, and an outcome-free source issue summary. The issue panel can analyze a supplier bank change when an accessible Confluence policy supports screening. Manual verification remains available for other work items.
- **Browser-local datasets:** owner-only registry metadata in Forge KVS; encrypted CSV snapshots and PSI key material in the owner's browser vault. The owner keeps the original CSV, recovery JSON, and vault passphrase. Registration is complete only after **Save dataset** succeeds; downloading recovery JSON alone is a backup step.
- **Rovo agent:** context analysis, participant lookup, draft preparation and explicitly confirmed draft creation, request status, and authorized finding explanation. Rovo does not invite owners, access local files, run PSI, or make compliance decisions.
- **Confluence and Teamwork Graph:** accessible, versioned policy pages provide sourced context; graph relationships can suggest departments. Neither a graph team nor an issue assignee is treated as a confirmed data owner. Confluence is optional for the generic manual workflow; policy-backed recommendations require accessible Confluence content.

The app does not require a particular Atlassian tenant, Jira project, Confluence space, policy page, team, or user account. The only fixed app identifier is this existing Forge app's ID. The manifest targets Jira and declares Confluence compatibility as optional. Site users and policies are discovered with the acting user's permissions.

## Architecture and security

The Jira global page and issue panel use Forge UI Kit. A Custom UI Frame handles browser File APIs, CSV validation, the encrypted IndexedDB vault, and OpenMined PSI JavaScript/WASM. Forge resolvers enforce participant and recipient checks, coordinate request state in Forge KVS, and use `asUser()` for Jira, Confluence, and Teamwork Graph reads. The production and development Forge environments have separate deployments and storage; deploying production does not erase development history.

Registration stores dataset metadata, a version number, selected-row counts, and an HMAC-SHA-256 commitment over the exact CSV bytes, type, and mapping. Forge does **not** store raw CSV rows, bank identifiers, the recovery secret, or the vault passphrase. The commitment checks that a restored file matches its registered version; it does not prove that the source data was genuine, complete, current, or approved.

The approved comparison normalizes identifiers and applies each owner's selected filter before PSI. Available outputs are an overlap indicator, intersection count, or computing-owner matched record references. The computing owner necessarily learns the exact intersection count and responding-set size; the responding owner learns the computing-set size. Matched references identify only the computing owner's own rows. The OpenMined PSI configuration uses a `0.000001` false-positive rate, so positive matches should be investigated against source records. Forge receives bounded protocol envelopes and the approved result, not the raw input sets. The result is **client-reported**, without an independent cryptographic proof that an unmodified browser computed it correctly.

The workflow requires each owner's unlocked browser to perform its turn. A closed browser cannot execute a private step, but work resumes when that owner returns. A lost recovery JSON, original CSV, or vault passphrase may prevent use of an existing version. A named result recipient sees the finding; other participants can see progress without result details. The app does not disclose the responding owner's records, transition Jira issues, release payments, or certify compliance.

## Install and judge test

Use Node.js 22 or 24, npm, a Forge CLI account with contributor access to this **existing** app, and an Atlassian Cloud site with Jira. The site administrator must approve the manifest scopes. Confluence pages and access are needed for contextual policy discovery, and Rovo access is needed to test the agent. No NovaTech demo content is required.

For a fresh site, build and deploy from the repository root, then install the production app in Jira:

```powershell
pwd
npm ci --ignore-scripts
npm ci --prefix static/hello-world
npm run build --prefix static/hello-world
npm test
forge lint
forge deploy --non-interactive -e production
forge install --non-interactive --site YOUR-SITE.atlassian.net --product Jira --environment production
```

The root `--ignore-scripts` avoids a Windows postinstall issue in an OpenMined helper; the frontend `prebuild` step still copies the published PSI bundle. Run Forge commands from this repository root. A fresh installation is empty. If the app owner enables production sharing in the Forge developer console, an external site administrator can use its installation link instead; **production deployment by itself does not create a share link or install the app elsewhere**. [Atlassian's distribution guide](https://developer.atlassian.com/platform/forge/distribute-your-apps/) explains the remaining console steps. Sharing and Marketplace publication are intentionally left to the app owner.

The complete synthetic acceptance walkthrough and expected outputs are in [judge-demo/README.md](judge-demo/README.md). The dataset files there contain invented identifiers only. Use distinct Atlassian users for the two data owners; a third user can review an explicitly shared finding. The documented standalone route works without Confluence. A sample Jira issue and optional Confluence policy demonstrate contextual discovery.

## Local validation and maintenance

```powershell
npm test
npm run build --prefix static/hello-world
forge lint
```

The manifest uses the existing app ID, `nodejs24.x`, KVS storage, Jira/Confluence/Teamwork Graph scopes, and `unsafe-eval` for the bundled PSI WebAssembly runtime. There is no external egress allowance. The frontend uses Create React App and an older dependency tree; it builds for this submission, but dependency modernization and audit remediation remain future maintenance work. CSVs are limited to UTF-8, 10 MB, and 100,000 rows and are parsed in browser memory. KVS list queries may briefly lag a just-written record. See the phase reports for implementation history; this README and the judge guide describe the current workflow.
