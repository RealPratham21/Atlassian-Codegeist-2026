import test from 'node:test';
import assert from 'node:assert/strict';
import { createCollaborationService } from '../src/services/collaboration.js';
import { requestModel } from '../src/frontend/request-model.js';
import { findingModel } from '../src/frontend/finding-model.js';

const id = '11111111-1111-4111-8111-111111111111';
function completedRecord() {
  return { id, changeNumber: 5, revision: 2, workflowVersion: 2, status: 'authorized',
    operation: 'overlap', templateId: 'supplier-employee-conflict-v1', title: 'Screen supplier',
    purpose: 'Check supplier banking conflict', summary: 'Supplier VND-042',
    originIssueKey: 'FIN-1', initiatorAccountId: 'daniel',
    participantProfiles: { daniel: 'Daniel', emma: 'Emma', sarah: 'Sarah' },
    contributors: ['daniel', 'emma'].map((accountId) => ({ accountId,
      requirement: { concept: 'Banking identifier' }, contribution: { datasetId: `${accountId}-dataset`,
        version: 1, commitment: 'a'.repeat(64), comparisonField: 'bank_id', normalization: 'identifier-v1' },
      approval: { accountId, at: '2026-12-10T00:00:00.000Z' } })),
    reviewerAccountIds: ['sarah'], recipientAccountIds: ['daniel', 'sarah'],
    disclosure: { permittedOutput: 'indicator', restrictions: [] }, policies: [],
    protocol: { name: 'openmined-psi-cardinality-v1', clientAccountId: 'daniel', serverAccountId: 'emma',
      disclosure: 'Count inherently visible to client.' },
    execution: { status: 'completed', result: { overlap: true }, completedAt: '2026-12-10T01:00:00.000Z' },
    evidence: { version: 1, result: { overlap: true }, originIssueKey: 'FIN-1' },
    activity: [], updatedAt: '2026-12-10T01:00:00.000Z' };
}

test('publication is reserved and idempotent; evidence remains immutable', async () => {
  let saved = completedRecord(); let publications = 0;
  const store = { async get() { return structuredClone(saved); }, async update(before, after) {
    assert.equal(before.changeNumber, saved.changeNumber); saved = structuredClone(after);
  } };
  const jira = { async publishSafeVerification(key, marker) {
    publications += 1; assert.equal(key, 'FIN-1'); assert.equal(marker, `PM-${id}`); return 'comment-1';
  }, async getIssue(key) { return { key, fields: { security: { id: 'restricted' } } }; } };
  const service = createCollaborationService({ store, jira, graph: {}, datasets: { async inspectVersion({ id: datasetId }) {
    return { version: { commitment: 'a'.repeat(64) }, dataset: { id: datasetId } };
  } } });
  await assert.rejects(service.publishSummary({ accountId: 'emma', id, expectedChangeNumber: 5 }), /originator/);
  const evidence = structuredClone(saved.evidence);
  await service.publishSummary({ accountId: 'daniel', id, expectedChangeNumber: 5 });
  await service.publishSummary({ accountId: 'daniel', id, expectedChangeNumber: 7 });
  assert.equal(publications, 1);
  assert.equal(saved.jiraPublication.commentId, 'comment-1');
  assert.deepEqual(saved.evidence, evidence);
  await service.linkReviewIssue({ accountId: 'sarah', id, expectedChangeNumber: 7, issueKey: 'RISK-1' });
  assert.equal(saved.reviewLinks[0].issueKey, 'RISK-1');
  assert.equal((await service.read({ accountId: 'emma', id })).reviewLinks, undefined);
  assert.equal((await service.read({ accountId: 'emma', id })).evidence.result, undefined);
});

test('all surfaces show an investigation outcome without treating calculation as clearance', () => {
  const record = completedRecord();
  assert.equal(requestModel(record, 'sarah').outcome, 'Overlap detected');
  assert.equal(findingModel(record).appearance, 'warning');
  assert.match(findingModel(record).nextAction, /restricted compliance review/);
  const restricted = { ...record, execution: { ...record.execution, result: undefined } };
  assert.equal(requestModel(restricted, 'emma').outcome, null);
  assert.equal(findingModel(restricted), null);
});
