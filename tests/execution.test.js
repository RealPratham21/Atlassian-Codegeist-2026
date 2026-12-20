import test from 'node:test';
import assert from 'node:assert/strict';
import PSI from '@openmined/psi.js';
import { createCollaborationService } from '../src/services/collaboration.js';
import { createExecutionService } from '../src/services/execution.js';
import { commitmentFor, executionSelection, executionValues, parseTable, prepareDataset, toHex, verifySnapshot } from '../static/hello-world/src/dataset-utils.mjs';

const id = '11111111-1111-4111-8111-111111111111';
const encode = (bytes) => Buffer.from(bytes).toString('base64');
const decode = (value) => new Uint8Array(Buffer.from(value, 'base64'));

function fixture(operation = 'overlap') {
  const messages = new Map();
  const versions = new Map();
  let saved;
  const store = {
    async get(key) { return key === id ? structuredClone(saved) : null; },
    async update(before, after, _old, _next, inserts = [], deletes = []) {
      if (saved.changeNumber !== before.changeNumber) throw new Error('Request changed.');
      saved = structuredClone(after);
      inserts.forEach((item) => messages.set(item.key, item.value));
      deletes.forEach((key) => messages.delete(key));
    },
    async message(key) { return messages.get(key); },
  };
  const datasets = { async inspectVersion({ accountId, id: datasetId, version }) {
    const item = versions.get(`${accountId}:${datasetId}:${version}`);
    if (!item || item.status !== 'active') throw new Error('Dataset unavailable.');
    return { version: item, dataset: { id: datasetId } };
  } };
  const collaboration = createCollaborationService({ store, datasets,
    jira: {}, graph: {} });
  saved = { id, changeNumber: 1, revision: 3, status: 'authorized', operation,
    title: 'Screen bank IDs', purpose: 'Authorized test', summary: 'Authorized test', initiatorAccountId: 'daniel',
    reviewerAccountIds: [], recipientAccountIds: ['daniel', 'sarah'], disclosure: {
      permittedOutput: operation === 'overlap' ? 'indicator' : operation === 'cardinality' ? 'count' : 'client_references', restrictions: [] }, policies: [],
    protocol: { name: 'openmined-psi-cardinality-v1', clientAccountId: 'daniel', serverAccountId: 'emma',
      disclosure: 'Client learns exact count; server learns client size.' },
    contributors: ['daniel', 'emma'].map((accountId) => ({ accountId, requirement: { concept: 'Bank ID' },
      contribution: { datasetId: `${accountId}-dataset`, version: 1, commitment: 'a'.repeat(64),
        comparisonField: 'bank_id', normalization: 'identifier-v1' }, approval: null })),
    execution: null, activity: [], updatedAt: '2026-12-10T00:00:00.000Z' };
  const digest = collaboration.scopeDigest(saved);
  saved.contributors.forEach((item) => {
    item.approval = { accountId: item.accountId, revision: 3, scopeDigest: digest };
    versions.set(`${item.accountId}:${item.contribution.datasetId}:1`,
      { version: 1, commitment: item.contribution.commitment, status: 'active' });
  });
  let time = Date.parse('2026-12-10T00:00:00.000Z');
  const execution = createExecutionService({ store, datasets, scopeDigest: collaboration.scopeDigest,
    now: () => time, createId: () => '22222222-2222-4222-8222-222222222222' });
  return { execution, collaboration, store, messages, versions,
    get saved() { return structuredClone(saved); }, advance(ms) { time += ms; } };
}

