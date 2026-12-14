import test from 'node:test';
import assert from 'node:assert/strict';
import { createCollaborationService } from '../src/services/collaboration.js';
import { createExecutionService } from '../src/services/execution.js';
import { createCollaborationResolvers } from '../src/backend/collaboration.js';
import { supplierRequestDefaults } from '../src/recommendations/supplier-request.js';
import { commitmentFor, genericSchema, newSecret, parseTable, prepareDataset, toHex, verifySnapshot } from '../static/hello-world/src/dataset-utils.mjs';

// Forge storage returns JSON values rather than the original in-memory
// objects. Reordering object fields reproduces a valid serialization round
// trip, which consent digests must survive.
function reordered(value) {
  if (Array.isArray(value)) return value.map(reordered);
  if (value && typeof value === 'object') return Object.fromEntries(
    Object.entries(value).sort(([a], [b]) => a.localeCompare(b))
      .map(([key, item]) => [key, reordered(item)]));
  return value;
}

function fixture({ reorderStoredKeys = false } = {}) {
  const records = new Map();
  const datasets = new Map();
  let sequence = 0;
  const store = {
    async get(id) { return structuredClone(records.get(id) || null); },
    async create(record) { records.set(record.id, reorderStoredKeys ? reordered(record) : structuredClone(record)); },
    async update(previous, updated) {
      if (records.get(previous.id)?.changeNumber !== previous.changeNumber) throw new Error('Request changed.');
      records.set(updated.id, reorderStoredKeys ? reordered(updated) : structuredClone(updated));
    },
    async idsFor(accountId) {
      return [...records.values()].filter((record) => record.initiatorAccountId === accountId ||
        (record.status !== 'draft' && [
          ...record.contributors.map((item) => item.accountId), ...record.reviewerAccountIds,
          ...record.recipientAccountIds,
        ].includes(accountId))).map((record) => record.id);
    },
  };
  const service = createCollaborationService({ store,
    datasets: { async inspectVersion({ accountId, id, version }) {
      const dataset = datasets.get(id);
      if (!dataset || dataset.ownerAccountId !== accountId) throw new Error('Resource unavailable.');
      if (dataset.status !== 'active') throw new Error('Archived datasets cannot be contributed.');
      const selected = dataset.versions.find((item) => item.version === version);
      if (!selected) throw new Error('Select a registered dataset version.');
      return { dataset, version: selected };
    } },
    jira: { async getUser(accountId) { return { accountId, displayName: accountId }; }, async searchUsers() { return []; } },
    graph: { async userTeams() { throw new Error('Unavailable'); }, async teamMembers() { throw new Error('Unavailable'); } },
    createId: () => `11111111-1111-4111-8111-${String(++sequence).padStart(12, '0')}`,
    now: () => '2026-12-10T00:00:00.000Z' });
  function addDataset(id, ownerAccountId, options = {}) {
    datasets.set(id, { id, name: id, ownerAccountId, status: 'active', type: options.type || 'generic_csv',
      versions: [{ version: 1, type: options.type || 'generic_csv', availableFields: options.fields || ['code', 'status'],
        comparisonFields: options.comparisonFields || ['code'], normalization: options.normalization || 'exact-v1',
        referenceField: options.referenceField || null, recordFilter: null,
        selectedCount: 2, commitment: options.commitment || 'a'.repeat(64) }] });
  }
  return { service, store, datasets, addDataset };
}

const input = { title: 'Compare identifiers', purpose: 'Check overlap for a documented audit', summary: 'Compare the selected registers.',
  operation: 'overlap', ownerAccountIds: ['daniel', 'emma'], reviewerAccountIds: ['sarah'],
  recipientAccountIds: ['sarah'], requirements: [{ concept: 'Supplier code' }, { concept: 'Employee code' }] };

test('Rovo workflow 2 draft remains initiator-only until explicitly shared', async () => {
  const { service } = fixture();
  const scoped = { ...input, workflowVersion: 2, recipientAccountIds: ['daniel', 'sarah'],
    clientAccountId: 'daniel' };
  const draft = await service.create({ accountId: 'coordinator', input: scoped, draftOnly: true });
  assert.equal(draft.status, 'draft');
  assert.deepEqual(await service.list({ accountId: 'emma' }), []);
  await assert.rejects(service.read({ accountId: 'sarah', id: draft.id }), /unavailable/);
  const shared = await service.invite({ accountId: 'coordinator', id: draft.id,
    expectedChangeNumber: draft.changeNumber });
  assert.equal(shared.status, 'awaiting_contributions');
  assert.equal((await service.list({ accountId: 'emma' })).length, 1);
});

