import { findingModel } from './finding-model.js';

const confirmed = (owner) => owner.confirmed ?? Boolean(owner.approval);
const isClosed = (record) => ['cancelled', 'rejected'].includes(record.status);
const isCompleted = (record) => record.execution?.status === 'completed';
const ownerName = (record, accountId) => record.participantProfiles?.[accountId] || 'the other data owner';

// Every surface uses this decision. It describes the next action; backend
// authorization and the local vault still enforce whether it can be completed.
export function nextAction(record, actorId, local = {}) {
  if (isClosed(record) || isCompleted(record)) return { kind: 'none', label: null, pending: false };
  if (record.status === 'draft') return record.initiatorAccountId === actorId
    ? { kind: 'share', label: 'Share request', pending: true }
    : { kind: 'wait', label: 'Waiting for the request to be shared', pending: false };
  const owner = record.contributors.find((item) => item.accountId === actorId);
  const pendingOwners = record.contributors.filter((item) => !confirmed(item));
  if (owner && !confirmed(owner) && ['awaiting_contributions', 'awaiting_approvals'].includes(record.status)) {
    return record.workflowVersion !== 2 && (owner.contribution || owner.hasContribution)
      ? { kind: 'approve', label: 'Review and approve your scope', pending: true }
      : { kind: 'participate', label: owner.contribution || owner.hasContribution
        ? 'Confirm the revised scope and participate' : 'Choose a dataset and confirm participation', pending: true };
  }
  if (pendingOwners.length) return { kind: 'wait', label: `Waiting for ${pendingOwners.map((item) => ownerName(record, item.accountId)).join(' and ')} to participate`, pending: false };
  if (record.status !== 'authorized') return { kind: 'wait', label: 'Waiting for authorization', pending: false };
  const phase = record.execution?.status;
  const expired = phase?.startsWith('awaiting_') && record.execution?.expiresAt &&
    Date.now() >= Date.parse(record.execution.expiresAt);
  const nextOwner = !phase || ['failed', 'expired'].includes(phase) || expired || phase === 'awaiting_client_request'
    ? record.protocol?.clientAccountId
    : phase === 'awaiting_server_response' ? record.protocol?.serverAccountId
      : phase === 'awaiting_client_result' ? record.protocol?.clientAccountId : null;
  if (nextOwner === actorId) {
    if (local.vaultUnlocked === false) return { kind: 'unlock', label: 'Unlock your local vault to continue', pending: true };
    if (local.snapshotAvailable === false) return { kind: 'restore', label: 'Restore your exact dataset snapshot', pending: true };
    return { kind: 'compute', label: 'Keep this view open for your private step', pending: true };
  }
  return { kind: 'wait', label: nextOwner
    ? `Waiting for ${ownerName(record, nextOwner)} to complete their private step`
    : 'Private verification is in progress', pending: false };
}

export function requestModel(record, actorId, local) {
  const next = nextAction(record, actorId, local);
  const completed = isCompleted(record);
  const closed = isClosed(record);
  const outcome = completed ? findingModel(record)?.outcome ?? null : null;
  let status = 'Waiting for participants';
  if (record.status === 'draft') status = 'Draft';
  if (record.status === 'awaiting_approvals') status = 'Waiting for approvals';
  if (record.status === 'authorized') status = 'Private verification in progress';
  if (completed) status = 'Completed';
  if (closed) status = record.status === 'cancelled' ? 'Cancelled' : 'Declined';
  if (next.pending && ['share', 'participate', 'approve'].includes(next.kind)) status = 'Your action required';
  const names = record.contributors.map((item) => ownerName(record, item.accountId));
  return { id: record.id, title: record.title, status, action: next.pending ? next.label : null,
    next, outcome, names, origin: record.originIssueKey, purpose: record.purpose,
    updatedAt: record.updatedAt, completed, pending: next.pending,
    decisionPending: ['participate', 'approve'].includes(next.kind), closed };
}

export function requestCounts(records, actorId) {
  const models = records.map((record) => requestModel(record, actorId));
  return { total: models.length, pending: models.filter((item) => item.pending).length,
    ongoing: models.filter((item) => !item.completed && !item.closed).length,
    completed: models.filter((item) => item.completed).length };
}

export function displayDate(value) {
  if (!value || Number.isNaN(Date.parse(value))) return 'Date unavailable';
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
}
