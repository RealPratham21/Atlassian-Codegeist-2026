// The browser is the only place that may hold the registered CSV and PSI key.
// This small decision function is intentionally pure so resuming a mounted
// browser after a refresh follows the same rules as the initial visit.
export function nextComputationStep(record, accountId, unlocked, now = Date.now()) {
  if (!unlocked || record.status !== 'authorized' || !record.readyForComputation || !record.protocol) return null;
  const client = record.protocol.clientAccountId === accountId;
  const server = record.protocol.serverAccountId === accountId;
  if (!client && !server) return null;
  const execution = record.execution;
  const expired = execution?.status?.startsWith('awaiting_') && now >= Date.parse(execution.expiresAt);
  if (client && (!execution || ['failed', 'expired'].includes(execution.status) || expired)) return 'begin';
  if (client && execution?.status === 'awaiting_client_request' && !expired) return 'submit';
  if (server && execution?.status === 'awaiting_server_response' && !expired) return 'respond';
  if (client && execution?.status === 'awaiting_client_result' && !expired) return 'finish';
  return null;
}

// Closed requests belong in the request history, not in the browser's active
// computation queue. In particular, a cancelled request must never look as if
// an owner can still participate in it.
export function isActiveVerification(record, accountId) {
  return Boolean(record.protocol && !['draft', 'cancelled', 'rejected'].includes(record.status) &&
    record.execution?.status !== 'completed' &&
    record.contributors.some((item) => item.accountId === accountId));
}

export function participationStage(record, accountId) {
  if (!['awaiting_contributions', 'awaiting_approvals'].includes(record.status)) return null;
  const pending = record.contributors.filter((item) => !(item.confirmed ?? Boolean(item.approval)));
  if (pending.some((item) => item.accountId === accountId)) {
    return 'Your confirmation is needed in Verification Requests';
  }
  const names = pending.map((item) => record.participantProfiles?.[item.accountId] || 'the other data owner');
  return names.length ? `Waiting for ${names.join(' and ')} to confirm in Verification Requests`
    : 'Waiting for both owners to finish participation';
}