test('generic request remains private until invitation and requires two independent same-revision approvals', async () => {
  const { service, addDataset, datasets } = fixture();
  addDataset('d1', 'daniel'); addDataset('d2', 'emma', { commitment: 'b'.repeat(64) });
  let request = await service.create({ accountId: 'coordinator', input });
  assert.equal(request.status, 'draft');
  assert.deepEqual(await service.list({ accountId: 'sarah' }), []);
  await assert.rejects(service.read({ accountId: 'sarah', id: request.id }), /unavailable/);
  await assert.rejects(service.read({ accountId: 'outsider', id: request.id }), /unavailable/);
  request = await service.invite({ accountId: 'coordinator', id: request.id, expectedChangeNumber: request.changeNumber });
  assert.equal((await service.list({ accountId: 'sarah' })).length, 1);
  await assert.rejects(service.contribute({ accountId: 'sarah', id: request.id,
    expectedChangeNumber: request.changeNumber, selection: {} }), /data owner|version/);
  request = await service.contribute({ accountId: 'daniel', id: request.id,
    expectedChangeNumber: request.changeNumber, selection: { datasetId: 'd1', version: 1,
      comparisonField: 'code', normalization: 'exact-v1' } });
  assert.equal(request.status, 'awaiting_contributions');
  await assert.rejects(service.approve({ accountId: 'daniel', id: request.id,
    expectedChangeNumber: request.changeNumber, expectedRevision: request.revision,
    expectedDigest: request.scopeDigest }), /Both contributions/);
  request = await service.contribute({ accountId: 'emma', id: request.id,
    expectedChangeNumber: request.changeNumber, selection: { datasetId: 'd2', version: 1,
      comparisonField: 'code', normalization: 'exact-v1' } });
  assert.equal(request.status, 'awaiting_approvals');
  const stale = request;
  request = await service.approve({ accountId: 'daniel', id: request.id,
    expectedChangeNumber: request.changeNumber, expectedRevision: request.revision,
    expectedDigest: request.scopeDigest });
  assert.equal(request.status, 'awaiting_approvals');
  await assert.rejects(service.approve({ accountId: 'emma', id: stale.id,
    expectedChangeNumber: stale.changeNumber, expectedRevision: stale.revision,
    expectedDigest: stale.scopeDigest }), /changed/);
  await assert.rejects(service.approve({ accountId: 'daniel', id: request.id,
    expectedChangeNumber: request.changeNumber, expectedRevision: request.revision,
    expectedDigest: request.scopeDigest }), /already approved/);
  request = await service.approve({ accountId: 'emma', id: request.id,
    expectedChangeNumber: request.changeNumber, expectedRevision: request.revision,
    expectedDigest: request.scopeDigest });
  assert.equal(request.status, 'authorized');
  assert.equal(request.readyForComputation, false); // Phase 6 requires disclosed protocol roles and fresh approvals.
  assert.equal(request.contributors[0].approval.scopeDigest, request.contributors[1].approval.scopeDigest);
  assert.equal(request.contributors[0].approval.revision, request.contributors[1].approval.revision);
  datasets.get('d2').status = 'archived';
  assert.equal((await service.read({ accountId: 'sarah', id: request.id })).readyForComputation, false);
  request = await service.revise({ accountId: 'coordinator', id: request.id,
    expectedChangeNumber: request.changeNumber, input: { purpose: 'Revised documented audit purpose' } });
  assert.equal(request.status, 'awaiting_approvals');
  assert.equal(request.contributors.every((item) => item.approval === null), true);
  await assert.rejects(service.read({ accountId: 'outsider', id: request.id }), /unavailable/);
  assert.equal(request.originIssueKey, null);
});

