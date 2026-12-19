import test from 'node:test';
import assert from 'node:assert/strict';
import { dashboardModel } from '../src/frontend/dashboard-model.js';

const owner = { accountId: 'daniel', confirmed: true };
const base = { title: 'Banking check', summary: 'Compare account identifiers',
  initiatorAccountId: 'daniel', contributors: [owner],
  participantProfiles: { daniel: 'Daniel' }, updatedAt: '2026-12-12T12:00:00.000Z',
  recipientAccountIds: ['daniel'], operation: 'overlap', execution: null };
const record = (id, changes) => ({ ...base, id, ...changes });

test('overview uses authorized summaries for counts and disclosed outcomes', () => {
  const records = [
    record('draft', { status: 'draft' }),
    record('participate', { status: 'awaiting_contributions',
      contributors: [{ accountId: 'daniel', confirmed: false }] }),
    record('positive', { status: 'authorized', execution: { status: 'completed', result: { overlap: true } } }),
    record('negative', { status: 'authorized', execution: { status: 'completed', result: { overlap: false } } }),
    // A completed request may be visible to a contributor who is not a result
    // recipient. The summary projection omits its result, so the chart must too.
    record('restricted', { status: 'authorized', recipientAccountIds: ['reviewer'],
      execution: { status: 'completed' } }),
    record('cancelled', { status: 'cancelled' }),
  ];
  const model = dashboardModel(records, 'daniel');
  assert.equal(model.active.length, 2);
  assert.equal(model.pending.length, 2);
  assert.equal(model.completed.length, 3);
  assert.deepEqual(model.outcomes, [
    { label: 'Overlap or matches', value: 1 }, { label: 'No overlap', value: 1 },
  ]);
  assert.equal(model.findings.length, 2);
  assert.equal(model.status.reduce((sum, item) => sum + item.value, 0), records.length);
});

test('trend stays empty until enough distinct days of visible activity exist', () => {
  const short = [0, 1, 2].map((index) => record(String(index), {
    status: 'draft', lastActivity: { at: `2026-12-${10 + index}T12:00:00.000Z` },
  }));
  assert.deepEqual(dashboardModel(short, 'daniel').trend, []);
  const full = [...short, record('fourth', { status: 'draft',
    lastActivity: { at: '2026-12-12T13:00:00.000Z' } })];
  assert.deepEqual(dashboardModel(full, 'daniel').trend.map((item) => item.events), [1, 1, 2]);
});
