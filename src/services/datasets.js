import { randomUUID } from 'node:crypto';

const TYPES = {
  supplier_banking: ['supplier_reference', 'supplier_name', 'current_bank_id', 'proposed_bank_id', 'status'],
  employee_payroll: ['employee_reference', 'employee_name', 'bank_id', 'status'],
};
const COMPARISON = {
  supplier_banking: ['proposed_bank_id'],
  employee_payroll: ['bank_id'],
};
const RULE = {
  supplier_banking: 'pending_change_with_proposed_bank_id',
  employee_payroll: 'active_with_bank_id',
};
const NORMALIZATIONS = ['identifier-v1', 'exact-v1'];

function cleanText(value, maximum, required = false) {
  if (typeof value !== 'string' || value.length > maximum || (required && !value.trim())) {
    throw new Error('Invalid dataset metadata.');
  }
  return value.trim();
}

function validateVersion(input, expectedType) {
  // Construct a new object field by field. Never persist the caller's object:
  // an extra `rows`, `bankId`, or secret property must not enter Forge KVS.
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Invalid dataset metadata.');
  const type = cleanText(input.type, 40, true);
  if ((!TYPES[type] && type !== 'generic_csv') || (expectedType && type !== expectedType)) throw new Error('Invalid dataset type.');
  if (input.normalizationVersion !== (type === 'generic_csv' ? 2 : 1) || input.commitmentAlgorithm !== 'HMAC-SHA-256') {
    throw new Error('Unsupported dataset commitment.');
  }
  if (!/^[a-f0-9]{64}$/i.test(input.commitment || '')) throw new Error('Invalid dataset commitment.');
  if (!Number.isSafeInteger(input.recordCount) || input.recordCount < 1 || input.recordCount > 1000000 ||
      !Number.isSafeInteger(input.selectedCount) || input.selectedCount < 0 || input.selectedCount > input.recordCount) {
    throw new Error('Invalid dataset counts.');
  }
  if (!input.schema || typeof input.schema !== 'object' || Array.isArray(input.schema)) throw new Error('Invalid dataset schema.');
  const fields = TYPES[type] || Object.keys(input.schema);
  if (type === 'generic_csv' && (fields.length < 1 || fields.length > 50 ||
      fields.some((field) => !/^[a-z][a-z0-9_]{0,49}$/.test(field)))) throw new Error('Invalid generic field names.');
  if (Object.keys(input.schema).some((field) => !fields.includes(field))) throw new Error('Invalid dataset schema.');
  const schema = Object.create(null);
  for (const field of fields) {
    const header = input.schema[field];
    if (type !== 'generic_csv' && header === undefined && (field === 'supplier_name' || field === 'employee_name')) continue;
    schema[field] = cleanText(header, 80, true);
  }
  if (new Set(Object.values(schema).map((header) => header.toLowerCase())).size !== Object.keys(schema).length) {
    throw new Error('Duplicate dataset mapping.');
  }
  if (type === 'generic_csv') {
    const comparisonFields = input.comparisonFields;
    const referenceField = input.referenceField || null;
    const recordFilter = input.recordFilter || null;
    if (!Array.isArray(comparisonFields) || comparisonFields.length !== 1 || !schema[comparisonFields[0]] ||
        (referenceField && !schema[referenceField]) || !NORMALIZATIONS.includes(input.normalization) ||
        (recordFilter && (!schema[recordFilter.field] || recordFilter.operator !== 'equals' ||
          !cleanText(recordFilter.value, 80, true)))) throw new Error('Invalid generic comparison settings.');
    return { type, schema, availableFields: Object.keys(schema), comparisonFields: [...comparisonFields],
      referenceField, normalization: input.normalization,
      recordFilter: recordFilter && { field: recordFilter.field, operator: 'equals', value: cleanText(recordFilter.value, 80, true) },
      selectionRule: 'configured_filter_v1', normalizationVersion: 2,
      recordCount: input.recordCount, selectedCount: input.selectedCount,
      commitmentAlgorithm: 'HMAC-SHA-256', commitment: input.commitment.toLowerCase() };
  }
  return {
    type, schema, availableFields: Object.keys(schema), comparisonFields: COMPARISON[type],
    selectionRule: RULE[type], normalizationVersion: 1, recordCount: input.recordCount,
    selectedCount: input.selectedCount, commitmentAlgorithm: 'HMAC-SHA-256',
    commitment: input.commitment.toLowerCase(),
  };
}

export function createDatasetService({ store, authorization, graph, createId = randomUUID, now = () => new Date().toISOString() }) {
  async function associatedTeam(accountId) {
    try {
      const result = await graph.userTeams(accountId);
      const teams = (result.relationship?.edges || []).map(({ node }) => node).filter(Boolean);
      // A single real membership is useful context. Multiple memberships
      // remain ambiguous; no team identity is ever an authorization grant.
      return teams.length === 1 ? { id: teams[0].id, displayName: teams[0].displayName } : null;
    } catch {
      return null;
    }
  }

  async function owned(accountId, id) {
    const record = await store.get(accountId, id);
    authorization.requireDatasetOwner(accountId, record);
    return record;
  }

  return {
    async register({ accountId, metadata }) {
      const version = validateVersion(metadata);
      const timestamp = now();
      const record = {
        id: createId(), ownerAccountId: accountId,
        name: cleanText(metadata.name, 100, true),
        description: cleanText(metadata.description || '', 300),
        type: version.type, team: await associatedTeam(accountId),
        status: 'active', createdAt: timestamp, updatedAt: timestamp,
        currentVersion: 1, versions: [{ ...version, version: 1, createdAt: timestamp }],
      };
      await store.set(record);
      return record;
    },
    async list({ accountId }) {
      const records = await store.list(accountId);
      return records.filter((record) => record.ownerAccountId === accountId)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    },
    async read({ accountId, id }) { return owned(accountId, id); },
    async inspectVersion({ accountId, id, version }) {
      // Request coordination needs only registered metadata. This method
      // deliberately performs the same owner check as the public read path.
      const record = await owned(accountId, id);
      if (record.status !== 'active') throw new Error('Archived datasets cannot be contributed.');
      const selected = record.versions.find((item) => item.version === version);
      if (!selected) throw new Error('Select a registered dataset version.');
      return { dataset: record, version: selected };
    },
    async newVersion({ accountId, id, metadata }) {
      const record = await owned(accountId, id);
      if (record.status !== 'active') throw new Error('Archived datasets cannot receive versions.');
      const version = validateVersion(metadata, record.type);
      const timestamp = now();
      // The array append preserves every registered snapshot's metadata and
      // commitment. A changed CSV always gets a new version number.
      const updated = { ...record, currentVersion: record.currentVersion + 1, updatedAt: timestamp,
        versions: [...record.versions, { ...version, version: record.currentVersion + 1, createdAt: timestamp }] };
      await store.set(updated);
      return updated;
    },
    async archive({ accountId, id }) {
      const record = await owned(accountId, id);
      if (record.status === 'archived') return record;
      const updated = { ...record, status: 'archived', updatedAt: now() };
      await store.set(updated);
      return updated;
    },
  };
}