test('new workflow confirms an initiator contribution at creation and authorizes after one confirmation per owner', async () => {
  const { service, addDataset } = fixture();
  addDataset('d1', 'daniel'); addDataset('d2', 'emma', { commitment: 'b'.repeat(64) });
  const selection = (datasetId) => ({ datasetId, version: 1, comparisonField: 'code', normalization: 'exact-v1' });
  let request = await service.create({ accountId: 'daniel', input: { ...input, workflowVersion: 2,
    recipientAccountIds: ['daniel', 'sarah'], selfSelection: selection('d1') } });
  assert.equal(request.status, 'awaiting_contributions');
  assert.equal(request.protocol.clientAccountId, 'daniel');
  assert.ok(request.contributors[0].approval);
  assert.equal((await service.list({ accountId: 'emma' })).length, 1);
  await assert.rejects(service.contribute({ accountId: 'daniel', id: request.id,
    expectedChangeNumber: request.changeNumber, selection: selection('d1') }), /already confirmed/);
  request = await service.contribute({ accountId: 'emma', id: request.id,
    expectedChangeNumber: request.changeNumber, selection: selection('d2') });
  assert.equal(request.status, 'authorized');
  assert.equal(request.readyForComputation, true);
  assert.equal(request.contributors.every((item) => item.approval), true);
  const approvedRevision = request.revision;
  request = await service.revise({ accountId: 'daniel', id: request.id,
    expectedChangeNumber: request.changeNumber, input: { title: 'Clearer title' } });
  assert.equal(request.status, 'authorized');
  assert.equal(request.revision, approvedRevision);
  assert.equal(request.contributors.every((item) => item.approval), true);
  await assert.rejects(service.approve({ accountId: 'emma', id: request.id,
    expectedChangeNumber: request.changeNumber }), /already includes authorization/);
  request = await service.revise({ accountId: 'daniel', id: request.id,
    expectedChangeNumber: request.changeNumber, input: { purpose: 'A materially different purpose' } });
  assert.equal(request.status, 'awaiting_contributions');
  assert.equal(request.contributors.every((item) => item.approval === null), true);
});

test('owner confirmations survive a JSON storage round trip with reordered fields', async () => {
  const { service, store, datasets, addDataset } = fixture({ reorderStoredKeys: true });
  addDataset('d1', 'daniel'); addDataset('d2', 'emma');
  const selection = (datasetId) => ({ datasetId, version: 1, comparisonField: 'code', normalization: 'exact-v1' });
  let request = await service.create({ accountId: 'daniel', input: { ...input, workflowVersion: 2,
    recipientAccountIds: ['daniel'], selfSelection: selection('d1') } });
  request = await service.read({ accountId: 'daniel', id: request.id });
  assert.equal(request.contributors[0].confirmed, true);
  request = await service.contribute({ accountId: 'emma', id: request.id,
    expectedChangeNumber: request.changeNumber, selection: selection('d2') });
  request = await service.read({ accountId: 'daniel', id: request.id });
  assert.equal(request.status, 'authorized');
  assert.equal(request.contributors.every((item) => item.confirmed), true);
  const execution = createExecutionService({ store, datasets: { inspectVersion: async ({ accountId, id, version }) => {
    const dataset = datasets.get(id);
    if (!dataset || dataset.ownerAccountId !== accountId || dataset.status !== 'active') throw new Error('Unavailable.');
    return { dataset, version: dataset.versions.find((item) => item.version === version) };
  } }, scopeDigest: service.scopeDigest });
  const session = await execution.start({ accountId: 'daniel', id: request.id,
    expectedChangeNumber: request.changeNumber });
  assert.equal(session.status, 'awaiting_client_request');
  assert.equal(session.scopeDigest, service.scopeDigest(await store.get(request.id)));
});

test('pending requests reconcile valid decisions and expose stale decisions for reconfirmation', async () => {
  const { service, store, addDataset } = fixture();
  addDataset('d1', 'daniel'); addDataset('d2', 'emma');
  const selection = (datasetId) => ({ datasetId, version: 1, comparisonField: 'code', normalization: 'exact-v1' });
  let request = await service.create({ accountId: 'daniel', input: { ...input, workflowVersion: 2,
    recipientAccountIds: ['daniel'], selfSelection: selection('d1') } });
  request = await service.contribute({ accountId: 'emma', id: request.id,
    expectedChangeNumber: request.changeNumber, selection: selection('d2') });
  const stored = await store.get(request.id);
  await store.update(stored, { ...stored, status: 'awaiting_contributions', changeNumber: stored.changeNumber + 1 });
  request = await service.read({ accountId: 'daniel', id: request.id });
  assert.equal(request.status, 'authorized');
  assert.equal(request.contributors.every((item) => item.confirmed), true);

  const current = await store.get(request.id);
  const stale = structuredClone(current);
  stale.status = 'authorized';
  stale.changeNumber += 1;
  stale.contributors[0].approval.scopeDigest = 'stale';
  await store.update(current, stale);
  request = await service.read({ accountId: 'daniel', id: request.id });
  assert.equal(request.status, 'awaiting_contributions');
  assert.equal(request.contributors[0].confirmed, false);
  assert.equal(request.contributors[1].confirmed, true);
  request = await service.contribute({ accountId: 'daniel', id: request.id,
    expectedChangeNumber: request.changeNumber, selection: selection('d1') });
  assert.equal(request.status, 'authorized');
});

