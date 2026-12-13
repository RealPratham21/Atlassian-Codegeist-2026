import test from 'node:test';
import assert from 'node:assert/strict';
import { nextAction, requestCounts, requestModel } from '../src/frontend/request-model.js';

const base = { id: 'request', title: 'Check identifiers', summary: 'A limited comparison',
  status: 'awaiting_contributions', initiatorAccountId: 'daniel',
  participantProfiles: { daniel: 'Daniel', emma: 'Emma' },
  contributors: [{ accountId: 'daniel', contribution: {}, approval: {} },
    { accountId: 'emma', contribution: null, approval: null }],
  execution: null, updatedAt: '2026-12-10T00:00:00.000Z' };

test('pending actions and completed results are derived consistently from authoritative request state', () => {
  assert.equal(requestModel(base, 'emma').action, 'Choose a dataset and confirm participation');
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
  assert.equal(requestModel(stale, 'daniel').action, 'Confirm the revised scope and participate');
  assert.equal(requestModel(stale, 'emma').action, null);
});

test('next action follows protocol ownership, local prerequisites, and terminal states', () => {
  const authorized = { ...base, status: 'authorized', workflowVersion: 2,
    contributors: base.contributors.map((owner) => ({ ...owner, confirmed: true })),
    protocol: { clientAccountId: 'daniel', serverAccountId: 'emma' } };
  assert.equal(nextAction(authorized, 'daniel', { vaultUnlocked: false }).kind, 'unlock');
  assert.equal(nextAction(authorized, 'daniel', { vaultUnlocked: true, snapshotAvailable: false }).kind, 'restore');
  assert.equal(nextAction(authorized, 'daniel', { vaultUnlocked: true, snapshotAvailable: true }).kind, 'compute');
  assert.equal(nextAction(authorized, 'emma').kind, 'wait');
  const responseDue = { ...authorized, execution: { status: 'awaiting_server_response',
    expiresAt: '2099-01-01T00:00:00.000Z' } };
  assert.equal(nextAction(responseDue, 'emma').kind, 'compute');
  assert.equal(nextAction(responseDue, 'daniel').kind, 'wait');
  assert.equal(nextAction({ ...responseDue, execution: { status: 'completed' } }, 'emma').kind, 'none');
  assert.equal(nextAction({ ...authorized, status: 'cancelled' }, 'daniel').kind, 'none');
});
