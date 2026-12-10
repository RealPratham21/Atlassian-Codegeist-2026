# Phase 6 — Privacy-Preserving Computation

## Implemented

- The two data owners now run the validated OpenMined PSI protocol in separate authenticated browser sessions. The computing client creates a fresh request and local key; the responding server creates a fresh setup and response. Forge relays bounded serialized protobuf messages, never CSV rows, normalized identifiers, recovery secrets, or PSI private keys.
- The request initiator explicitly chooses the computing owner from the contributing owners who are named result recipients. This changes the approval digest and clears both approvals. The approved scope includes protocol roles and intrinsic disclosure. The computing client learns the exact intersection count even for yes/no overlap, and can infer the server set size from the Raw setup. The server learns the client set size. Only the approved boolean or count is stored as a finding.
- Dataset registration now requires an unlocked browser-local vault. The exact CSV bytes and recovery material are encrypted using a passphrase-derived AES-GCM key in IndexedDB. Existing versions can be restored once with the original CSV and recovery JSON using **Verify selected snapshot**. Each execution loads the exact approved version, checks its HMAC commitment, then applies the registered selection rule, approved request filter, comparison field, and normalization locally.
- The coordinator binds a 30-minute session to the approved revision and digest, roles, dataset versions and commitments. Its states are `awaiting_client_request`, `awaiting_server_response`, `awaiting_client_result`, `completed`, `failed`, and `expired`. Role checks, strict ordering, compare-and-swap changes, size caps, one completed run per revision, and at most two attempts per revision limit replay and repeated comparisons. Protocol messages are deleted on completion, failure, cancellation, scope change, or replacement; storage TTL is one hour as fallback.
- Request details link owners to the computation area in the Datasets tab. Findings shows completed results only to named recipients. The Audit Log shows visible request activity without protocol payloads.

## Verification

- `npm test`: 29 focused and existing tests passed, including actual positive and negative OpenMined PSI, generic CSV selection, exact snapshot mismatch, version and archive binding, unauthorized access, invalid message, stale state, replay, expiry and retry cap.
- `npm run build` in `static/hello-world`: production bundle compiled; the local OpenMined browser runtime was copied into the static resource.
- `forge lint`: no issues found with the authenticated CLI.
- `forge deploy --non-interactive -e development`: succeeded as development version **3.15.0** on December 10, 2026. No scope upgrade was needed.
- Live acceptance found that Forge's default Frame CSP blocked OpenMined's `WebAssembly.instantiate()`. After explicit approval, the manifest now declares `permissions.content.scripts: [unsafe-eval]`, the Forge-supported setting required for this runtime. This broadens script execution policy for Custom UI/Frame resources; it does not add network egress. The narrower `wasm-unsafe-eval` was rejected by `forge lint`. The fix deployed as development version **3.16.0**; `forge install list` reports the Jira installation is **Up-to-date**. Daniel and Emma still need to retry the live computation.
- Source inspection found no logging or Forge invoke/storage path for CSV rows, recovery secrets, normalized comparison values, or PSI private keys. Forge stores only request metadata, bounded PSI envelopes, execution state, and the authorized result.
- Live Daniel/Emma/Sarah browser acceptance remains for the user. Automated tests cannot establish that a malicious browser ran the intended code.

## Manual acceptance checklist

1. On Daniel's and Emma's accounts, open **Private Match → Datasets**. Unlock a local vault with a private passphrase on each browser. For each previously registered version, open Dataset details, select its exact original CSV and matching recovery JSON, and click **Verify selected snapshot**. It should say the version was saved to the local vault. New registrations save automatically after unlock.
2. Open the FIN-1 collaboration request as Daniel. Select Daniel as the computing client, provided he is already an authorized result recipient, and click **Save roles and require fresh approvals**. Daniel and Emma each review the new digest and approve again.
3. As Daniel, click **Execute private computation** in request details, then **Start private computation** in Datasets. As Emma, refresh Datasets and click **Respond locally**. As Daniel, refresh and click **Finish locally**.
4. Check that Daniel and Sarah see the approved overlap indicator in **Findings**. Emma should see completion but no result unless she was explicitly named as a recipient.
5. Try a disjoint pair of approved datasets to obtain **No overlap**. Check that an incorrect CSV/recovery pair is rejected, an outsider cannot access the request, and a completed revision cannot run again.

## Threat model and limits

This implementation protects local dataset bytes and keys from routine Forge storage and result recipients. It uses the OpenMined PSI **Raw** representation from Phase 1, which avoids configured Bloom-filter false positives. Forge still observes participant identities, message sizes, timing, approved scope, and the permitted result. A compromised browser, malicious data owner, or malicious coordinator is outside the honest-but-curious assumption. An owner-held HMAC checks a local file against that owner's registered commitment; it does not prove honest registration or honest input usage. Forge also cannot independently verify that a submitted boolean/count came from the PSI calculation. Local vault contents are lost if browser site data is cleared, and a lost passphrase cannot be recovered. Keep the original CSV and recovery JSON privately. The 1,000-distinct-value limit and 180,000-character limit per PSI envelope bound this first distributed release.

The bundled OpenMined WebAssembly build also requires Forge's `unsafe-eval` CSP permission. Avoid rendering untrusted HTML or dynamic code in the Frame, and review this permission again if the PSI runtime is replaced by one that works with a narrower CSP.

## Deployment

From the Forge app root, after `pwd`, run `npm test`, build the static resource with `cd static/hello-world; npm run build`, return to the app root, run `forge lint`, then `forge deploy --non-interactive -e development`. Because the CSP permission changed, run `forge install --non-interactive --upgrade --site one-atlas-uclu.atlassian.net --product jira --environment development` after deployment. This was completed for version 3.16.0.

References: [OpenMined PSI package](https://www.npmjs.com/package/@openmined/psi.js), [Forge KVS](https://developer.atlassian.com/platform/forge/storage-reference/kvs-api/), [Forge invocation limits](https://developer.atlassian.com/platform/forge/limits-invocation/).