test('a coordinator can create a new request without contributing, but a computing owner must receive results', async () => {
  const { service } = fixture();
  await assert.rejects(service.create({ accountId: 'coordinator', input: { ...input, workflowVersion: 2 } }),
    /authorized to receive/);
  const request = await service.create({ accountId: 'coordinator', input: { ...input,
    workflowVersion: 2, recipientAccountIds: ['emma', 'sarah'] } });
  assert.equal(request.status, 'awaiting_contributions');
  assert.equal(request.protocol.clientAccountId, 'emma');
  assert.equal(request.contributors.every((item) => item.approval === null), true);
});

test('single-confirmation authorization is sufficient to start the same distributed PSI engine', async () => {
  const { service, store, addDataset, datasets } = fixture();
  addDataset('d1', 'daniel'); addDataset('d2', 'emma');
  let request = await service.create({ accountId: 'daniel', input: { ...input, workflowVersion: 2,
    recipientAccountIds: ['daniel'], selfSelection: { datasetId: 'd1', version: 1,
      comparisonField: 'code', normalization: 'exact-v1' } } });
  request = await service.contribute({ accountId: 'emma', id: request.id,
    expectedChangeNumber: request.changeNumber, selection: { datasetId: 'd2', version: 1,
      comparisonField: 'code', normalization: 'exact-v1' } });
  const execution = createExecutionService({ store, datasets: { inspectVersion: async ({ accountId, id, version }) => {
    const dataset = datasets.get(id);
    if (dataset?.ownerAccountId !== accountId || dataset.status !== 'active') throw new Error('Dataset unavailable.');
    return { dataset, version: dataset.versions.find((item) => item.version === version) };
  } }, scopeDigest: service.scopeDigest });
  const session = await execution.start({ accountId: 'daniel', id: request.id,
    expectedChangeNumber: request.changeNumber });
  assert.equal(session.status, 'awaiting_client_request');
});

test('dataset ownership, archive state, normalization, and supplier filter are enforced', async () => {
  const { service, datasets, addDataset } = fixture();
  addDataset('supplier', 'daniel', { type: 'supplier_banking', fields: ['supplier_reference', 'proposed_bank_id', 'status'],
    comparisonFields: ['proposed_bank_id'], normalization: 'identifier-v1' });
  addDataset('payroll', 'emma', { type: 'employee_payroll', fields: ['bank_id', 'status'],
    comparisonFields: ['bank_id'], normalization: 'identifier-v1' });
  const template = supplierRequestDefaults({ templateId: 'supplier-employee-conflict-v1',
    subject: { reference: 'VND-042' }, verificationType: 'Supplier screening', purpose: 'Check the proposed bank change',
    policies: [{ title: 'Policy', source: { url: 'https://example.test/policy', version: 1 } }] });
  let request = await service.create({ accountId: 'daniel', input: { ...input, operation: 'overlap' }, template, originIssueKey: 'FIN-1' });
  request = await service.invite({ accountId: 'daniel', id: request.id, expectedChangeNumber: request.changeNumber });
  await assert.rejects(service.contribute({ accountId: 'emma', id: request.id,
    expectedChangeNumber: request.changeNumber, selection: { datasetId: 'supplier', version: 1,
      comparisonField: 'proposed_bank_id', normalization: 'identifier-v1' } }), /unavailable/);
  await assert.rejects(service.contribute({ accountId: 'daniel', id: request.id,
    expectedChangeNumber: request.changeNumber, selection: { datasetId: 'supplier', version: 1,
      comparisonField: 'proposed_bank_id', normalization: 'identifier-v1' } }), /required supplier/);
  request = await service.contribute({ accountId: 'daniel', id: request.id,
    expectedChangeNumber: request.changeNumber, selection: { datasetId: 'supplier', version: 1,
      comparisonField: 'proposed_bank_id', normalization: 'identifier-v1',
      recordFilter: { field: 'supplier_reference', operator: 'equals', value: 'VND-042' } } });
  request = await service.contribute({ accountId: 'emma', id: request.id,
    expectedChangeNumber: request.changeNumber, selection: { datasetId: 'payroll', version: 1,
      comparisonField: 'bank_id', normalization: 'identifier-v1',
      recordFilter: { field: 'status', operator: 'equals', value: 'active' } } });
  datasets.get('payroll').status = 'archived';
  await assert.rejects(service.approve({ accountId: 'daniel', id: request.id,
    expectedChangeNumber: request.changeNumber, expectedRevision: request.revision,
    expectedDigest: request.scopeDigest }), /Archived/);
  const invited = await service.read({ accountId: 'sarah', id: request.id });
  assert.equal(invited.originIssueKey, null);
  assert.equal(invited.contributors[0].contribution.datasetId, 'supplier');
});

