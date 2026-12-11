import { randomUUID } from 'node:crypto';
import { hasConsent } from './collaboration.js';

// Browser-local work may happen on different days. Protocol envelopes expire
// with the attempt; the owner still has to unlock their own local vault.
const SESSION_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_MESSAGE = 180_000;
const MAX_SET_SIZE = 1000;
const STEPS = ['awaiting_client_request', 'awaiting_server_response', 'awaiting_client_result'];
const keyFor = (id, sessionId, kind) => `psi:${id}:${sessionId}:${kind}`;
const messageKeys = (record) => ['request', 'setup', 'response'].map((kind) =>
  keyFor(record.id, record.execution.sessionId, kind));

function envelope(value) {
  // Deserialize untrusted protobuf only in the browser's PSI library. Forge
  // forwards bounded opaque bytes and never receives source identifiers.
  if (typeof value !== 'string' || value.length < 4 || value.length > MAX_MESSAGE ||
      !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)) {
    throw new Error('Invalid or oversized PSI message.');
  }
  return value;
}

export function createExecutionService({ store, datasets, scopeDigest, createId = randomUUID,
  now = () => Date.now() }) {
  async function load(id, actor) {
    const record = await store.get(id);
    if (!record || (record.status === 'draft' && actor !== record.initiatorAccountId) ||
        ![record.initiatorAccountId, ...record.contributors.map((item) => item.accountId),
          ...record.reviewerAccountIds, ...record.recipientAccountIds].includes(actor)) {
      throw new Error('Resource unavailable.');
    }
    return record;
  }
  async function readiness(record) {
    if (record.status !== 'authorized' || !record.protocol ||
        record.protocol.name !== 'openmined-psi-cardinality-v1') throw new Error('Finalize roles and both approvals first.');
    const digest = scopeDigest(record);
    // New requests authorize the immutable shared scope at participation.
    // Legacy requests retain their revision-bound approval rule unchanged.
    const approved = record.workflowVersion === 2
      ? record.contributors.every((item) => hasConsent(record, item))
      : record.contributors.every((item) => item.approval?.revision === record.revision &&
          item.approval.scopeDigest === digest);
    if (!approved) throw new Error('The approved scope changed.');
    for (const item of record.contributors) {
      const { version } = await datasets.inspectVersion({ accountId: item.accountId,
        id: item.contribution.datasetId, version: item.contribution.version });
      if (version.commitment !== item.contribution.commitment) throw new Error('A dataset version changed.');
      if (record.operation === 'matched_references' &&
          (version.referenceField || (version.type === 'supplier_banking' ? 'supplier_reference'
            : version.type === 'employee_payroll' ? 'employee_reference' : null)) === item.contribution.comparisonField) {
        throw new Error('A record reference cannot be the comparison identifier.');
      }
    }
    return digest;
  }
  function role(record, actor) {
    if (record.protocol.clientAccountId === actor) return 'client';
    if (record.protocol.serverAccountId === actor) return 'server';
    throw new Error('Only a contributing owner can run this computation.');
  }
  async function transition(record, actor, type, execution, messages = [], deletes = []) {
    const updated = { ...record, execution, changeNumber: record.changeNumber + 1,
      updatedAt: new Date(now()).toISOString(),
      activity: [...record.activity, { actorAccountId: actor, type,
        at: new Date(now()).toISOString(), revision: record.revision }].slice(-100) };
    const accounts = [record.initiatorAccountId, ...record.contributors.map((item) => item.accountId),
      ...record.reviewerAccountIds, ...record.recipientAccountIds];
    await store.update(record, updated, accounts, accounts, messages, deletes);
    return updated;
  }
  async function active(id, actor, sessionId, expectedStatus, expectedChangeNumber) {
    const record = await load(id, actor);
    await readiness(record);
    if (record.changeNumber !== expectedChangeNumber || record.execution?.sessionId !== sessionId ||
        record.execution.status !== expectedStatus) throw new Error('Session changed. Refresh before continuing.');
    if (now() >= Date.parse(record.execution.expiresAt)) throw new Error('Session expired. Start a new attempt.');
    return record;
  }
  return {
    async start({ accountId, id, expectedChangeNumber }) {
      const record = await load(id, accountId);
      const digest = await readiness(record);
      if (role(record, accountId) !== 'client') throw new Error('Only the approved computing client can start.');
      if (record.changeNumber !== expectedChangeNumber) throw new Error('Request changed. Refresh first.');
      const old = record.execution;
      if (old?.status === 'completed') throw new Error('This revision has already been computed.');
      if (old && STEPS.includes(old.status) && now() < Date.parse(old.expiresAt)) {
        throw new Error('A computation session is already active.');
      }
      const attempt = (old?.revision === record.revision ? old.attempt : 0) + 1;
      if (attempt > 2) throw new Error('Retry limit reached. Revise and reapprove the scope.');
      const execution = { sessionId: createId(), revision: record.revision, scopeDigest: digest,
        attempt, status: 'awaiting_client_request', startedAt: new Date(now()).toISOString(),
        expiresAt: new Date(now() + SESSION_MS).toISOString() };
      const updated = await transition(record, accountId, 'computation_started', execution, [], old ? messageKeys(record) : []);
      return updated.execution;
    },
    async inbox({ accountId, id }) {
      const record = await load(id, accountId);
      const execution = record.execution;
      if (!execution || !record.protocol) return { execution: execution || null, role: null };
      const participantRole = role(record, accountId);
      if (STEPS.includes(execution.status) && now() >= Date.parse(execution.expiresAt)) {
        return { execution: { ...execution, status: 'expired' }, role: participantRole };
      }
      if (execution.status === 'completed') return { execution: { ...execution,
        ...(record.recipientAccountIds.includes(accountId) ? {} : { result: undefined }) }, role: participantRole };
      await readiness(record);
      const result = { execution, role: participantRole };
      if (participantRole === 'server' && execution.status === 'awaiting_server_response') {
        result.request = await store.message(keyFor(id, execution.sessionId, 'request'));
      }
      if (participantRole === 'client' && execution.status === 'awaiting_client_result') {
        result.setup = await store.message(keyFor(id, execution.sessionId, 'setup'));
        result.response = await store.message(keyFor(id, execution.sessionId, 'response'));
      }
      return result;
    },
    async submitRequest({ accountId, id, sessionId, expectedChangeNumber, request, clientSize }) {
      const record = await active(id, accountId, sessionId, 'awaiting_client_request', expectedChangeNumber);
      if (role(record, accountId) !== 'client') throw new Error('Only the computing client can submit a request.');
      if (!Number.isSafeInteger(clientSize) || clientSize < 1 || clientSize > MAX_SET_SIZE) throw new Error('Invalid set size.');
      const value = envelope(request);
      const execution = { ...record.execution, status: 'awaiting_server_response', clientSize };
      await transition(record, accountId, 'psi_request_sent', execution,
        [{ key: keyFor(id, sessionId, 'request'), value }]);
      return execution;
    },
    async submitResponse({ accountId, id, sessionId, expectedChangeNumber, setup, response }) {
      const record = await active(id, accountId, sessionId, 'awaiting_server_response', expectedChangeNumber);
      if (role(record, accountId) !== 'server') throw new Error('Only the approved server can respond.');
      const execution = { ...record.execution, status: 'awaiting_client_result' };
      await transition(record, accountId, 'psi_response_sent', execution,
        [{ key: keyFor(id, sessionId, 'setup'), value: envelope(setup) },
          { key: keyFor(id, sessionId, 'response'), value: envelope(response) }],
        [keyFor(id, sessionId, 'request')]);
      return execution;
    },
    async complete({ accountId, id, sessionId, expectedChangeNumber, result }) {
      const record = await active(id, accountId, sessionId, 'awaiting_client_result', expectedChangeNumber);
      if (role(record, accountId) !== 'client') throw new Error('Only the computing client can finish.');
      // The client necessarily learns the exact count in this library. The
      // backend stores only the approved disclosure, never the count for an
      // overlap-only request.
      const validCount = Number.isSafeInteger(result?.count) && result.count >= 0 &&
        result.count <= MAX_SET_SIZE && result.count <= record.execution.clientSize;
      const validReferences = Array.isArray(result?.references) &&
        result.references.length >= result.count && result.references.length <= MAX_SET_SIZE &&
        new Set(result.references).size === result.references.length &&
        result.references.every((reference) => typeof reference === 'string' &&
          reference.length > 0 && reference.length <= 120 && !/[\r\n\t]/.test(reference));
      if (!result || typeof result !== 'object' || Array.isArray(result) ||
          (record.operation === 'overlap'
            ? Object.keys(result).length !== 1 || typeof result.overlap !== 'boolean'
            : record.operation === 'cardinality'
              ? Object.keys(result).length !== 1 || !validCount
              : record.operation === 'matched_references'
                ? Object.keys(result).length !== 2 || !validCount || !validReferences
                : true)) {
        throw new Error('Invalid result for the approved operation.');
      }
      const execution = { ...record.execution, status: 'completed', result,
        completedAt: new Date(now()).toISOString() };
      // The evidence snapshot is immutable. Later review decisions append to
      // the activity ledger rather than rewriting the completed calculation.
      const evidence = { version: 1, requestId: record.id, revision: record.revision,
        purpose: record.purpose, summary: record.summary, originIssueKey: record.originIssueKey,
        participants: record.contributors.map((item) => ({ accountId: item.accountId,
          contribution: item.contribution, approvedAt: item.approval?.at })),
        policies: record.policies, operation: record.operation, protocol: record.protocol,
        protocolConfiguration: { falsePositiveRate: 0.000001, dataStructure: 'Raw',
          maxDistinctValuesPerOwner: MAX_SET_SIZE },
        scopeDigest: execution.scopeDigest,
        authorizationHistory: record.activity.filter((item) =>
          ['participated', 'approved', 'authorized', 'authorization_reconciled',
            'protocol_roles_finalized'].includes(item.type)),
        executionHistory: record.activity.filter((item) =>
          ['computation_started', 'psi_request_sent', 'psi_response_sent'].includes(item.type)),
        disclosure: record.disclosure, recipientAccountIds: record.recipientAccountIds,
        startedAt: execution.startedAt, completedAt: execution.completedAt, result,
        outcomeSource: 'Computing owner reported OpenMined PSI output; no independent cryptographic proof.' };
      const updated = { ...record, execution, evidence, changeNumber: record.changeNumber + 1,
        updatedAt: execution.completedAt,
        activity: [...record.activity, { actorAccountId: accountId, type: 'computation_completed',
          at: execution.completedAt, revision: record.revision }].slice(-100) };
      const accounts = [record.initiatorAccountId, ...record.contributors.map((item) => item.accountId),
        ...record.reviewerAccountIds, ...record.recipientAccountIds];
      await store.update(record, updated, accounts, accounts, [], messageKeys(record));
      return { ...execution, result: record.recipientAccountIds.includes(accountId) ? result : undefined };
    },
    async fail({ accountId, id, sessionId, expectedChangeNumber }) {
      const record = await load(id, accountId);
      if (!record.protocol || !['client', 'server'].includes(role(record, accountId))) throw new Error('Participant required.');
      if (record.changeNumber !== expectedChangeNumber || record.execution?.sessionId !== sessionId ||
          !STEPS.includes(record.execution.status)) throw new Error('Session changed.');
      const execution = { ...record.execution, status: 'failed' };
      await transition(record, accountId, 'computation_failed', execution, [], messageKeys(record));
      return execution;
    },
  };
}
