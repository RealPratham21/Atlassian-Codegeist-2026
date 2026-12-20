import { events, invoke } from '@forge/bridge';
import { executionSelection } from './dataset-utils.mjs';
import { isActiveVerification, nextComputationStep, participationStage } from './execution-state.mjs';
import { deleteSessionKey, hasSnapshot, readSessionKey, readSnapshot, saveSessionKey, vaultUnlocked } from './vault.mjs';

const area = document.getElementById('execution-list');
const status = document.getElementById('execution-status');
const state = { accountId: null, busy: false, loading: false, blockedStep: null,
  timer: null, pollDelay: 15000, lastVersion: null, localStates: new Map() };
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
  if (!snapshot) throw new Error('Restore the original CSV and recovery JSON in the local data panel, then check again.');
  return executionSelection(snapshot.bytes, version, snapshot.recovery, selection);
}
async function runAction(action) {
  if (state.busy) return;
  state.busy = true; report('Working locally…');
  try { await action(); await refresh(); if (status.textContent === 'Working locally…') report(''); }
  catch (error) { report(error?.message || 'Computation step failed.', true); }
  finally { state.busy = false; }
}
async function begin(record, datasets) {
  const { values } = await inputFor(record, datasets);
  const psi = await library();
  const client = psi.client.createWithNewKey(record.operation === 'matched_references');
  try {
    const request = bytesToBase64(client.createRequest(values).serializeBinary());
    const key = client.getPrivateKeyBytes();
    const session = await invoke('executionStart', { id: record.id, expectedChangeNumber: record.changeNumber });
    try { await saveSessionKey(state.accountId, session.sessionId, key); }
    catch (error) {
      const fresh = await invoke('collaborationRead', { id: record.id });
      await invoke('executionFail', { id: record.id, sessionId: session.sessionId,
        expectedChangeNumber: fresh.changeNumber }).catch(() => {});
      throw error;
    }
    const fresh = await invoke('collaborationRead', { id: record.id });
    try {
      await invoke('executionSubmitRequest', { id: record.id, sessionId: session.sessionId,
        expectedChangeNumber: fresh.changeNumber, clientSize: values.length, request });
    } catch (error) {
      // A failed response from the bridge may follow a successful write. The
      // next poll resumes an unsent request from the saved key; a committed
      // request must not be cancelled merely because its acknowledgement was lost.
      const latest = await invoke('collaborationRead', { id: record.id });
      if (latest.execution?.sessionId !== session.sessionId ||
          !['awaiting_client_request', 'awaiting_server_response'].includes(latest.execution.status)) throw error;
    }
    report('Your private step is complete. Waiting for the other data owner’s browser.');
  } finally { client.delete(); }
}
async function submitPending(record, datasets) {
  const { values } = await inputFor(record, datasets);
  const sessionId = record.execution.sessionId;
  let privateKey;
  try { privateKey = await readSessionKey(state.accountId, sessionId); }
  catch {
    await fail(record);
    throw new Error('The local protocol key was lost. This attempt was reset and will retry automatically.');
  }
  const psi = await library();
  const client = psi.client.createFromKey(privateKey, record.operation === 'matched_references');
  try {
    const request = bytesToBase64(client.createRequest(values).serializeBinary());
    const fresh = await invoke('collaborationRead', { id: record.id });
    await invoke('executionSubmitRequest', { id: record.id, sessionId,
      expectedChangeNumber: fresh.changeNumber, clientSize: values.length, request });
    report('Your private step is complete. Waiting for the responding owner.');
  } finally { client.delete(); privateKey.fill(0); }
}
async function respond(record, datasets) {
  const { values } = await inputFor(record, datasets);
  const inbox = await invoke('executionInbox', { id: record.id });
  if (inbox.role !== 'server' || inbox.execution?.status !== 'awaiting_server_response' || !inbox.request) {
    throw new Error('The PSI request is unavailable. Refresh the session.');
  }
  const psi = await library();
  const server = psi.server.createWithNewKey(record.operation === 'matched_references');
  try {
    const setup = bytesToBase64(server.createSetupMessage(0.000001, inbox.execution.clientSize,
      values, psi.dataStructure.Raw).serializeBinary());
    const response = bytesToBase64(server.processRequest(psi.request.deserializeBinary(
      base64ToBytes(inbox.request))).serializeBinary());
    const fresh = await invoke('collaborationRead', { id: record.id });
    await invoke('executionSubmitResponse', { id: record.id, sessionId: inbox.execution.sessionId,
      expectedChangeNumber: fresh.changeNumber, setup, response });
    report('Your private step is complete. Waiting for the computing owner’s browser.');
  } finally { server.delete(); }
}
async function finish(record, datasets) {
  if (!vaultUnlocked(state.accountId)) throw new Error('Unlock your local vault first.');
  const inbox = await invoke('executionInbox', { id: record.id });
  if (inbox.role !== 'client' || inbox.execution?.status !== 'awaiting_client_result' ||
      !inbox.setup || !inbox.response) throw new Error('The server response is unavailable. Refresh the session.');
  const psi = await library();
  let privateKey;
  try { privateKey = await readSessionKey(state.accountId, inbox.execution.sessionId); }
  catch (error) {
    // A cleared browser profile cannot recreate an old PSI key. Close only
    // this bounded attempt so the same approved scope can retry once.
    await fail(record);
    throw new Error('The local protocol key was lost. This attempt was reset; verification will retry automatically.');
  }
  const reveal = record.operation === 'matched_references';
  const client = psi.client.createFromKey(privateKey, reveal);
  try {
    const setup = psi.serverSetup.deserializeBinary(base64ToBytes(inbox.setup));
    const response = psi.response.deserializeBinary(base64ToBytes(inbox.response));
    let result;
    if (reveal) {
      const { values, referencesByValue } = await inputFor(record, datasets);
      const positions = client.getIntersection(setup, response);
      if (!Array.isArray(positions) || positions.some((position) => !Number.isSafeInteger(position) ||
          position < 0 || position >= values.length) || new Set(positions).size !== positions.length) {
        throw new Error('The local PSI result contains invalid positions.');
      }
      const references = [...new Set(positions.flatMap((position) => referencesByValue.get(values[position]) || []))];
      if (references.length > 1000) throw new Error('Too many matched references to disclose.');
      result = { count: positions.length, references };
    } else {
      const count = client.getIntersectionSize(setup, response);
      result = record.operation === 'overlap' ? { overlap: count > 0 } : { count };
    }
    const fresh = await invoke('collaborationRead', { id: record.id });
    await invoke('executionComplete', { id: record.id, sessionId: inbox.execution.sessionId,
      expectedChangeNumber: fresh.changeNumber, result });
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

function queueRefresh(delay) {
  clearTimeout(state.timer);
  if (document.visibilityState !== 'visible' || delay === null) return;
  state.timer = setTimeout(() => refresh().catch((error) => report(error?.message || 'Could not refresh verification.', true)), delay);
}

async function refresh() {
  if (state.loading) return;
  state.loading = true;
  let nextDelay = 60000;
  let advanced = false;
  try {
  if (!state.accountId) state.accountId = (await invoke('executionIdentity')).accountId;
  // This query reads small per-user projections. Dataset metadata and a full
  // request are fetched only when this owner actually has a private step.
  const records = await invoke('collaborationSummaries');
  area.replaceChildren();
  const relevant = records.filter((record) => isActiveVerification(record, state.accountId));
  // Share only a small local UI signal with the dataset guide. The request
  // summary has already been read for execution; this adds no backend work.
  const needsParticipation = relevant.some((record) =>
    ['awaiting_contributions', 'awaiting_approvals'].includes(record.status) &&
    record.contributors.some((owner) => owner.accountId === state.accountId && !owner.confirmed));
  const hasAuthorizedStep = relevant.some((record) => record.status === 'authorized');
  window.dispatchEvent(new CustomEvent('private-match-verification-state', {
    detail: { kind: needsParticipation ? 'participate' : hasAuthorizedStep ? 'compute'
      : relevant.length ? 'waiting' : null },
  }));
  if (!relevant.length) area.append(element('p', 'No private verifications need this account right now.'));
  const version = relevant.map((record) => `${record.id}:${record.changeNumber}`).join('|');
  state.pollDelay = version === state.lastVersion ? Math.min(state.pollDelay * 2, 120000) : 15000;
  state.lastVersion = version;
  nextDelay = relevant.some((record) => record.status === 'authorized') ? state.pollDelay : null;
  let next = null;
  for (const record of relevant) {
    const localState = { vaultUnlocked: vaultUnlocked(state.accountId),
      snapshotAvailable: record.localDataset
        ? await hasSnapshot(state.accountId, record.localDataset.datasetId, record.localDataset.version) : false };
    const stateKey = JSON.stringify(localState);
    if (state.localStates.get(record.id) !== stateKey) {
      state.localStates.set(record.id, stateKey);
      events.emit('private-match-local-state', { id: record.id, ...localState }).catch(() => {});
    }
    const card = element('section', ''); card.className = 'card';
    card.append(element('h3', record.title));
    const role = record.protocol.clientAccountId === state.accountId ? 'computing owner' : 'responding owner';
    const phase = record.execution?.status?.startsWith('awaiting_') &&
      Date.now() >= Date.parse(record.execution.expiresAt) ? 'expired' : (record.execution?.status || 'not started');
    const stage = record.execution?.status === 'completed' ? 'Completed'
      : participationStage(record, state.accountId) || (record.status !== 'authorized' ? 'Waiting for request authorization'
        : phase === 'awaiting_server_response' ? role === 'responding owner' ? 'Your browser is processing' : 'Waiting for the responding owner'
          : phase === 'awaiting_client_result' ? role === 'computing owner' ? 'Your browser is finishing' : 'Waiting for the computing owner'
            : 'Ready to verify when your local data is available');
    card.append(element('p', `${stage} · ${role}`));
    if (record.execution?.status === 'completed') {
      if (role === 'computing owner') deleteSessionKey(state.accountId, record.execution.sessionId).catch(() => {});
      card.append(element('p', record.execution.result
        ? `Result: ${record.operation === 'overlap' ? (record.execution.result.overlap ? 'overlap' : 'no overlap') : record.execution.result.count}`
        : 'Result restricted to named recipients.'));
    }
    const step = nextComputationStep({ ...record, readyForComputation: true }, state.accountId, vaultUnlocked(state.accountId));
    if (!state.busy && step) next ||= { key: `${record.id}:${phase}`,
      action: async () => {
        const full = await invoke('collaborationRead', { id: record.id });
        if (!full.readyForComputation) {
          report('An approved dataset version is unavailable. Review this request and its dataset.');
          return false;
        }
        if (!nextComputationStep(full, state.accountId, true)) return false;
        const datasets = await invoke('collaborationMyDatasets');
        if (step === 'begin') await begin(full, datasets);
        else if (step === 'submit') await submitPending(full, datasets);
        else if (step === 'respond') await respond(full, datasets);
        else await finish(full, datasets);
        return true;
      } };
    if (record.status === 'authorized' && !vaultUnlocked(state.accountId))
      card.append(element('p', 'Unlock your local vault above to let this browser continue automatically.'));
    if (record.status === 'authorized' && phase.startsWith('awaiting_') && state.blockedStep === `${record.id}:${phase}`) {
      const retry = element('button', 'Retry this step'); retry.type = 'button';
      retry.onclick = () => { state.blockedStep = null; refresh(); }; card.append(retry);
      const end = element('button', 'Reset stalled attempt'); end.type = 'button';
      end.onclick = () => runAction(async () => fail(await invoke('collaborationRead', { id: record.id }))); card.append(end);
    }
    area.append(card);
  }
  // Only a mounted, unlocked owner browser can run PSI. Bounded status checks
  // resume a waiting session without repeatedly reading all request records.
  if (next && state.blockedStep !== next.key) {
    state.busy = true;
    report('Working locally…');
    try {
      advanced = await next.action(); state.blockedStep = null;
      if (advanced) await events.emit('private-match-request-changed', { id: next.key.split(':')[0] }).catch(() => {});
    }
    catch (error) { state.blockedStep = next.key; report(error?.message || 'Private step failed.', true); }
    finally { state.busy = false; }
  }
  } finally { state.loading = false; queueRefresh(advanced ? 0 : nextDelay); }
}
// Checking status must not hold the computation lock: refresh itself chooses
// and runs the next local PSI step. Locking here made Check now a no-op.
document.getElementById('execution-refresh').onclick = () => {
  state.blockedStep = null;
  refresh().catch((error) => report(error?.message || 'Could not refresh verification.', true));
};
window.addEventListener('private-match-vault-unlocked', () => { state.blockedStep = null; refresh().catch(() => {}); });
window.addEventListener('private-match-snapshot-restored', () => { state.blockedStep = null; refresh().catch(() => {}); });
window.addEventListener('focus', () => { if (document.visibilityState === 'visible') refresh().catch(() => {}); });
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') refresh().catch(() => {});
  else queueRefresh(null);
});
refresh().catch((error) => report(error?.message || 'Could not load sessions.', true));