test('generic CSV V2 recovery works while legacy V1 remains covered by existing tests', async () => {
  const csv = 'reference,identifier,status\nA-1, 00 123 ,active\nA-2,00456,inactive\n';
  const bytes = new TextEncoder().encode(csv);
  const table = parseTable(csv);
  const schema = genericSchema(table.headers);
  const prepared = prepareDataset(table, 'generic_csv', schema, { comparisonFields: ['identifier'],
    referenceField: 'reference', normalization: 'identifier-v1',
    recordFilter: { field: 'status', operator: 'equals', value: 'active' } });
  assert.equal(prepared.selectedCount, 1);
  assert.equal(prepared.selected[0].bank, '00123');
  const secret = newSecret();
  const commitment = await commitmentFor(bytes, 'generic_csv', schema, secret, prepared);
  const version = { type: 'generic_csv', schema, ...prepared, commitment };
  const recovery = { format: 'PrivateMatchRecoveryV2', type: 'generic_csv', schema,
    commitment, secret: toHex(secret), comparisonFields: prepared.comparisonFields,
    referenceField: prepared.referenceField, normalization: prepared.normalization,
    recordFilter: prepared.recordFilter };
  assert.equal(await verifySnapshot(bytes, version, recovery), true);
  assert.equal(await verifySnapshot(bytes, version, { ...recovery, normalization: 'exact-v1' }), false);
});

test('supplier template also accepts generic CSV mappings with the required reference and active filters', async () => {
  const { service, addDataset } = fixture();
  addDataset('supplier-generic', 'daniel', { fields: ['supplier_code', 'bank_code'],
    comparisonFields: ['bank_code'], referenceField: 'supplier_code', normalization: 'identifier-v1' });
  addDataset('payroll-generic', 'emma', { fields: ['bank_code', 'employment_state'],
    comparisonFields: ['bank_code'], normalization: 'identifier-v1' });
  const template = supplierRequestDefaults({ templateId: 'supplier-employee-conflict-v1',
    subject: { reference: 'VND-042' }, verificationType: 'Supplier screening', purpose: 'Check a proposed change',
    policies: [] });
  let request = await service.create({ accountId: 'daniel', input, template });
  request = await service.invite({ accountId: 'daniel', id: request.id, expectedChangeNumber: request.changeNumber });
  await assert.rejects(service.contribute({ accountId: 'daniel', id: request.id,
    expectedChangeNumber: request.changeNumber, selection: { datasetId: 'supplier-generic', version: 1,
      comparisonField: 'bank_code', normalization: 'identifier-v1',
      recordFilter: { field: 'bank_code', operator: 'equals', value: 'VND-042' } } }), /reference field/);
  request = await service.contribute({ accountId: 'daniel', id: request.id,
    expectedChangeNumber: request.changeNumber, selection: { datasetId: 'supplier-generic', version: 1,
      comparisonField: 'bank_code', normalization: 'identifier-v1',
      recordFilter: { field: 'supplier_code', operator: 'equals', value: 'VND-042' } } });
  request = await service.contribute({ accountId: 'emma', id: request.id,
    expectedChangeNumber: request.changeNumber, selection: { datasetId: 'payroll-generic', version: 1,
      comparisonField: 'bank_code', normalization: 'identifier-v1',
      recordFilter: { field: 'employment_state', operator: 'equals', value: 'active' } } });
  assert.equal(request.status, 'awaiting_approvals');
});

test('Jira request creation trusts Forge issue and actor context, not browser fields', async () => {
  let received;
  const resolvers = createCollaborationResolvers({ collaboration: {
    async create(input) { received = input; return { id: 'created' }; },
  }, contextService: {}, datasets: {} });
  await resolvers.collaborationCreateFromIssue({
    context: { accountId: 'daniel', extension: { issue: { key: 'FIN-1' } } },
    payload: { accountId: 'attacker', issueKey: 'PAY-1', useRecommendation: false,
      input: { title: 'Manual' } },
  });
  assert.equal(received.accountId, 'daniel');
  assert.equal(received.originIssueKey, 'FIN-1');
  assert.equal(received.input.title, 'Manual');
});
