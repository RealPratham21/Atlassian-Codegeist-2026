import { events, invoke } from '@forge/bridge';
import { commitmentFor, genericSchema, newSecret, parseTable, prepareDataset, suggestedMapping, toHex, TYPES, verifySnapshot } from './dataset-utils.mjs';
import { hasSnapshot, saveSnapshot, unlockVault, vaultUnlocked } from './vault.mjs';
import './style.css';

// CSV bytes and the HMAC key exist only in this Frame's memory or in files the
// owner downloads. Every invoke below sends a deliberately constructed metadata
// object, never the local table, selected rows, original file, or recovery key.
const state = { datasets: [], target: null, table: null, bytes: null, prepared: null, recovery: null, downloaded: false, accountId: null };
const $ = (id) => document.getElementById(id);
const show = (id, visible) => { $(id).hidden = !visible; };
const node = (tag, value, className) => {
  const result = document.createElement(tag); result.textContent = value;
  if (className) result.className = className;
  return result;
};
const badge = (label, tone) => node('span', label, `status-pill ${tone}`);
const report = (value, error = false) => {
  $('message').textContent = value; $('message').className = error ? 'error' : '';
  show('message', Boolean(value));
};
const reportVerification = (value, error = false) => {
  // Keep the result next to the button. The general status box is above the
  // dataset list and can be several screens away from this verification form.
  $('verify-result').textContent = value;
  $('verify-result').className = error ? 'error' : '';
  show('verify-result', Boolean(value));
};
const failure = (error) => error?.message || 'Operation failed. Please retry.';

