import test from 'node:test';
import assert from 'node:assert/strict';
import { createCollaborationStore } from '../src/storage/collaboration-store.js';
import { requestSummary } from '../src/services/request-summary.js';

const id = '11111111-1111-4111-8111-111111111111';
const record = { id, changeNumber: 1, title: 'Check a register', summary: 'Check selected identifiers',
  status: 'authorized', workflowVersion: 1, initiatorAccountId: 'daniel', originIssueKey: 'FIN-1',
  updatedAt: '2026-12-12T00:00:00.000Z', operation: 'overlap', recipientAccountIds: ['daniel'],
  reviewerAccountIds: [], participantProfiles: { daniel: 'Daniel', emma: 'Emma' },
  contributors: [{ accountId: 'daniel', contribution: {}, approval: null },
    { accountId: 'emma', contribution: {}, approval: null }],
  protocol: { clientAccountId: 'daniel', serverAccountId: 'emma', disclosure: 'restricted' },
  execution: { status: 'completed', result: { overlap: true }, completedAt: '2026-12-12T00:00:00.000Z' },
  evidence: { purpose: 'private' }, activity: [{ type: 'computation_completed', at: '2026-12-12T00:00:00.000Z' }] };

function fakeKvs() {
  const values = new Map();
  let reads = 0;
  const kvs = {
    entity: () => ({ get: async () => { reads += 1; return null; } }),
    transact: () => {
      const operations = [];
      const chain = { set(key, value) { operations.push(['set', key, value]); return chain; },
        delete(key) { operations.push(['delete', key]); return chain; },
        async execute() {
          const keys = new Set();
          for (const [type, key, value] of operations) {
            if (keys.has(key)) throw new Error('Duplicate key found in request');
            keys.add(key);
            if (type === 'set') values.set(key, value); else values.delete(key);
          }
        } };
      return chain;
    },
    query: () => { let prefix = '';
      const query = { where(_field, condition) { prefix = condition.values[0]; return query; },
        limit() { return query; }, async getMany() { return { results: [...values.entries()]
          .filter(([key]) => key.startsWith(prefix)).map(([, value]) => ({ value })) }; } };
      return query;
    },
  };
  return { kvs, values, get reads() { return reads; } };
}

test('member projections expose only authorized outcomes and omit full evidence', () => {
  const owner = requestSummary(record, 'daniel');
  const other = requestSummary(record, 'emma');
  assert.deepEqual(owner.execution.result, { overlap: true });
  assert.equal(other.execution.result, undefined);
  assert.equal(other.originIssueKey, null);
  assert.equal(owner.evidence, undefined);
  assert.equal(owner.activity, undefined);
  const matched = requestSummary({ ...record, operation: 'matched_references',
    execution: { ...record.execution, result: { count: 1, references: ['PRIVATE-ROW-1'] } } }, 'daniel');
  assert.deepEqual(matched.execution.result, { count: 1, referenceCount: 1 });
  assert.equal(JSON.stringify(matched).includes('PRIVATE-ROW-1'), false);
});

test('listing current member projections does not read every full request', async () => {
  const fake = fakeKvs();
  const store = createCollaborationStore({ kvs: fake.kvs, summarize: requestSummary });
  await store.create(record, ['daniel', 'emma']);
  const entries = await store.summariesFor('emma');
  assert.equal(entries.length, 1);
  assert.equal(entries[0].summary.execution.result, undefined);
  assert.equal(fake.reads, 0);
});

test('one person with several request roles produces one transaction key', async () => {
  const fake = fakeKvs();
  const store = createCollaborationStore({ kvs: fake.kvs, summarize: requestSummary });
  const roles = ['daniel', 'emma', 'daniel', 'daniel'];
  await store.create(record, roles);
  const updated = { ...record, changeNumber: 2, status: 'authorized' };
  await store.update(record, updated, roles, roles);
  assert.equal((await store.summariesFor('daniel')).length, 1);
  assert.equal((await store.summariesFor('emma')).length, 1);
  assert.equal(fake.values.size, 3);
});
