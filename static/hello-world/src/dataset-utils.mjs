import Papa from 'papaparse';

// These semantic names are shared with the backend registry. The source CSV
// headers are configurable, but only these names become registry metadata.
export const TYPES = {
  generic_csv: {
    label: 'Generic CSV dataset', fields: [], optional: [], defaults: {},
    comparison: null, rule: 'configured_filter_v1',
  },
  supplier_banking: {
    label: 'Supplier banking register',
    fields: ['supplier_reference', 'supplier_name', 'current_bank_id', 'proposed_bank_id', 'status'],
    optional: ['supplier_name'],
    defaults: { supplier_reference: 'vendor_id', supplier_name: 'vendor_name', current_bank_id: 'current_bank_id', proposed_bank_id: 'proposed_bank_id', status: 'status' },
    comparison: 'proposed_bank_id',
    rule: 'pending_change_with_proposed_bank_id',
  },
  employee_payroll: {
    label: 'Employee payroll banking register',
    fields: ['employee_reference', 'employee_name', 'bank_id', 'status'],
    optional: ['employee_name'],
    defaults: { employee_reference: 'employee_id', employee_name: 'employee_name', bank_id: 'bank_id', status: 'status' },
    comparison: 'bank_id',
    rule: 'active_with_bank_id',
  },
};

export function genericSchema(headers) {
  const used = new Set();
  return Object.fromEntries(headers.map((header, index) => {
    let field = header.normalize('NFKC').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 50);
    if (!/^[a-z]/.test(field) || used.has(field)) field = `field_${index + 1}`;
    used.add(field);
    return [field, header];
  }));
}

export function parseTable(text) {
  if (typeof text !== 'string' || text.length > 10_000_000) throw new Error('CSV must be UTF-8 and at most 10 MB.');
  const parsed = Papa.parse(text, { skipEmptyLines: 'greedy', dynamicTyping: false });
  if (parsed.errors.length) throw new Error(`Malformed CSV near row ${parsed.errors[0].row + 1}.`);
  if (parsed.data.length < 2 || parsed.data.length > 100_001) throw new Error('CSV needs 1 to 100,000 data rows.');
  const headers = parsed.data[0].map((header, index) => (index ? header : header.replace(/^\uFEFF/, '')).trim());
  if (headers.some((header) => !header || header.length > 80) || new Set(headers.map((header) => header.toLowerCase())).size !== headers.length) {
    throw new Error('CSV headers must be present and unique.');
  }
  const rows = parsed.data.slice(1);
  const malformed = rows.findIndex((row) => row.length !== headers.length);
  if (malformed !== -1) throw new Error(`Row ${malformed + 2} has the wrong number of columns.`);
  return { headers, rows };
}

export function suggestedMapping(headers, type) {
  const definition = TYPES[type];
  if (!definition) throw new Error('Unsupported dataset type.');
  return Object.fromEntries(definition.fields.map((field) => [field,
    headers.find((header) => header.toLowerCase() === definition.defaults[field]?.toLowerCase()) || '']));
}

const reference = (value) => value.normalize('NFKC').trim().toUpperCase();
export const normalizeBank = (value) => value.normalize('NFKC').replace(/\s+/g, '').toUpperCase();
const status = (value) => value.normalize('NFKC').trim().toLowerCase().replace(/[\s-]+/g, '_');

