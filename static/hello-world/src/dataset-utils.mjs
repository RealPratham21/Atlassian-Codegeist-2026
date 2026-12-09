import Papa from 'papaparse';

// These semantic names are shared with the backend registry. The source CSV
// headers are configurable, but only these names become registry metadata.
export const TYPES = {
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

export function prepareDataset(table, type, mapping) {
  const definition = TYPES[type];
  if (!definition || !table?.headers || !Array.isArray(table.rows)) throw new Error('Invalid CSV or dataset type.');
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
  const fields = TYPES[type]?.fields;
  if (!fields || !schema || typeof schema !== 'object' || Array.isArray(schema) ||
      Object.keys(schema).some((field) => !fields.includes(field) || typeof schema[field] !== 'string')) return null;
  // JSON object property order is not a reliable part of the Forge storage
  // contract. Use semantic field order for both HMAC input and comparison.
  return fields.filter((field) => schema[field]).map((field) => [field, schema[field]]);
}

export async function commitmentFor(fileBytes, type, schema, secret) {
  const orderedSchema = orderedSchemaFor(type, schema);
  if (!orderedSchema || !(fileBytes instanceof Uint8Array) || !(secret instanceof Uint8Array) || secret.length !== 32) {
    throw new Error('Invalid commitment input.');
  }
  // The prefix binds the exact file bytes to the type and field mapping.
  // UTF-8 JSON property order is fixed by the semantic field list.
  const prefix = new TextEncoder().encode(JSON.stringify(['PrivateMatchDatasetV1', type, orderedSchema]) + '\n');
  const input = new Uint8Array(prefix.length + fileBytes.length);
  input.set(prefix);
  input.set(fileBytes, prefix.length);
  const key = await crypto.subtle.importKey('raw', secret, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return toHex(new Uint8Array(await crypto.subtle.sign('HMAC', key, input)));
}

export function newSecret() { return crypto.getRandomValues(new Uint8Array(32)); }

export async function verifySnapshot(fileBytes, version, recovery) {
  const registeredSchema = orderedSchemaFor(version?.type, version?.schema);
  const recoveredSchema = orderedSchemaFor(recovery?.type, recovery?.schema);
  if (recovery?.format !== 'PrivateMatchRecoveryV1' || recovery.commitment !== version.commitment ||
      recovery.type !== version.type || !registeredSchema || !recoveredSchema ||
      JSON.stringify(recoveredSchema) !== JSON.stringify(registeredSchema)) return false;
  const secret = fromHex(recovery.secret);
  if (secret.length !== 32) return false;
  const actual = await commitmentFor(fileBytes, version.type, version.schema, secret);
  return actual === version.commitment;
}
