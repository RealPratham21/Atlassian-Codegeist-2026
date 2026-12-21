import { events, invoke } from '@forge/bridge';
import { commitmentFor, genericSchema, newSecret, parseTable, prepareDataset, suggestedMapping, toHex, TYPES, verifySnapshot } from './dataset-utils.mjs';
import { hasSnapshot, saveSnapshot, unlockVault, vaultUnlocked } from './vault.mjs';
import './style.css';

// CSV bytes and the HMAC key exist only in this Frame's memory or in files the
// owner downloads. Every invoke below sends a deliberately constructed metadata
// object, never the local table, selected rows, original file, or recovery key.
const state = { datasets: [], target: null, table: null, bytes: null, prepared: null, recovery: null,
  downloaded: false, saving: false, accountId: null, readySnapshots: 0, verificationKind: null };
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
const reportRegistration = (value, error = false) => {
  $('registration-status').textContent = value;
  $('registration-status').className = error ? 'error' : '';
  show('registration-status', Boolean(value));
};
const failure = (error) => error?.message || 'Operation failed. Please retry.';

// Registration has four visible steps. These cues are deliberately derived
// from the local form state; no server read is needed to explain the next step.
function registrationStep(current) {
  const steps = ['file', 'validate', 'backup', 'save'];
  for (const [index, name] of steps.entries()) {
    $('step-' + name).className = index < steps.indexOf(current) ? 'done'
      : name === current ? 'current' : '';
  }
}

function updateJourney() {
  const unlocked = vaultUnlocked(state.accountId);
  const active = state.datasets.filter((item) => item.status === 'active');
  const badge = $('journey-badge');
  const next = $('journey-message');
  const go = $('go-requests');
  go.hidden = true;
  if (state.verificationKind === 'participate') {
    badge.textContent = 'Action needed'; badge.className = 'status-pill caution';
    next.textContent = 'A shared request needs your dataset selection and confirmation. Open Verification Requests to participate.';
    go.hidden = false;
  } else if (state.verificationKind === 'compute' && !unlocked) {
    badge.textContent = 'Action needed'; badge.className = 'status-pill caution';
    next.textContent = 'A verification is ready for your browser. Unlock your vault below to continue its private step.';
  } else if (!unlocked) {
    badge.textContent = 'Setup needed'; badge.className = 'status-pill caution';
    next.textContent = 'Unlock your local vault first. Registration cannot finish while it is locked.';
  } else if (state.verificationKind === 'waiting') {
    badge.textContent = 'Waiting'; badge.className = 'status-pill muted';
    next.textContent = 'Your participation is complete. The request is waiting for the other data owner; you can review its status in Verification Requests.';
    go.hidden = false;
  } else if (state.verificationKind === 'compute') {
    badge.textContent = state.readySnapshots ? 'In progress' : 'Restore needed';
    badge.className = `status-pill ${state.readySnapshots ? 'ready' : 'caution'}`;
    next.textContent = state.readySnapshots
      ? 'Your private verification is ready. Keep this view open; the step below will run or show what is waiting.'
      : 'Restore the selected dataset snapshot using its original CSV and recovery JSON, then check for the next private step.';
  } else if (!active.length) {
    badge.textContent = 'Ready to register'; badge.className = 'status-pill muted';
    next.textContent = 'Choose Register dataset, validate the CSV, download its recovery JSON, then save the dataset.';
  } else if (!state.readySnapshots) {
    badge.textContent = 'Restore needed'; badge.className = 'status-pill caution';
    next.textContent = 'Your registered datasets need a local snapshot in this browser. Open a dataset and restore its CSV and recovery JSON.';
  } else {
    badge.textContent = 'Dataset ready'; badge.className = 'status-pill ready';
    next.textContent = 'Your data is ready. Start from a Jira work item or open Verification Requests to create or join a request.';
    go.hidden = false;
  }
}

