import test from 'node:test';
import assert from 'node:assert/strict';
import { createRovoActions } from '../src/backend/rovo.js';
import { createWorkspaceLinks } from '../src/services/workspace-links.js';

const user = (accountId) => ({ principal: { accountId } });
const id = '11111111-1111-4111-8111-111111111111';
const proposal = { title: 'Compare protected identifiers', purpose: 'Check for duplicate identifiers before release.',
  summary: 'Compare the approved snapshots for a duplicate.', operation: 'overlap',
  ownerAccountIds: ['owner-a', 'owner-b'], reviewerAccountIds: [],
  recipientAccountIds: ['owner-a', 'reviewer'], clientAccountId: 'owner-a',
  requirements: [{ concept: 'First identifier set' }, { concept: 'Second identifier set' }],
  restrictions: ['Do not show raw identifiers'] };

function harness() {
  const calls = [];
  const record = { id, title: proposal.title, status: 'draft', operation: 'overlap',
    purpose: proposal.purpose, initiatorAccountId: 'owner-a',
    recipientAccountIds: ['owner-a', 'reviewer'], participantProfiles: { 'owner-a': 'Owner A', 'owner-b': 'Owner B' },
    contributors: [{ accountId: 'owner-a', confirmed: false }, { accountId: 'owner-b', confirmed: false }],
    execution: null };
  const collaboration = {
    async create(input) { calls.push(input); return record; },
    async read({ accountId }) { if (!['owner-a', 'owner-b', 'reviewer'].includes(accountId)) throw new Error('Resource unavailable.');
      return record; },
    async summaries({ accountId }) { calls.push({ summariesFor: accountId }); return [record]; },
    async suggestions({ accountId, query }) { calls.push({ suggestionsFor: accountId, query });
      return { users: [{ accountId: 'owner-b', displayName: 'Owner B' }], graphUsers: [], teams: [] }; },
  };
  const actions = createRovoActions({ collaboration, requests: { read: async () => record },
    jira: { getUser: async (accountId) => ({ accountId, displayName: accountId }) },
    contextService: { collect: async () => { throw new Error('Unexpected issue read.'); } },
    workspaceLinks: { get: async () => 'https://example.atlassian.net/jira/apps/6de4662f-32fe-46e7-8f28-a7aab0047a76/22222222-2222-4222-8222-222222222222' } });
  return { actions, calls, record };
}

test('Rovo proposal validation rejects missing owners, unsupported operations and recipient mismatch', async () => {
  const { actions, calls } = harness();
  const invalid = [
    { ...proposal, ownerAccountIds: ['owner-a'] },
    { ...proposal, operation: 'raw_rows' },
    { ...proposal, recipientAccountIds: ['reviewer'] },
  ];
  for (const value of invalid) await assert.rejects(actions.prepareDraft({ proposalJson: JSON.stringify(value) }, user('owner-a')));
  assert.equal(calls.length, 0);
});

test('Rovo accepts supported display labels but stores canonical operations and disclosure', async () => {
  const { actions, calls } = harness();
  for (const [label, operation, permittedOutput] of [
    ['overlap yes/no', 'overlap', 'indicator'],
    ['intersection count', 'cardinality', 'count'],
    ['computing-owner matched record references', 'matched_references', 'client_references'],
    ['computing owner’s matched record references', 'matched_references', 'client_references'],
  ]) {
    const ready = await actions.prepareDraft({ proposalJson: JSON.stringify({ ...proposal, operation: label }) }, user('owner-a'));
    const normalized = JSON.parse(ready.proposalJson);
    assert.equal(normalized.operation, operation);
    assert.equal(normalized.permittedOutput, permittedOutput);
    assert.equal(ready.reviewDigest.length, 64);
    if (operation === 'matched_references') {
      await actions.createDraft({ proposalJson: ready.proposalJson, reviewDigest: ready.reviewDigest,
        confirmation: 'Create this Private Match draft' }, user('owner-a'));
      assert.equal(calls.at(-1).input.operation, 'matched_references');
      assert.equal(calls.at(-1).draftOnly, true);
    }
  }
  await assert.rejects(actions.prepareDraft({ proposalJson: JSON.stringify({ ...proposal,
    operation: 'raw matched rows' }) }, user('owner-a')), /Unsupported operation/);
});

test('Rovo derives actor from Forge context and creates only a private confirmed draft', async () => {
  const { actions, calls } = harness();
  const payload = { proposalJson: JSON.stringify(proposal), accountId: 'attacker' };
  await assert.rejects(actions.prepareDraft(payload, {}), /signed-in/);
  const ready = await actions.prepareDraft(payload, user('owner-a'));
  await assert.rejects(actions.createDraft({ ...payload, reviewDigest: ready.reviewDigest }, user('owner-a')), /confirmation/);
  await assert.rejects(actions.createDraft({ ...payload, reviewDigest: 'wrong', confirmation: 'Create this Private Match draft' }, user('owner-a')), /changed/);
  const created = await actions.createDraft({ ...payload, reviewDigest: ready.reviewDigest,
    confirmation: 'Create this Private Match draft' }, user('owner-a'));
  assert.equal(created.status, 'draft_created');
  assert.equal(calls[0].accountId, 'owner-a');
  assert.equal(calls[0].draftOnly, true);
  assert.match(created.request.requestUrl, /privateMatchRequestId=/);
});

test('Rovo pending actions are from current account and restricted findings stay unavailable', async () => {
  const { actions, calls, record } = harness();
  const mine = await actions.myRequests({ accountId: 'attacker' }, user('owner-a'));
  assert.equal(calls[0].summariesFor, 'owner-a');
  assert.equal(mine.pending[0].nextAction, 'Share request');
  await assert.rejects(actions.requestStatus({ requestId: id }, user('outsider')), /unavailable/);
  record.status = 'authorized';
  record.execution = { status: 'completed', result: { overlap: true } };
  record.evidence = { version: 1, completedAt: '2026-12-14T00:00:00Z', revision: 1 };
  assert.deepEqual(await actions.authorizedFinding({ requestId: id }, user('owner-b')), { status: 'unavailable' });
  const finding = await actions.authorizedFinding({ requestId: id }, user('reviewer'));
  assert.equal(finding.result.overlap, true);
  assert.equal(finding.result.references, undefined);
});

test('workspace links accept only the current tenant and app route', async () => {
  const values = new Map();
  const links = createWorkspaceLinks({ kvs: { get: async (key) => values.get(key),
    set: async (key, value) => values.set(key, value) },
  jira: { getSiteUrl: async () => 'https://example.atlassian.net' } });
  const url = 'https://example.atlassian.net/jira/apps/6de4662f-32fe-46e7-8f28-a7aab0047a76/22222222-2222-4222-8222-222222222222';
  assert.equal(await links.register(`${url}?privateMatchRequestId=${id}`), url);
  await assert.rejects(links.register(url.replace('example.atlassian.net', 'other.atlassian.net')));
  await assert.rejects(links.register(url.replace('6de4662f-32fe-46e7-8f28-a7aab0047a76', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')));
});
