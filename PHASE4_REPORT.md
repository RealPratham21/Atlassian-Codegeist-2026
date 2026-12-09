# Phase 4 — confidential dataset management

## Implemented

- The existing **Datasets** tab now hosts a small Custom UI `Frame` for browser File APIs. It registers, lists, displays, versions, archives, and locally verifies owner datasets.
- A backend dataset service stores metadata in Forge KVS using owner-namespaced keys. Resolvers derive the account ID from Forge context and enforce owner checks for read, new version, and archive. Guessing another owner's UUID returns a generic unavailable result. Teamwork Graph supplies optional context only when exactly one membership is returned; failure never blocks registration or grants access.
- Papa Parse handles CSV quoting and row structure. Browser-side validation checks headers, mappings, missing required values, malformed rows, duplicate record references, and repeated comparison identifiers. Bank identifiers remain strings; normalization uses Unicode NFKC, removes whitespace, and uppercases. The supplier selection rule is `pending_change` with a proposed bank identifier. The employee rule is `active` with a bank identifier. A masked preview shows up to five selected records.
- Web Crypto creates a random 256-bit HMAC-SHA-256 key in the browser. The commitment signs a fixed UTF-8 prefix containing dataset type and ordered mapping, followed by the original CSV bytes. Exact byte changes or mapping changes produce a different commitment. Only the digest is registered. The owner downloads a JSON recovery file containing the private key; after registration the app downloads another copy with the dataset ID. Local verification reselects the CSV and recovery file and checks the registered digest. **The recovery JSON is secret and must be stored privately.**
- Dataset IDs remain stable, versions append immutable metadata snapshots, and archive preserves history. The registry has no raw row, banking value, individual hash, or HMAC key field. No dataset CSV or recovery file is sent through Forge Bridge, Rovo, logs, or a remote service by this implementation.

## Verification completed locally

- `npm test`: 19 tests passed, including synthetic supplier and employee parsing, malformed/duplicate/missing data, an empty selected set, HMAC positive and negative checks, backend owner isolation, immutable version metadata, and earlier phase regressions.
- `npm run build` in `static/hello-world`: passed. The existing Create React App build pipeline emitted maintenance warnings; its output is plain JavaScript and CSS.
- `forge lint`: passed with no issues when run with the signed-in CLI session. The local Node 26 executable is outside Forge CLI's supported Node 22/24 range, so deployment should ideally use Node 22 or 24.
- `forge deploy --non-interactive -e development`: passed on 9 December 2026; development version **3.12.0** is deployed. Local verification now displays progress, success, and failure beside the button and compares field mappings in semantic order. This fixes a false failure caused by Forge reordering JSON object properties. The installed CLI rejects `--e` and accepts `-e` or `--environment`. No new scopes or egress permissions were added, so no installation upgrade is required.

## Trust boundary and limitations

- Name, description, column headers, counts, dataset type, team context and commitment are metadata visible to the owner and stored in Forge. Owners must avoid putting sensitive values in names or descriptions.
- The commitment proves that a later file matches the bytes and mapping that were registered **if the owner retains the private key**. It does not prove the source data was genuine, complete, current, or approved. There is no raw dataset persistence; the owner must retain and reselect the CSV. A lost recovery JSON cannot be reconstructed from the stored digest.
- The version record is stored as one KVS value. Concurrent writes from two owner sessions could race; serialize version updates or use transactional/version-key storage before production use. KVS list queries are eventually consistent, so a just-registered dataset may briefly take time to appear in the list; direct ID reads are used for the immediate confirmation.
- The browser currently accepts UTF-8 CSV files up to 10 MB and 100,000 data rows, parsed in memory. Large production registers may need streaming and a more modern build tool. The pre-existing Create React App dependency tree reports npm audit findings; review and replace it before production release.
- No request-specific grants, owner approvals, PSI execution, or findings are implemented in this phase.

## Live checks still needed

The coding checks do not prove deployed Forge behavior or cross-account isolation. Daniel, Emma, and Sarah should perform the [Phase 4 manual acceptance steps](README.md#phase-4-dataset-acceptance) on the development installation. Confirm Frame rendering, Forge KVS persistence after refresh, owner-only lists, local verification, version history, and archive. A denied guessed ID needs a developer diagnostic or direct resolver probe; the UI intentionally offers no cross-user lookup field.

Official references: [UI Kit Frame](https://developer.atlassian.com/platform/forge/ui-kit/components/frame/), [Forge resources](https://developer.atlassian.com/platform/forge/manifest-reference/resources/), [KVS queries](https://developer.atlassian.com/platform/forge/storage-reference/kvs-api-query/).
