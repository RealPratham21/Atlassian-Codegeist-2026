import test from 'node:test';
import assert from 'node:assert/strict';
import { requestCounts, requestModel } from '../src/frontend/request-model.js';

const base = { id: 'request', title: 'Check identifiers', summary: 'A limited comparison',
  status: 'awaiting_contributions', initiatorAccountId: 'daniel',
  participantProfiles: { daniel: 'Daniel', emma: 'Emma' },
  contributors: [{ accountId: 'daniel', contribution: {}, approval: {} },
    { accountId: 'emma', contribution: null, approval: null }],
  execution: null, updatedAt: '2026-12-10T00:00:00.000Z' };

test('pending actions and completed results are derived consistently from authoritative request state', () => {
  assert.equal(requestModel(base, 'emma').action, 'Confirm and participate');
  assert.equal(requestModel(base, 'daniel').pending, false);
  const completed = { ...base, status: 'authorized', operation: 'overlap',
    execution: { status: 'completed', result: { overlap: true } } };
  assert.equal(requestModel(completed, 'emma').status, 'Completed');
  assert.equal(requestModel(completed, 'emma').outcome, 'Overlap detected');
  assert.deepEqual(requestCounts([base, completed], 'emma'),
    { total: 2, pending: 1, ongoing: 1, completed: 1 });
});

test('stale approval objects still leave the owner a confirmation action', () => {
  const stale = { ...base, workflowVersion: 2,
    contributors: [{ ...base.contributors[0], confirmed: false },
      { ...base.contributors[1], confirmed: true, contribution: {}, approval: {} }] };
  assert.equal(requestModel(stale, 'daniel').action, 'Confirm and participate');
  assert.equal(requestModel(stale, 'emma').action, null);
});