function downloadRecovery(bundle, filename) {
  // A Blob URL is browser-local; no upload endpoint participates in this step.
  const url = URL.createObjectURL(new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' }));
  const link = document.createElement('a'); link.href = url; link.download = filename; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function refreshList() {
  report('Loading your datasets…');
  try {
    state.datasets = await invoke('datasetList');
    const list = $('dataset-list'); list.replaceChildren();
    if (!state.datasets.length) list.append(node('p', 'No datasets registered for your account.'));
    for (const dataset of state.datasets) {
      const card = node('section', '', 'card dataset-card');
      const heading = node('div', '', 'dataset-heading');
      heading.append(node('h3', dataset.name), badge(dataset.status === 'active' ? 'Active' : 'Archived',
        dataset.status === 'active' ? 'ready' : 'muted'));
      card.append(heading);
      const available = await hasSnapshot(state.accountId, dataset.id, dataset.currentVersion);
      const meta = node('div', '', 'dataset-meta');
      meta.append(node('span', TYPES[dataset.type]?.label || dataset.type),
        node('span', `Version ${dataset.currentVersion}`));
      card.append(meta);
      card.append(badge(available ? 'Snapshot ready in this browser' : 'Restore snapshot before use',
        available ? 'ready' : 'caution'));
      const button = node('button', 'Manage dataset'); button.type = 'button';
      button.onclick = () => details(dataset.id); card.append(button); list.append(card);
    }
    report('');
  } catch (error) { report(failure(error), true); }
}

async function details(id) {
  try {
    const dataset = await invoke('datasetRead', { id });
    state.target = dataset;
    const area = $('details'); area.replaceChildren();
    const heading = node('div', '', 'dataset-heading');
    heading.append(node('h3', dataset.name), badge(dataset.status === 'active' ? 'Active' : 'Archived',
      dataset.status === 'active' ? 'ready' : 'muted'));
    area.append(heading);
    if (dataset.description) area.append(node('p', dataset.description));
    for (const version of dataset.versions) {
      const card = node('section', '', 'card version-card');
      const versionHeading = node('div', '', 'dataset-heading');
      versionHeading.append(node('h4', `Version ${version.version}`),
        node('span', new Date(version.createdAt).toLocaleString(), 'subtle'));
      card.append(versionHeading);
      const meta = node('div', '', 'dataset-meta');
      meta.append(node('span', `${version.recordCount} rows`),
        node('span', `${version.selectedCount} selected`),
        node('span', `Compare: ${version.comparisonFields.join(', ')}`));
      card.append(meta);
      const available = await hasSnapshot(state.accountId, dataset.id, version.version);
      card.append(badge(available ? 'Available locally' : 'Restore to use', available ? 'ready' : 'caution'));
      const technical = document.createElement('details');
      technical.append(node('summary', 'Technical version details'));
      technical.append(node('p', `Selection: ${version.selectionRule}`));
      technical.append(node('p', `Mapped fields: ${Object.entries(version.schema).map(([field, header]) => `${field} → ${header}`).join(', ')}`));
      technical.append(node('p', `Integrity commitment: ${version.commitment.slice(0, 12)}…`));
      card.append(technical);
      area.append(card);
    }
    $('verify-version').replaceChildren(...dataset.versions.map((version) => {
      const option = node('option', `Version ${version.version}`); option.value = version.version; return option;
    }));
    $('verify-version').value = String(dataset.currentVersion);
    reportVerification('');
    show('detail-panel', true); show('restore-panel', false);
    show('new-version', dataset.status === 'active'); show('archive', dataset.status === 'active');
    report('');
  } catch (error) { report(failure(error), true); }
}

function begin(dataset = null) {
  state.target = dataset; state.table = null; state.bytes = null; state.prepared = null; state.recovery = null; state.downloaded = false;
  $('register-form').reset(); $('name').value = dataset?.name || ''; $('description').value = dataset?.description || '';
  $('type').value = dataset?.type || 'supplier_banking'; $('type').disabled = Boolean(dataset);
  $('form-heading').textContent = dataset ? `Register version ${dataset.currentVersion + 1} of ${dataset.name}` : 'Register dataset';
  $('save').textContent = dataset ? 'Register new version' : 'Register dataset metadata'; $('save').disabled = true;
  show('mapping-panel', false); show('generic-options', false); show('validation-panel', false); show('register-panel', true);
  $('register-panel').scrollIntoView({ behavior: 'smooth' });
}

async function readCsv(file) {
  if (!file || file.size > 10_000_000) throw new Error('Select a CSV file of at most 10 MB.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  return { bytes, table: parseTable(text) };
}

function renderMapping() {
  const type = $('type').value;
  const area = $('mapping'); area.replaceChildren();
  show('generic-options', type === 'generic_csv');
  if (type === 'generic_csv') {
    const schema = genericSchema(state.table.headers);
    state.genericSchema = schema;
    area.append(node('p', `Detected fields: ${Object.entries(schema).map(([field, header]) => `${field} → ${header}`).join(', ')}`));
    for (const id of ['generic-comparison', 'generic-reference', 'generic-filter-field']) {
      const select = $(id); select.replaceChildren();
      if (id !== 'generic-comparison') { const option = node('option', 'None'); option.value = ''; select.append(option); }
      for (const [field, header] of Object.entries(schema)) { const option = node('option', header); option.value = field; select.append(option); }
    }
    show('mapping-panel', true);
    return;
  }
  const suggested = suggestedMapping(state.table.headers, type);
  for (const field of TYPES[type].fields) {
    const label = node('label', `${field}${TYPES[type].optional.includes(field) ? ' (optional)' : ''}`);
    const select = document.createElement('select'); select.dataset.field = field;
    select.append(node('option', 'Choose column')); select.firstChild.value = '';
    for (const header of state.table.headers) { const option = node('option', header); option.value = header; select.append(option); }
    select.value = suggested[field]; label.append(select); area.append(label);
  }
  show('mapping-panel', true);
}

async function prepare() {
  try {
    const generic = $('type').value === 'generic_csv';
    const mapping = generic ? state.genericSchema : Object.fromEntries([...document.querySelectorAll('#mapping select')].map((select) => [select.dataset.field, select.value]));
    const filterField = $('generic-filter-field').value;
    const options = generic ? { comparisonFields: [$('generic-comparison').value], referenceField: $('generic-reference').value || null,
      normalization: $('generic-normalization').value,
      recordFilter: filterField ? { field: filterField, operator: 'equals', value: $('generic-filter-value').value.trim() } : null } : {};
    const result = prepareDataset(state.table, $('type').value, mapping, options);
    state.prepared = result;
    const validation = $('validation'); validation.replaceChildren();
    validation.append(node('p', `${result.recordCount} rows · ${result.selectedCount} selected · ${result.errorCount} errors · ${result.warningCount} warnings.`));
    for (const item of result.errors) validation.append(node('p', item, 'error-text'));
    for (const item of result.warnings) validation.append(node('p', item));
    const preview = $('preview'); preview.replaceChildren();
    for (const row of result.selected.slice(0, 5)) preview.append(node('li', `•••${row.reference.slice(-3)} · ••••${row.bank.slice(-2)} · ${row.status}`));
    show('validation-panel', true);
    if (result.errorCount) { $('save').disabled = true; report('Fix CSV errors before registration.', true); return; }
    const secret = newSecret();
    const commitment = await commitmentFor(state.bytes, $('type').value, result.schema, secret, result);
    state.recovery = { format: generic ? 'PrivateMatchRecoveryV2' : 'PrivateMatchRecoveryV1', datasetId: state.target?.id || null,
      version: state.target ? state.target.currentVersion + 1 : 1, type: $('type').value,
      schema: result.schema, commitment, secret: toHex(secret),
      ...(generic ? { comparisonFields: result.comparisonFields, referenceField: result.referenceField,
        normalization: result.normalization, recordFilter: result.recordFilter } : {}) };
    state.downloaded = false; $('save').disabled = true;
    report('Validation passed. Download and keep the private recovery file before registering.');
  } catch (error) { state.prepared = null; $('save').disabled = true; report(failure(error), true); }
}

async function save(event) {
  event.preventDefault();
  if (!state.downloaded || !state.recovery || state.prepared?.errorCount) return;
  if (!vaultUnlocked(state.accountId)) {
    report('Unlock the encrypted local vault before registering this snapshot.', true);
    return;
  }
  const metadata = { name: $('name').value.trim(), description: $('description').value.trim(), type: $('type').value,
    schema: state.prepared.schema, recordCount: state.prepared.recordCount, selectedCount: state.prepared.selectedCount,
    normalizationVersion: $('type').value === 'generic_csv' ? 2 : 1,
    commitmentAlgorithm: 'HMAC-SHA-256', commitment: state.recovery.commitment,
    ...($('type').value === 'generic_csv' ? { comparisonFields: state.prepared.comparisonFields,
      referenceField: state.prepared.referenceField, normalization: state.prepared.normalization,
      recordFilter: state.prepared.recordFilter } : {}) };
  $('save').disabled = true;
  let registered = null;
  try {
    const result = state.target
      ? await invoke('datasetNewVersion', { id: state.target.id, metadata })
      : await invoke('datasetRegister', { metadata });
    registered = result;
    state.recovery.datasetId = result.id; state.recovery.version = result.currentVersion;
    downloadRecovery(state.recovery, `private-match-${result.id}-v${result.currentVersion}-recovery.json`);
    await saveSnapshot(state.accountId, result.id, result.currentVersion, state.bytes, state.recovery);
    show('register-panel', false); await refreshList(); await details(result.id);
    await events.emit('private-match-dataset-changed').catch(() => {});
    report(`Registered version ${result.currentVersion} and saved it in the encrypted local vault. Keep the recovery file and original CSV privately.`);
  } catch (error) {
    if (registered) {
      show('register-panel', false); await refreshList(); await details(registered.id);
      await events.emit('private-match-dataset-changed').catch(() => {});
      report(`Version ${registered.currentVersion} was registered, but its local vault copy failed: ${failure(error)}. Verify the downloaded recovery file and CSV in Dataset details to restore it.`, true);
    } else { $('save').disabled = false; report(failure(error), true); }
  }
}

async function verify() {
  if (!state.target) { reportVerification('Open a dataset before verifying a snapshot.', true); return; }
  const version = state.target.versions.find((item) => item.version === Number($('verify-version').value));
  const button = $('verify');
  button.disabled = true;
  reportVerification('Checking the selected files locally…');
  try {
    if (!version) throw new Error('Select a registered version.');
    const recoveryFile = $('verify-recovery').files[0];
    if (!$('verify-csv').files[0] || !recoveryFile) throw new Error('Select the original CSV and private recovery JSON.');
    const { bytes, table } = await readCsv($('verify-csv').files[0]);
    const prepared = prepareDataset(table, version.type, version.schema, version);
    if (prepared.errorCount || prepared.recordCount !== version.recordCount || prepared.selectedCount !== version.selectedCount) {
      throw new Error('The selected CSV does not match this registered version.');
    }
    const recovery = JSON.parse(await recoveryFile.text());
    if (recovery.datasetId && recovery.datasetId !== state.target.id) throw new Error('Recovery file belongs to a different dataset.');
    if (recovery.version !== version.version || !(await verifySnapshot(bytes, version, recovery))) {
      throw new Error('Snapshot verification failed. The CSV or recovery file differs from this version.');
    }
    if (vaultUnlocked(state.accountId)) {
      await saveSnapshot(state.accountId, state.target.id, version.version, bytes, { ...recovery, datasetId: state.target.id });
      await refreshList();
      window.dispatchEvent(new Event('private-match-snapshot-restored'));
      await events.emit('private-match-dataset-changed').catch(() => {});
    }
    reportVerification(`Verified: the CSV and recovery file match registered version ${version.version}.${vaultUnlocked(state.accountId) ? ' Saved to this browser’s encrypted vault.' : ' Unlock the vault and verify again to save it for computation.'}`);
  } catch (error) { reportVerification(failure(error), true); }
  finally { button.disabled = false; }
}

async function archive() {
  if (!state.target || !window.confirm('Archive this dataset? Its versions remain visible to you.')) return;
  try {
    const record = await invoke('datasetArchive', { id: state.target.id });
    await refreshList(); await details(record.id); report('Dataset archived.');
    await events.emit('private-match-dataset-changed').catch(() => {});
  } catch (error) { report(failure(error), true); }
}

$('register').onclick = () => begin();
$('cancel').onclick = () => show('register-panel', false);
$('new-version').onclick = () => begin(state.target);
$('archive').onclick = archive;
$('register-form').onsubmit = save;
$('file').onchange = async (event) => {
  state.prepared = null; state.recovery = null; $('save').disabled = true; show('validation-panel', false);
  try {
    const result = await readCsv(event.target.files[0]); state.bytes = result.bytes; state.table = result.table;
    renderMapping(); report(`${result.table.rows.length} CSV rows read locally. Map columns and validate.`);
  } catch (error) { state.table = null; state.bytes = null; show('mapping-panel', false); report(failure(error), true); }
};
$('type').onchange = () => { state.prepared = null; state.recovery = null; $('save').disabled = true; if (state.table) renderMapping(); show('validation-panel', false); };
$('mapping').onchange = () => { state.prepared = null; state.recovery = null; $('save').disabled = true; show('validation-panel', false); };
$('generic-options').onchange = () => { state.prepared = null; state.recovery = null; $('save').disabled = true; show('validation-panel', false); };
$('prepare').onclick = prepare;
$('download-recovery').onclick = () => {
  if (!state.recovery) return;
  downloadRecovery(state.recovery, `private-match-unsaved-v${state.recovery.version}-recovery.json`);
  state.downloaded = true; $('save').disabled = false; report('Recovery download started. Store it privately, then register metadata.');
};
$('verify').onclick = verify;
$('restore-toggle').onclick = () => show('restore-panel', $('restore-panel').hidden);
$('verify-version').onchange = () => reportVerification('');
$('verify-csv').onchange = () => reportVerification('');
$('verify-recovery').onchange = () => reportVerification('');
async function initializeVault() {
  try {
    state.accountId = (await invoke('executionIdentity')).accountId;
  } catch (error) { $('vault-status').textContent = failure(error); }
}
$('vault-unlock').onclick = async () => {
  try {
    if (!state.accountId) throw new Error('Account identity is unavailable.');
    await unlockVault(state.accountId, $('vault-passphrase').value);
    $('vault-passphrase').value = '';
    $('vault-status').textContent = 'Vault unlocked for this account and browser session.';
    window.dispatchEvent(new Event('private-match-vault-unlocked'));
    await refreshList();
  } catch (error) { $('vault-status').textContent = failure(error); }
};
initializeVault().then(refreshList);