function syncVaultGate() {
  const unlocked = vaultUnlocked(state.accountId);
  $('vault-badge').textContent = unlocked ? 'Unlocked' : 'Locked';
  $('vault-badge').className = `status-pill ${unlocked ? 'ready' : 'caution'}`;
  $('register').disabled = !unlocked;
  $('register-gate').textContent = unlocked ? 'Your CSV can now be prepared and saved in this browser.'
    : 'Unlock the vault above before choosing a CSV. A downloaded JSON alone does not register a dataset.';
  $('save').disabled = !unlocked || !state.downloaded || !state.recovery ||
    !state.prepared || Boolean(state.prepared.errorCount) || state.saving;
  updateJourney();
}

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
    state.readySnapshots = 0;
    for (const dataset of state.datasets) {
      const card = node('section', '', 'card dataset-card');
      const heading = node('div', '', 'dataset-heading');
      heading.append(node('h3', dataset.name), badge(dataset.status === 'active' ? 'Active' : 'Archived',
        dataset.status === 'active' ? 'ready' : 'muted'));
      card.append(heading);
      const available = await hasSnapshot(state.accountId, dataset.id, dataset.currentVersion);
      if (dataset.status === 'active' && available) state.readySnapshots += 1;
      const meta = node('div', '', 'dataset-meta');
      meta.append(node('span', TYPES[dataset.type]?.label || dataset.type),
        node('span', `Version ${dataset.currentVersion}`));
      card.append(meta);
      card.append(badge(available ? 'Snapshot ready in this browser' : 'Restore snapshot before use',
        available ? 'ready' : 'caution'));
      const button = node('button', 'Manage dataset'); button.type = 'button';
      button.onclick = () => details(dataset.id); card.append(button); list.append(card);
    }
    report(''); updateJourney();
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
  if (!vaultUnlocked(state.accountId)) {
    $('vault-status').textContent = 'Unlock the vault before registering a dataset.';
    $('vault-status').className = 'error';
    $('vault-passphrase').focus();
    $('vault-passphrase').scrollIntoView({ behavior: 'smooth', block: 'center' });
    return;
  }
  state.target = dataset; state.table = null; state.bytes = null; state.prepared = null; state.recovery = null; state.downloaded = false;
  $('register-form').reset(); $('name').value = dataset?.name || ''; $('description').value = dataset?.description || '';
  $('type').value = dataset?.type || 'supplier_banking'; $('type').disabled = Boolean(dataset);
  $('form-heading').textContent = dataset ? `Register version ${dataset.currentVersion + 1} of ${dataset.name}` : 'Register dataset';
  $('save').textContent = dataset ? 'Save new version and browser copy' : 'Save dataset and browser copy';
  registrationStep('file'); reportRegistration('Choose a CSV to begin. The file is read locally.'); syncVaultGate();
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
    if (result.errorCount) {
      registrationStep('validate'); syncVaultGate();
      reportRegistration('Fix the validation errors above before continuing.', true); return;
    }
    const secret = newSecret();
    const commitment = await commitmentFor(state.bytes, $('type').value, result.schema, secret, result);
    state.recovery = { format: generic ? 'PrivateMatchRecoveryV2' : 'PrivateMatchRecoveryV1', datasetId: state.target?.id || null,
      version: state.target ? state.target.currentVersion + 1 : 1, type: $('type').value,
      schema: result.schema, commitment, secret: toHex(secret),
      ...(generic ? { comparisonFields: result.comparisonFields, referenceField: result.referenceField,
        normalization: result.normalization, recordFilter: result.recordFilter } : {}) };
    state.downloaded = false; registrationStep('backup'); syncVaultGate();
    reportRegistration('Validation passed. Download the recovery JSON, then click Save dataset and browser copy.');
  } catch (error) {
    state.prepared = null; syncVaultGate(); reportRegistration(failure(error), true);
  }
}

