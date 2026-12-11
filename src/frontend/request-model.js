import { findingModel } from './finding-model.js';

// A single presentation model keeps the workspace and issue panel aligned.
// The record remains authoritative; these labels never grant access.
export function requestModel(record, actorId) {
  const owner = record.contributors.find((item) => item.accountId === actorId);
  const completed = record.execution?.status === 'completed';
  const closed = ['cancelled', 'rejected'].includes(record.status);
  const needsContribution = !closed && !completed && owner && !(owner.confirmed ?? Boolean(owner.approval));
  const needsLegacyApproval = !closed && !completed && owner && record.workflowVersion !== 2 &&
    record.status === 'awaiting_approvals' && owner.contribution && !(owner.confirmed ?? Boolean(owner.approval));
  const decisionAction = record.status === 'draft' && record.initiatorAccountId === actorId ? 'Share request'
    : needsLegacyApproval ? 'Review and approve'
      : needsContribution ? 'Confirm and participate' : null;
  let action = decisionAction;
  const outcome = completed ? findingModel(record)?.outcome ?? null : null;
  const execution = record.execution;
  const phase = execution?.status;
  const nextOwner = phase === 'awaiting_server_response' ? record.protocol?.serverAccountId
    : phase === 'awaiting_client_result' || phase === 'awaiting_client_request'
      ? record.protocol?.clientAccountId : !execution ? record.protocol?.clientAccountId : null;
  if (!action && record.status === 'authorized' && !completed && nextOwner === actorId) {
    action = 'Open Datasets and unlock your local vault';
  }
  let status = 'Waiting for participants';
  if (record.status === 'draft') status = 'Draft';
  if (record.status === 'awaiting_approvals') status = 'Waiting for approvals';
  if (record.status === 'authorized') status = nextOwner
    ? `Waiting for ${record.participantProfiles?.[nextOwner] || 'data owner'}` : 'Verification in progress';
  if (record.execution?.status === 'failed' || record.execution?.status === 'expired') status = 'Action required';
  if (completed) status = 'Completed';
  if (closed) status = record.status === 'cancelled' ? 'Cancelled' : 'Declined';
  if (action) status = 'Your action required';
  const names = record.contributors.map((item) => record.participantProfiles?.[item.accountId] || 'Data owner');
  return { id: record.id, title: record.title, status, action, outcome, names,
    origin: record.originIssueKey, purpose: record.purpose, updatedAt: record.updatedAt,
    completed, pending: Boolean(action), decisionPending: Boolean(decisionAction), closed };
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
