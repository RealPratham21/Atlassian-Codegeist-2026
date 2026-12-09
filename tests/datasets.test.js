import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createDatasetStore } from '../src/storage/dataset-store.js';
import { createDatasetService } from '../src/services/datasets.js';
import { createDatasetResolvers } from '../src/backend/datasets.js';
import { createAuthorizationService } from '../src/backend/authorization.js';
import { commitmentFor, newSecret, normalizeBank, parseTable, prepareDataset, suggestedMapping, toHex, verifySnapshot } from '../static/hello-world/src/dataset-utils.mjs';

const csvPath = (name) => new URL(`../datasets/${name}`, import.meta.url);
const prepareFile = async (name, type) => {
  const bytes = new Uint8Array(await readFile(csvPath(name)));
  const table = parseTable(new TextDecoder().decode(bytes));
  return { bytes, prepared: prepareDataset(table, type, suggestedMapping(table.headers, type)) };
};

test('synthetic datasets parse locally and select the intended comparison rows', async () => {
  const supplier = await prepareFile('supplier_banking_register.csv', 'supplier_banking');
  const employee = await prepareFile('employee_payroll_register.csv', 'employee_payroll');
  assert.equal(supplier.prepared.recordCount, 6);
  assert.equal(supplier.prepared.selectedCount, 1);
  assert.equal(employee.prepared.recordCount, 7);
  assert.equal(employee.prepared.selectedCount, 6);
  assert.equal(supplier.prepared.errorCount, 0);
  assert.equal(employee.prepared.errorCount, 0);
  assert.equal(normalizeBank('  000 123 '), '000123');
});

test('malformed rows, duplicate references and missing comparison values fail validation', () => {
  assert.throws(() => parseTable('id,status\nA,active,extra'), /wrong number|Malformed/);
  const table = parseTable('employee_id,bank_id,status\nE1,000123,active\nE1,,active');
  const result = prepareDataset(table, 'employee_payroll', suggestedMapping(table.headers, 'employee_payroll'));
  assert.equal(result.errorCount, 2);
  assert.match(result.errors.join(' '), /duplicate employee_reference/);
  assert.match(result.errors.join(' '), /missing bank_id/);
});

test('a valid register with no currently selected comparison rows remains registrable', () => {
  const table = parseTable('employee_id,bank_id,status\nE1,000123,inactive');
  const result = prepareDataset(table, 'employee_payroll', suggestedMapping(table.headers, 'employee_payroll'));
  assert.equal(result.errorCount, 0);
  assert.equal(result.selectedCount, 0);
  assert.equal(result.warningCount, 1);
});

test('owner-held HMAC verifies original bytes and rejects modified snapshots or keys', async () => {
  const { bytes, prepared } = await prepareFile('supplier_banking_register.csv', 'supplier_banking');
  const secret = newSecret();
  const commitment = await commitmentFor(bytes, 'supplier_banking', prepared.schema, secret);
  const version = { type: 'supplier_banking', schema: prepared.schema, commitment };
  const recovery = { format: 'PrivateMatchRecoveryV1', type: version.type, schema: version.schema, commitment, secret: toHex(secret) };
  assert.equal(await verifySnapshot(bytes, version, recovery), true);
  // Forge's JSON serialization can reorder object keys. The mapping content
  // still matches and must verify against the original HMAC commitment.
  const reorderedSchema = Object.fromEntries(Object.entries(prepared.schema).sort(([a], [b]) => a.localeCompare(b)));
  assert.equal(await verifySnapshot(bytes, { ...version, schema: reorderedSchema }, recovery), true);
  const altered = new Uint8Array(bytes); altered[altered.length - 2] ^= 1;
  assert.equal(await verifySnapshot(altered, version, recovery), false);
  assert.equal(await verifySnapshot(bytes, version, { ...recovery, secret: toHex(newSecret()) }), false);
});

test('dataset resolver uses trusted actor; owner versions are immutable; outsiders cannot read or archive', async () => {
  const values = new Map();
  const kvs = {
    get: async (key) => values.get(key), set: async (key, value) => values.set(key, value),
    query: () => {
      const query = { prefix: '', where(_field, condition) { this.prefix = condition.values[0]; return this; },
        limit() { return this; }, cursor() { return this; },
        async getMany() { return { results: [...values].filter(([key]) => key.startsWith(this.prefix)).map(([key, value]) => ({ key, value })) }; } };
      return query;
    },
  };
  const store = createDatasetStore({ kvs });
  const authorization = createAuthorizationService({ jira: { getIssue: async () => ({}) } });
  const service = createDatasetService({ store, authorization, graph: { userTeams: async () => { throw new Error('Unavailable'); } },
    createId: () => '11111111-1111-4111-8111-111111111111', now: () => '2026-12-08T00:00:00.000Z' });
  const resolver = createDatasetResolvers({ datasets: service });
  const metadata = { name: 'Supplier register', description: 'Synthetic', type: 'supplier_banking',
    schema: { supplier_reference: 'vendor_id', current_bank_id: 'current_bank_id', proposed_bank_id: 'proposed_bank_id', status: 'status' },
    recordCount: 6, selectedCount: 1, normalizationVersion: 1, commitmentAlgorithm: 'HMAC-SHA-256', commitment: 'a'.repeat(64),
    rows: [{ proposed_bank_id: 'PRIVATE' }], secret: 'PRIVATE' };
  const actor = (accountId, payload = {}) => ({ context: { accountId }, payload: { accountId: 'attacker', ...payload } });
  const created = await resolver.datasetRegister(actor('daniel', { metadata }));
  assert.equal(created.ownerAccountId, 'daniel');
  assert.equal(created.team, null);
  assert.equal(JSON.stringify(created).includes('PRIVATE'), false);
  const id = created.id;
  assert.equal((await resolver.datasetList(actor('daniel'))).length, 1);
  assert.equal((await resolver.datasetList(actor('emma'))).length, 0);
  await assert.rejects(resolver.datasetRead(actor('emma', { id })), /unavailable/);
  await assert.rejects(resolver.datasetArchive(actor('emma', { id })), /unavailable/);
  await assert.rejects(resolver.datasetNewVersion(actor('emma', { id, metadata })), /unavailable/);
  const updated = await resolver.datasetNewVersion(actor('daniel', { id, metadata: { ...metadata, commitment: 'b'.repeat(64) } }));
  assert.equal(updated.currentVersion, 2);
  assert.equal(updated.versions[0].commitment, 'a'.repeat(64));
  assert.equal(updated.versions[1].commitment, 'b'.repeat(64));
  assert.equal((await resolver.datasetArchive(actor('daniel', { id }))).status, 'archived');
  await assert.rejects(resolver.datasetNewVersion(actor('daniel', { id, metadata })), /Archived/);
});
