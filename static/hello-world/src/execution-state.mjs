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
  if (server && execution?.status === 'awaiting_server_response' && !expired) return 'respond';
  if (client && execution?.status === 'awaiting_client_result' && !expired) return 'finish';
  return null;
}
