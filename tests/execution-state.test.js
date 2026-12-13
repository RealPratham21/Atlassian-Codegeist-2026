import test from 'node:test';
import assert from 'node:assert/strict';
import { isActiveVerification, nextComputationStep, participationStage } from '../static/hello-world/src/execution-state.mjs';

const record = { status: 'authorized', readyForComputation: true,
  protocol: { clientAccountId: 'daniel', serverAccountId: 'emma' }, execution: null };
const session = (status) => ({ status, expiresAt: '2026-12-10T01:00:00.000Z' });
const now = Date.parse('2026-12-10T00:00:00.000Z');

test('browser orchestration advances only for the owner whose local step is due', () => {
  assert.equal(nextComputationStep(record, 'daniel', true, now), 'begin');
  assert.equal(nextComputationStep(record, 'emma', true, now), null);
  assert.equal(nextComputationStep(record, 'daniel', false, now), null);
  assert.equal(nextComputationStep({ ...record, execution: session('awaiting_server_response') }, 'emma', true, now), 'respond');
  assert.equal(nextComputationStep({ ...record, execution: session('awaiting_client_request') }, 'daniel', true, now), 'submit');
  assert.equal(nextComputationStep({ ...record, execution: session('awaiting_client_result') }, 'daniel', true, now), 'finish');
  assert.equal(nextComputationStep({ ...record, execution: session('completed') }, 'daniel', true, now), null);
  assert.equal(nextComputationStep({ ...record, execution: session('awaiting_server_response') }, 'daniel', true,
    now + 31 * 60 * 60 * 1000), 'begin');
});

test('closed requests stay out of the active queue and pending owners are identified', () => {
  const pending = { ...record, status: 'awaiting_contributions', participantProfiles: {
    daniel: 'Daniel Carter', emma: 'Emma Wilson',
  }, contributors: [{ accountId: 'daniel', approval: { at: 'now' } },
    { accountId: 'emma', approval: null }] };
  assert.equal(isActiveVerification(pending, 'daniel'), true);
  assert.equal(isActiveVerification({ ...pending, status: 'cancelled' }, 'daniel'), false);
  assert.equal(isActiveVerification({ ...pending, status: 'rejected' }, 'emma'), false);
  assert.equal(isActiveVerification({ ...record, execution: session('completed'),
    contributors: pending.contributors }, 'daniel'), false);
  assert.equal(participationStage(pending, 'daniel'), 'Waiting for Emma Wilson to confirm in Verification Requests');
  assert.equal(participationStage(pending, 'emma'), 'Your confirmation is needed in Verification Requests');
  const stale = { ...pending, contributors: [{ accountId: 'daniel', approval: {}, confirmed: false },
    { accountId: 'emma', approval: {}, confirmed: true }] };
  assert.equal(participationStage(stale, 'daniel'), 'Your confirmation is needed in Verification Requests');
});