async function save(event) {
  event.preventDefault();
  if (!state.downloaded || !state.recovery || !state.prepared || state.prepared.errorCount) {
    reportRegistration('Validate the CSV and download its recovery JSON before saving.', true); return;
  }
  if (!vaultUnlocked(state.accountId)) {
    reportRegistration('Unlock the local vault before saving this dataset.', true);
    syncVaultGate();
    return;
  }
  const metadata = { name: $('name').value.trim(), description: $('description').value.trim(), type: $('type').value,
    schema: state.prepared.schema, recordCount: state.prepared.recordCount, selectedCount: state.prepared.selectedCount,
    normalizationVersion: $('type').value === 'generic_csv' ? 2 : 1,
    commitmentAlgorithm: 'HMAC-SHA-256', commitment: state.recovery.commitment,
    ...($('type').value === 'generic_csv' ? { comparisonFields: state.prepared.comparisonFields,
      referenceField: state.prepared.referenceField, normalization: state.prepared.normalization,
      recordFilter: state.prepared.recordFilter } : {}) };
  state.saving = true; syncVaultGate(); registrationStep('save');
  reportRegistration('Saving dataset metadata and encrypting the browser copy…');
  let registered = null;
  try {
    const result = state.target
      ? await invoke('datasetNewVersion', { id: state.target.id, metadata })
      : await invoke('datasetRegister', { metadata });
    registered = result;
    // The already downloaded recovery JSON deliberately has no dataset ID:
    // the ID does not exist until registration. Restore binds that same file
    // to this ID after checking the registered commitment, so a second
    // download is unnecessary and cannot be mistaken for the save action.
    const localRecovery = { ...state.recovery, datasetId: result.id, version: result.currentVersion };
    await saveSnapshot(state.accountId, result.id, result.currentVersion, state.bytes, localRecovery);
    show('register-panel', false); await refreshList(); await details(result.id);
    await events.emit('private-match-dataset-changed').catch(() => {});
    report(`Dataset version ${result.currentVersion} is registered and ready in this browser. Keep the downloaded recovery JSON and original CSV privately.`);
  } catch (error) {
    if (registered) {
      show('register-panel', false); await refreshList(); await details(registered.id);
      await events.emit('private-match-dataset-changed').catch(() => {});
      report(`Version ${registered.currentVersion} was registered, but its local vault copy failed: ${failure(error)}. Verify the downloaded recovery file and CSV in Dataset details to restore it.`, true);
    } else { reportRegistration(failure(error), true); }
  } finally { state.saving = false; syncVaultGate(); }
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
$('go-requests').onclick = () => events.emit('private-match-open-requests').catch(() => {
  report('Open the Verification Requests tab above to continue.', true);
});
$('cancel').onclick = () => show('register-panel', false);
$('new-version').onclick = () => begin(state.target);
$('archive').onclick = archive;
$('register-form').onsubmit = save;
$('file').onchange = async (event) => {
  state.prepared = null; state.recovery = null; state.downloaded = false;
  registrationStep('file'); syncVaultGate(); show('validation-panel', false);
  try {
    const result = await readCsv(event.target.files[0]); state.bytes = result.bytes; state.table = result.table;
    renderMapping(); registrationStep('validate');
    reportRegistration(`${result.table.rows.length} CSV rows read locally. Check the column mapping, then validate.`);
  } catch (error) {
    state.table = null; state.bytes = null; show('mapping-panel', false);
    reportRegistration(failure(error), true);
  }
};
function mappingChanged() {
  state.prepared = null; state.recovery = null; state.downloaded = false;
  registrationStep('validate'); syncVaultGate(); show('validation-panel', false);
  reportRegistration('The mapping changed. Validate again before downloading a new recovery JSON.');
}
$('type').onchange = () => { if (state.table) renderMapping(); mappingChanged(); };
$('mapping').onchange = mappingChanged;
$('generic-options').onchange = mappingChanged;
$('prepare').onclick = prepare;
$('download-recovery').onclick = () => {
  if (!state.recovery) return;
  downloadRecovery(state.recovery, `private-match-recovery-v${state.recovery.version}.json`);
  state.downloaded = true; registrationStep('save'); syncVaultGate();
  reportRegistration('Recovery download started. Now click Save dataset and browser copy; the JSON download alone did not save it.');
};
$('verify').onclick = verify;
$('restore-toggle').onclick = () => show('restore-panel', $('restore-panel').hidden);
$('verify-version').onchange = () => reportVerification('');
$('verify-csv').onchange = () => reportVerification('');
$('verify-recovery').onchange = () => reportVerification('');
async function initializeVault() {
  try {
    state.accountId = (await invoke('executionIdentity')).accountId;
    syncVaultGate();
  } catch (error) { $('vault-status').textContent = failure(error); $('vault-status').className = 'error'; }
}
$('vault-unlock').onclick = async () => {
  try {
    if (!state.accountId) throw new Error('Account identity is unavailable.');
    await unlockVault(state.accountId, $('vault-passphrase').value);
    $('vault-passphrase').value = '';
    $('vault-status').textContent = 'Vault unlocked for this account and browser session.';
    $('vault-status').className = '';
    syncVaultGate();
    window.dispatchEvent(new Event('private-match-vault-unlocked'));
    await refreshList();
  } catch (error) {
    $('vault-status').textContent = failure(error); $('vault-status').className = 'error'; syncVaultGate();
  }
};
window.addEventListener('private-match-verification-state', (event) => {
  state.verificationKind = event.detail?.kind || null; updateJourney();
});
// The workspace gives this Frame the available width. Its default 150px
// height is then fixed by Forge, so report content height whenever a section
// opens, a dataset loads, or the viewport changes. No data is sent in this
// event; the parent only needs a pixel measurement for layout.
const datasetRoot = document.querySelector('main');
let reportedHeight = 0;
function reportFrameHeight() {
  const height = Math.ceil(datasetRoot.getBoundingClientRect().height + 2);
  if (height === reportedHeight) return;
  events.emit('private-match-dataset-height', { height }).then(() => {
    reportedHeight = height;
  }).catch(() => {});
}
new ResizeObserver(reportFrameHeight).observe(datasetRoot);
window.addEventListener('load', reportFrameHeight);
syncVaultGate();
initializeVault().then(refreshList).finally(reportFrameHeight);
