import test from 'node:test';
import assert from 'node:assert/strict';
import { nextComputationStep } from '../static/hello-world/src/execution-state.mjs';

const record = { status: 'authorized', readyForComputation: true,
  protocol: { clientAccountId: 'daniel', serverAccountId: 'emma' }, execution: null };
const session = (status) => ({ status, expiresAt: '2026-12-10T01:00:00.000Z' });
const now = Date.parse('2026-12-10T00:00:00.000Z');

test('browser orchestration advances only for the owner whose local step is due', () => {
  assert.equal(nextComputationStep(record, 'daniel', true, now), 'begin');
  assert.equal(nextComputationStep(record, 'emma', true, now), null);
  assert.equal(nextComputationStep(record, 'daniel', false, now), null);
  assert.equal(nextComputationStep({ ...record, execution: session('awaiting_server_response') }, 'emma', true, now), 'respond');
  assert.equal(nextComputationStep({ ...record, execution: session('awaiting_client_result') }, 'daniel', true, now), 'finish');
  assert.equal(nextComputationStep({ ...record, execution: session('completed') }, 'daniel', true, now), null);
  assert.equal(nextComputationStep({ ...record, execution: session('awaiting_server_response') }, 'daniel', true,
    now + 31 * 60 * 60 * 1000), 'begin');
});
