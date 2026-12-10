import { invoke } from '@forge/bridge';
import { executionValues } from './dataset-utils.mjs';
import { deleteSessionKey, readSessionKey, readSnapshot, saveSessionKey, vaultUnlocked } from './vault.mjs';

const area = document.getElementById('execution-list');
const status = document.getElementById('execution-status');
const state = { accountId: null, busy: false };
const element = (tag, label) => { const item = document.createElement(tag); item.textContent = label; return item; };
function report(value, error = false) { status.textContent = value; status.className = error ? 'error' : ''; }
function bytesToBase64(bytes) {
  let binary = '';
  for (let index = 0; index < bytes.length; index += 0x8000) {
    binary += String.fromCharCode(...bytes.slice(index, index + 0x8000));
  }
  return btoa(binary);
}
function base64ToBytes(value) { return Uint8Array.from(atob(value), (char) => char.charCodeAt(0)); }
async function library() {
  if (typeof globalThis.PSI !== 'function') throw new Error('The local PSI runtime did not load.');
  return globalThis.PSI();
}
async function inputFor(record, datasets) {
  if (!vaultUnlocked(state.accountId)) throw new Error('Unlock your local vault first.');
  const owner = record.contributors.find((item) => item.accountId === state.accountId);
  const selection = owner?.contribution;
  const dataset = datasets.find((item) => item.id === selection?.datasetId && item.status === 'active');
  const version = dataset?.versions.find((item) => item.version === selection.version);
  if (!version || version.commitment !== selection.commitment) throw new Error('Your approved dataset version is unavailable.');
  const snapshot = await readSnapshot(state.accountId, selection.datasetId, selection.version);
  if (!snapshot) throw new Error('Restore this exact CSV and recovery JSON once in Dataset details, then refresh sessions.');
  return executionValues(snapshot.bytes, version, snapshot.recovery, selection);
}
async function runAction(action) {
  if (state.busy) return;
  state.busy = true; report('Working locally…');
  try { await action(); await refresh(); if (status.textContent === 'Working locally…') report(''); }
  catch (error) { report(error?.message || 'Computation step failed.', true); }
  finally { state.busy = false; }
}
async function begin(record, datasets) {
  const values = await inputFor(record, datasets);
  const psi = await library();
  const client = psi.client.createWithNewKey(false);
  try {
    const request = bytesToBase64(client.createRequest(values).serializeBinary());
    const key = client.getPrivateKeyBytes();
    const session = await invoke('executionStart', { id: record.id, expectedChangeNumber: record.changeNumber });
    try {
      await saveSessionKey(state.accountId, session.sessionId, key);
      const fresh = await invoke('collaborationRead', { id: record.id });
      await invoke('executionSubmitRequest', { id: record.id, sessionId: session.sessionId,
        expectedChangeNumber: fresh.changeNumber, clientSize: values.length, request });
    } catch (error) {
      const fresh = await invoke('collaborationRead', { id: record.id });
      await invoke('executionFail', { id: record.id, sessionId: session.sessionId,
        expectedChangeNumber: fresh.changeNumber }).catch(() => {});
      throw error;
    }
    report('Encrypted PSI request sent. Ask the other owner to refresh and respond.');
  } finally { client.delete(); }
}
async function respond(record, datasets) {
  const values = await inputFor(record, datasets);
  const inbox = await invoke('executionInbox', { id: record.id });
  if (inbox.role !== 'server' || inbox.execution?.status !== 'awaiting_server_response' || !inbox.request) {
    throw new Error('The PSI request is unavailable. Refresh the session.');
  }
  const psi = await library();
  const server = psi.server.createWithNewKey(false);
  try {
    const setup = bytesToBase64(server.createSetupMessage(0.000001, inbox.execution.clientSize,
      values, psi.dataStructure.Raw).serializeBinary());
    const response = bytesToBase64(server.processRequest(psi.request.deserializeBinary(
      base64ToBytes(inbox.request))).serializeBinary());
    const fresh = await invoke('collaborationRead', { id: record.id });
    await invoke('executionSubmitResponse', { id: record.id, sessionId: inbox.execution.sessionId,
      expectedChangeNumber: fresh.changeNumber, setup, response });
    report('Encrypted PSI response sent. Ask the computing owner to finish.');
  } finally { server.delete(); }
}
async function finish(record) {
  if (!vaultUnlocked(state.accountId)) throw new Error('Unlock your local vault first.');
  const inbox = await invoke('executionInbox', { id: record.id });
  if (inbox.role !== 'client' || inbox.execution?.status !== 'awaiting_client_result' ||
      !inbox.setup || !inbox.response) throw new Error('The server response is unavailable. Refresh the session.');
  const psi = await library();
  const privateKey = await readSessionKey(state.accountId, inbox.execution.sessionId);
  const client = psi.client.createFromKey(privateKey, false);
  try {
    const count = client.getIntersectionSize(psi.serverSetup.deserializeBinary(base64ToBytes(inbox.setup)),
      psi.response.deserializeBinary(base64ToBytes(inbox.response)));
    const fresh = await invoke('collaborationRead', { id: record.id });
    await invoke('executionComplete', { id: record.id, sessionId: inbox.execution.sessionId,
      expectedChangeNumber: fresh.changeNumber,
      result: record.operation === 'overlap' ? { overlap: count > 0 } : { count } });
    await deleteSessionKey(state.accountId, inbox.execution.sessionId);
    report('Computation completed. The approved result is visible to authorized recipients.');
  } finally { client.delete(); privateKey.fill(0); }
}
async function fail(record) {
  const current = await invoke('collaborationRead', { id: record.id });
  await invoke('executionFail', { id: record.id, sessionId: current.execution.sessionId,
    expectedChangeNumber: current.changeNumber });
  if (current.protocol.clientAccountId === state.accountId) {
    await deleteSessionKey(state.accountId, current.execution.sessionId);
  }
  report('Attempt ended. The computing owner may retry once.');
}