test('two separate PSI roles exchange bounded messages and disclose only an overlap indicator', async () => {
  const env = fixture();
  const psi = await PSI();
  const client = psi.client.createWithNewKey(false);
  const server = psi.server.createWithNewKey(false);
  const clientIds = ['00123', '00999'];
  const serverIds = ['00123', '00777'];
  const session = await env.execution.start({ accountId: 'daniel', id, expectedChangeNumber: 1 });
  await assert.rejects(env.execution.submitRequest({ accountId: 'emma', id, sessionId: session.sessionId,
    expectedChangeNumber: 2, clientSize: 2, request: encode(client.createRequest(clientIds).serializeBinary()) }), /client/);
  await env.execution.submitRequest({ accountId: 'daniel', id, sessionId: session.sessionId,
    expectedChangeNumber: 2, clientSize: 2, request: encode(client.createRequest(clientIds).serializeBinary()) });
  await assert.rejects(env.execution.submitRequest({ accountId: 'daniel', id, sessionId: session.sessionId,
    expectedChangeNumber: 3, clientSize: 2, request: 'AAAA' }), /Session changed/);
  await assert.rejects(env.execution.inbox({ accountId: 'outsider', id }), /unavailable/);
  const serverInbox = await env.execution.inbox({ accountId: 'emma', id });
  assert.ok(serverInbox.request);
  const setup = server.createSetupMessage(0.000001, 2, serverIds, psi.dataStructure.Raw);
  const response = server.processRequest(psi.request.deserializeBinary(decode(serverInbox.request)));
  await env.execution.submitResponse({ accountId: 'emma', id, sessionId: session.sessionId,
    expectedChangeNumber: 3, setup: encode(setup.serializeBinary()), response: encode(response.serializeBinary()) });
  const clientInbox = await env.execution.inbox({ accountId: 'daniel', id });
  const count = client.getIntersectionSize(psi.serverSetup.deserializeBinary(decode(clientInbox.setup)),
    psi.response.deserializeBinary(decode(clientInbox.response)));
  assert.equal(count, 1);
  await assert.rejects(env.execution.complete({ accountId: 'emma', id, sessionId: session.sessionId,
    expectedChangeNumber: 4, result: { overlap: true } }), /client/);
  await assert.rejects(env.execution.complete({ accountId: 'daniel', id, sessionId: session.sessionId,
    expectedChangeNumber: 4, result: { count: 1 } }), /Invalid result/);
  await env.execution.complete({ accountId: 'daniel', id, sessionId: session.sessionId,
    expectedChangeNumber: 4, result: { overlap: true } });
  assert.deepEqual(env.saved.execution.result, { overlap: true });
  assert.equal(env.saved.evidence.revision, 3);
  assert.deepEqual(env.saved.evidence.result, { overlap: true });
  assert.equal((await env.execution.inbox({ accountId: 'emma', id })).execution.result, undefined);
  assert.equal((await env.execution.inbox({ accountId: 'daniel', id })).execution.result.overlap, true);
  assert.equal(env.messages.size, 0);
  await assert.rejects(env.execution.start({ accountId: 'daniel', id, expectedChangeNumber: 5 }), /already been computed/);
  client.delete(); server.delete();
});

test('stale revision, archived version, expired session, malformed envelope and retry limit block execution', async () => {
  const env = fixture('cardinality');
  await assert.rejects(env.execution.start({ accountId: 'emma', id, expectedChangeNumber: 1 }), /client/);
  await assert.rejects(env.execution.start({ accountId: 'daniel', id, expectedChangeNumber: 0 }), /changed/);
  env.versions.get('emma:emma-dataset:1').status = 'archived';
  await assert.rejects(env.execution.start({ accountId: 'daniel', id, expectedChangeNumber: 1 }), /unavailable/);
  env.versions.get('emma:emma-dataset:1').status = 'active';
  const session = await env.execution.start({ accountId: 'daniel', id, expectedChangeNumber: 1 });
  await assert.rejects(env.execution.submitRequest({ accountId: 'daniel', id, sessionId: session.sessionId,
    expectedChangeNumber: 2, clientSize: 1, request: 'RAW-ID' }), /Invalid or oversized/);
  env.advance(7 * 24 * 60 * 60 * 1000 + 1);
  assert.equal((await env.execution.inbox({ accountId: 'daniel', id })).execution.status, 'expired');
  const retry = await env.execution.start({ accountId: 'daniel', id, expectedChangeNumber: 2 });
  await env.execution.fail({ accountId: 'daniel', id, sessionId: retry.sessionId, expectedChangeNumber: 3 });
  await assert.rejects(env.execution.start({ accountId: 'daniel', id, expectedChangeNumber: 4 }), /Retry limit/);
});

test('revealing PSI positions map only to approved computing-owner references and preserve evidence', async () => {
  const env = fixture('matched_references');
  const psi = await PSI();
  const client = psi.client.createWithNewKey(true);
  const server = psi.server.createWithNewKey(true);
  const session = await env.execution.start({ accountId: 'daniel', id, expectedChangeNumber: 1 });
  await env.execution.submitRequest({ accountId: 'daniel', id, sessionId: session.sessionId,
    expectedChangeNumber: 2, clientSize: 2,
    request: encode(client.createRequest(['AAA', 'BBB']).serializeBinary()) });
  const serverInbox = await env.execution.inbox({ accountId: 'emma', id });
  const setup = server.createSetupMessage(0.000001, 2, ['BBB', 'CCC'], psi.dataStructure.Raw);
  const response = server.processRequest(psi.request.deserializeBinary(decode(serverInbox.request)));
  await env.execution.submitResponse({ accountId: 'emma', id, sessionId: session.sessionId,
    expectedChangeNumber: 3, setup: encode(setup.serializeBinary()), response: encode(response.serializeBinary()) });
  const clientInbox = await env.execution.inbox({ accountId: 'daniel', id });
  const positions = client.getIntersection(psi.serverSetup.deserializeBinary(decode(clientInbox.setup)),
    psi.response.deserializeBinary(decode(clientInbox.response)));
  assert.deepEqual(positions, [1]);
  await env.execution.complete({ accountId: 'daniel', id, sessionId: session.sessionId,
    expectedChangeNumber: 4, result: { count: positions.length, references: ['OWN-2'] } });
  assert.deepEqual((await env.collaboration.read({ accountId: 'sarah', id })).evidence.result,
    { count: 1, references: ['OWN-2'] });
  assert.equal((await env.collaboration.read({ accountId: 'emma', id })).evidence.result, undefined);
  const original = env.saved.evidence;
  await env.collaboration.recordDecision({ accountId: 'sarah', id, expectedChangeNumber: 5,
    decision: 'investigate', note: 'Check with reviewer.' });
  assert.deepEqual(env.saved.evidence, original);
  assert.equal(env.saved.reviewDecisions[0].version, 1);
  client.delete(); server.delete();
});