export function prepareDataset(table, type, mapping, options = {}) {
  const definition = TYPES[type];
  if (!definition || !table?.headers || !Array.isArray(table.rows)) throw new Error('Invalid CSV or dataset type.');
  if (type === 'generic_csv') {
    const schema = Object.fromEntries(Object.entries(mapping || {}));
    if (!Object.keys(schema).length || Object.entries(schema).some(([field, header]) =>
      !/^[a-z][a-z0-9_]{0,49}$/.test(field) || !table.headers.includes(header))) throw new Error('Invalid generic column mapping.');
    const field = options.comparisonFields?.[0];
    const referenceField = options.referenceField || null;
    const filter = options.recordFilter || null;
    if (!schema[field] || (referenceField && !schema[referenceField]) ||
        !['identifier-v1', 'exact-v1'].includes(options.normalization) ||
        (filter && (!schema[filter.field] || filter.operator !== 'equals' || !String(filter.value || '').trim()))) {
      throw new Error('Choose a comparison field, normalization and valid record filter.');
    }
    const errors = []; const warnings = []; const selected = []; const seen = new Set();
    for (let index = 0; index < table.rows.length; index++) {
      const source = table.rows[index];
      const cell = (semantic) => String(source[table.headers.indexOf(schema[semantic])] ?? '');
      const ref = referenceField ? reference(cell(referenceField)) : `row-${index + 2}`;
      if (referenceField && !ref) errors.push(`Row ${index + 2}: missing reference.`);
      if (referenceField && seen.has(ref)) errors.push(`Row ${index + 2}: duplicate reference.`);
      seen.add(ref);
      const included = !filter || cell(filter.field).normalize('NFKC').trim().toLowerCase() === String(filter.value).normalize('NFKC').trim().toLowerCase();
      if (!included) continue;
      const value = options.normalization === 'identifier-v1' ? normalizeBank(cell(field)) : cell(field).normalize('NFKC').trim();
      if (!value) errors.push(`Row ${index + 2}: missing comparison value.`);
      else selected.push({ reference: ref, bank: value, status: filter ? 'filtered' : 'included' });
    }
    if (!selected.length) warnings.push('No rows currently satisfy the configured filter.');
    return { schema, recordCount: table.rows.length, selectedCount: selected.length, selected,
      errors: errors.slice(0, 30), errorCount: errors.length, warnings, warningCount: warnings.length,
      selectionRule: definition.rule, comparisonFields: [field], referenceField,
      normalization: options.normalization, recordFilter: filter && { field: filter.field, operator: 'equals', value: String(filter.value).trim() } };
  }
  const schema = {};
  for (const field of definition.fields) {
    const header = mapping[field];
    if (!header && definition.optional.includes(field)) continue;
    if (!table.headers.includes(header)) throw new Error(`Map the ${field} column.`);
    schema[field] = header;
  }
  if (new Set(Object.values(schema)).size !== Object.keys(schema).length) throw new Error('Each field needs a different CSV column.');

  const errors = [];
  const warnings = [];
  const seenReferences = new Set();
  const seenBanks = new Set();
  const selected = [];
  const idField = type === 'supplier_banking' ? 'supplier_reference' : 'employee_reference';
  for (let index = 0; index < table.rows.length; index++) {
    const source = table.rows[index];
    const cell = (field) => schema[field] ? String(source[table.headers.indexOf(schema[field])] ?? '') : '';
    const row = Object.fromEntries(Object.keys(schema).map((field) => [field, cell(field)]));
    row[idField] = reference(row[idField]);
    row.status = status(row.status);
    if (!row[idField]) errors.push(`Row ${index + 2}: missing ${idField}.`);
    if (seenReferences.has(row[idField])) errors.push(`Row ${index + 2}: duplicate ${idField}.`);
    seenReferences.add(row[idField]);
    if (!row.status) errors.push(`Row ${index + 2}: missing status.`);
    if (type === 'supplier_banking' && !normalizeBank(row.current_bank_id)) errors.push(`Row ${index + 2}: missing current_bank_id.`);
    const relevant = type === 'supplier_banking' ? row.status === 'pending_change' : row.status === 'active';
    const bank = normalizeBank(row[definition.comparison]);
    if (relevant && !bank) errors.push(`Row ${index + 2}: missing ${definition.comparison}.`);
    if (relevant && bank) {
      if (seenBanks.has(bank)) warnings.push(`Row ${index + 2}: repeated comparison identifier.`);
      seenBanks.add(bank);
      selected.push({ reference: row[idField], bank, status: row.status });
    }
  }
  if (!selected.length) warnings.push('No rows currently satisfy the comparison selection rule.');
  return { schema, recordCount: table.rows.length, selectedCount: selected.length,
    selected, errors: errors.slice(0, 30), errorCount: errors.length,
    warnings: warnings.slice(0, 30), warningCount: warnings.length,
    selectionRule: definition.rule };
}

export const toHex = (bytes) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
export function fromHex(hex) {
  if (typeof hex !== 'string' || !/^(?:[0-9a-f]{2})+$/i.test(hex)) throw new Error('Invalid recovery key.');
  return Uint8Array.from(hex.match(/../g), (pair) => parseInt(pair, 16));
}

function orderedSchemaFor(type, schema) {
  const fields = type === 'generic_csv' ? Object.keys(schema || {}).sort() : TYPES[type]?.fields;
  if (!fields || !schema || typeof schema !== 'object' || Array.isArray(schema) ||
      Object.keys(schema).some((field) => !fields.includes(field) || typeof schema[field] !== 'string')) return null;
  // JSON object property order is not a reliable part of the Forge storage
  // contract. Use semantic field order for both HMAC input and comparison.
  return fields.filter((field) => schema[field]).map((field) => [field, schema[field]]);
}

function genericOptionsFor(options) {
  const field = options?.comparisonFields?.[0];
  const filter = options?.recordFilter;
  if (!field || !['identifier-v1', 'exact-v1'].includes(options.normalization)) return null;
  return [field, options.referenceField || null, options.normalization,
    filter ? [filter.field, filter.operator, filter.value] : null];
}