async function refresh() {
  if (!state.accountId) state.accountId = (await invoke('executionIdentity')).accountId;
  const [records, datasets] = await Promise.all([invoke('collaborationList'), invoke('collaborationMyDatasets')]);
  area.replaceChildren();
  const relevant = records.filter((record) => record.protocol && record.contributors.some((item) => item.accountId === state.accountId));
  if (!relevant.length) area.append(element('p', 'No finalized computation roles assigned to this account.'));
  for (const record of relevant) {
    const card = element('section', ''); card.className = 'card';
    card.append(element('h3', record.title));
    const role = record.protocol.clientAccountId === state.accountId ? 'computing client' : 'responding server';
    const phase = record.execution?.status?.startsWith('awaiting_') &&
      Date.now() >= Date.parse(record.execution.expiresAt) ? 'expired' : (record.execution?.status || 'not started');
    card.append(element('p', `${role} · ${record.status} · ${phase} · revision ${record.revision}`));
    card.append(element('p', `Approved output: ${record.disclosure.permittedOutput}. ${record.protocol.disclosure}`));
    if (record.execution?.status === 'completed') {
      card.append(element('p', record.execution.result
        ? `Result: ${record.operation === 'overlap' ? (record.execution.result.overlap ? 'overlap' : 'no overlap') : record.execution.result.count}`
        : 'Result restricted to named recipients.'));
    }
    const button = (label, action) => {
      const control = element('button', label); control.type = 'button';
      control.onclick = () => runAction(action); card.append(control);
    };
    if (record.readyForComputation && role === 'computing client' &&
        (!record.execution || ['failed', 'expired'].includes(phase))) {
      button('Start private computation', () => begin(record, datasets));
    }
    if (phase === 'awaiting_server_response' && role === 'responding server') button('Respond locally', () => respond(record, datasets));
    if (phase === 'awaiting_client_result' && role === 'computing client') button('Finish locally', () => finish(record));
    if (phase.startsWith('awaiting_')) button('End this attempt', () => fail(record));
    area.append(card);
  }
}
document.getElementById('execution-refresh').onclick = () => runAction(refresh);
window.addEventListener('private-match-vault-unlocked', () => runAction(refresh));
refresh().catch((error) => report(error?.message || 'Could not load sessions.', true));