test('exact registered snapshot and request filter determine local PSI values', async () => {
  const csv = 'supplier_reference,proposed_bank_id,current_bank_id,status\nVND-042,00 123,009,pending_change\nVND-043,00777,008,pending_change\n';
  const bytes = new TextEncoder().encode(csv);
  const schema = { supplier_reference: 'supplier_reference', proposed_bank_id: 'proposed_bank_id',
    current_bank_id: 'current_bank_id', status: 'status' };
  const prepared = prepareDataset(parseTable(csv), 'supplier_banking', schema);
  const secret = new Uint8Array(32).fill(7);
  const commitment = await commitmentFor(bytes, 'supplier_banking', schema, secret);
  const version = { version: 1, type: 'supplier_banking', schema, commitment, comparisonFields: ['proposed_bank_id'],
    recordCount: prepared.recordCount, selectedCount: prepared.selectedCount };
  const recovery = { format: 'PrivateMatchRecoveryV1', datasetId: 'supplier', version: 1, type: 'supplier_banking',
    schema, secret: toHex(secret), commitment };
  const contribution = { datasetId: 'supplier', version: 1, commitment,
    comparisonField: 'proposed_bank_id', normalization: 'identifier-v1',
    recordFilter: { field: 'supplier_reference', operator: 'equals', value: 'VND-042' } };
  // Registration downloads the backup before a server dataset ID exists.
  // Restore must verify that file and bind it to the registered ID locally.
  const downloadedRecovery = { ...recovery, datasetId: null };
  assert.equal(await verifySnapshot(bytes, version, downloadedRecovery), true);
  await assert.rejects(executionSelection(bytes, version, downloadedRecovery, contribution), /does not match/);
  assert.deepEqual((await executionSelection(bytes, version,
    { ...downloadedRecovery, datasetId: 'supplier' }, contribution)).values, ['00123']);
  assert.equal(await verifySnapshot(bytes, version, recovery), true);
  assert.deepEqual(await executionValues(bytes, version, recovery, contribution), ['00123']);
  const selection = await executionSelection(bytes, version, recovery, contribution);
  assert.deepEqual(selection.referencesByValue.get('00123'), ['VND-042']);
  await assert.rejects(executionValues(new TextEncoder().encode(csv + '\n'), version, recovery, contribution), /does not match/);
  await assert.rejects(executionValues(bytes, version, { ...recovery, secret: toHex(new Uint8Array(32).fill(8)) }, contribution), /does not match/);
});

test('generic CSV selection and exact normalization use approved fields without supplier assumptions', async () => {
  const csv = 'ref,code,state\nA-1, Acct-1 ,active\nA-2,Acct-2,inactive\n';
  const bytes = new TextEncoder().encode(csv);
  const schema = { ref: 'ref', code: 'code', state: 'state' };
  const settings = { comparisonFields: ['code'], referenceField: 'ref', normalization: 'exact-v1',
    recordFilter: { field: 'state', operator: 'equals', value: 'active' } };
  const prepared = prepareDataset(parseTable(csv), 'generic_csv', schema, settings);
  const secret = new Uint8Array(32).fill(3);
  const commitment = await commitmentFor(bytes, 'generic_csv', schema, secret, settings);
  const version = { version: 1, type: 'generic_csv', schema, ...settings, commitment,
    recordCount: prepared.recordCount, selectedCount: prepared.selectedCount };
  const recovery = { format: 'PrivateMatchRecoveryV2', datasetId: 'generic', version: 1,
    type: 'generic_csv', schema, ...settings, commitment, secret: toHex(secret) };
  const contribution = { datasetId: 'generic', version: 1, commitment,
    comparisonField: 'code', normalization: 'exact-v1', recordFilter: null };
  assert.deepEqual(await executionValues(bytes, version, recovery, contribution), ['Acct-1']);
  await assert.rejects(executionValues(bytes, { ...version, commitment: 'b'.repeat(64) }, recovery, contribution), /does not match/);
});

test('distributed PSI returns zero for disjoint owner inputs', async () => {
  const psi = await PSI();
  const client = psi.client.createWithNewKey(false);
  const server = psi.server.createWithNewKey(false);
  const request = client.createRequest(['CLIENT-1', 'CLIENT-2']).serializeBinary();
  const setup = server.createSetupMessage(0.000001, 2, ['SERVER-1'], psi.dataStructure.Raw).serializeBinary();
  const response = server.processRequest(psi.request.deserializeBinary(request)).serializeBinary();
  assert.equal(client.getIntersectionSize(psi.serverSetup.deserializeBinary(setup),
    psi.response.deserializeBinary(response)), 0);
  client.delete(); server.delete();
});
