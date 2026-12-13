import { hasConsent } from './collaboration.js';

// Membership entries contain only the information needed to draw a list or
// decide whether to open a request. The full record, activity ledger, evidence
// and protocol envelopes stay behind the authorized detail resolver.
export function requestSummary(record, actorId) {
  const canSeeResult = record.recipientAccountIds.includes(actorId);
  const localContribution = record.contributors.find((item) => item.accountId === actorId)?.contribution;
  const result = record.execution?.result;
  const listResult = result && canSeeResult
    ? record.operation === 'overlap' ? { overlap: result.overlap }
      : record.operation === 'cardinality' ? { count: result.count }
        : { count: result.count, referenceCount: result.references?.length || 0 }
    : null;
  return {
    id: record.id, changeNumber: record.changeNumber, title: record.title,
    summary: record.summary, status: record.status, workflowVersion: record.workflowVersion,
    initiatorAccountId: record.initiatorAccountId,
    originIssueKey: actorId === record.initiatorAccountId ? record.originIssueKey : null,
    updatedAt: record.updatedAt, operation: record.operation, templateId: record.templateId || null,
    recipientAccountIds: record.recipientAccountIds,
    participantProfiles: record.participantProfiles,
    contributors: record.contributors.map((item) => ({ accountId: item.accountId,
      confirmed: hasConsent(record, item), hasContribution: Boolean(item.contribution) })),
    localDataset: localContribution ? { datasetId: localContribution.datasetId,
      version: localContribution.version } : null,
    protocol: record.protocol ? { clientAccountId: record.protocol.clientAccountId,
      serverAccountId: record.protocol.serverAccountId } : null,
    execution: record.execution ? { status: record.execution.status,
      completedAt: record.execution.completedAt || null,
      expiresAt: record.execution.expiresAt || null,
      ...(listResult ? { result: listResult } : {}) } : null,
    lastActivity: record.activity.at(-1) ? { ...record.activity.at(-1) } : null,
  };
}