export async function commitmentFor(fileBytes, type, schema, secret, options = {}) {
  const orderedSchema = orderedSchemaFor(type, schema);
  const genericOptions = type === 'generic_csv' ? genericOptionsFor(options) : null;
  if (!orderedSchema || !(fileBytes instanceof Uint8Array) || !(secret instanceof Uint8Array) || secret.length !== 32) {
    throw new Error('Invalid commitment input.');
  }
  if (type === 'generic_csv' && !genericOptions) throw new Error('Invalid generic commitment settings.');
  // The prefix binds the exact file bytes to the type and field mapping.
  // UTF-8 JSON property order is fixed by the semantic field list.
  const prefixValue = type === 'generic_csv'
    ? ['PrivateMatchDatasetV2', type, orderedSchema, genericOptions]
    : ['PrivateMatchDatasetV1', type, orderedSchema];
  const prefix = new TextEncoder().encode(JSON.stringify(prefixValue) + '\n');
  const input = new Uint8Array(prefix.length + fileBytes.length);
  input.set(prefix);
  input.set(fileBytes, prefix.length);
  const key = await crypto.subtle.importKey('raw', secret, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return toHex(new Uint8Array(await crypto.subtle.sign('HMAC', key, input)));
}

export function newSecret() { return crypto.getRandomValues(new Uint8Array(32)); }

export async function verifySnapshot(fileBytes, version, recovery) {
  if (!version || !recovery) return false;
  const registeredSchema = orderedSchemaFor(version?.type, version?.schema);
  const recoveredSchema = orderedSchemaFor(recovery?.type, recovery?.schema);
  const generic = version.type === 'generic_csv';
  if (recovery?.format !== (generic ? 'PrivateMatchRecoveryV2' : 'PrivateMatchRecoveryV1') ||
      recovery.commitment !== version.commitment ||
      recovery.type !== version.type || !registeredSchema || !recoveredSchema ||
      JSON.stringify(recoveredSchema) !== JSON.stringify(registeredSchema)) return false;
  if (generic && JSON.stringify(genericOptionsFor(recovery)) !== JSON.stringify(genericOptionsFor(version))) return false;
  const secret = fromHex(recovery.secret);
  if (secret.length !== 32) return false;
  const actual = await commitmentFor(fileBytes, version.type, version.schema, secret, version);
  return actual === version.commitment;
}

export async function executionSelection(fileBytes, version, recovery, contribution) {
  // A selected collaboration is bound to one exact registered version. Verify
  // the HMAC over the original bytes before reading any comparison values.
  if (recovery.datasetId !== contribution.datasetId || recovery.version !== contribution.version ||
      contribution.commitment !== version.commitment || contribution.normalization !== (version.normalization || 'identifier-v1') ||
      !(await verifySnapshot(fileBytes, version, recovery))) {
    throw new Error('This local snapshot does not match the approved dataset version.');
  }
  const csv = new TextDecoder('utf-8', { fatal: true }).decode(fileBytes);
  const table = parseTable(csv);
  const prepared = prepareDataset(table, version.type, version.schema, version);
  if (prepared.errorCount || prepared.recordCount !== version.recordCount || prepared.selectedCount !== version.selectedCount ||
      !version.comparisonFields.includes(contribution.comparisonField)) {
    throw new Error('The registered selection or comparison field has changed.');
  }
  const normalized = (value) => contribution.normalization === 'identifier-v1'
    ? normalizeBank(value) : value.normalize('NFKC').trim();
  const matches = (row, filter) => !filter || (filter.operator === 'equals' &&
    String(row[filter.field] || '').normalize('NFKC').trim().toLowerCase() ===
    String(filter.value).normalize('NFKC').trim().toLowerCase());
  const referencesByValue = new Map();
  for (const [index, cells] of table.rows.entries()) {
    const row = Object.fromEntries(Object.entries(version.schema).map(([field, header]) =>
      [field, String(cells[table.headers.indexOf(header)] || '')]));
    const base = version.type === 'supplier_banking'
      ? row.status.normalize('NFKC').trim().toLowerCase().replace(/[\s-]+/g, '_') === 'pending_change'
      : version.type === 'employee_payroll'
        ? row.status.normalize('NFKC').trim().toLowerCase().replace(/[\s-]+/g, '_') === 'active'
        : matches(row, version.recordFilter);
    if (!base || !matches(row, contribution.recordFilter)) continue;
    const value = normalized(row[contribution.comparisonField]);
    if (value) {
      // The PSI input is a deduplicated, sorted set. Keep a local index from
      // that exact ordering to all selected row references; it never leaves
      // this browser unless a matched-reference scope was approved.
      const referenceField = version.referenceField || (version.type === 'supplier_banking'
        ? 'supplier_reference' : version.type === 'employee_payroll' ? 'employee_reference' : null);
      const reference = referenceField ? String(row[referenceField] || '').normalize('NFKC').trim().toUpperCase()
        : `row-${index + 2}`;
      const refs = referencesByValue.get(value) || [];
      refs.push(reference);
      referencesByValue.set(value, refs);
    }
  }
  if (referencesByValue.size < 1 || referencesByValue.size > 1000) throw new Error('The selected comparison must contain 1 to 1,000 distinct values.');
  const values = [...referencesByValue.keys()].sort();
  return { values, referencesByValue };
}

export async function executionValues(fileBytes, version, recovery, contribution) {
  return (await executionSelection(fileBytes, version, recovery, contribution)).values;
}
