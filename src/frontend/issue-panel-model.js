import { requestModel } from './request-model.js';

// The issue panel highlights one request at a time. An action waiting for the
// current person takes priority over a running request, which takes priority
// over a completed or closed request. All inputs are authorized summaries.
export function featuredIssueRequest(records, actorId) {
  const ranked = (records || []).map((record, index) => {
    const model = requestModel(record, actorId);
    const interrupted = ['failed', 'expired'].includes(record.execution?.status) ||
      Boolean(record.execution?.status?.startsWith('awaiting_') && record.execution?.expiresAt &&
        Date.now() >= Date.parse(record.execution.expiresAt));
    const priority = model.pending ? 0 : interrupted ? 1 : !model.closed && !model.completed ? 2
      : model.completed ? 3 : 4;
    return { record, model, interrupted, priority, index };
  });
  ranked.sort((a, b) => a.priority - b.priority || a.index - b.index);
  return ranked[0] || null;
}

export function issuePanelState(featured, analysis) {
  if (featured) {
    if (featured.interrupted) return 'interrupted';
    if (featured.model.completed) return 'completed';
    if (featured.model.closed) return 'closed';
    return featured.record.status === 'authorized' ? 'in-progress' : 'awaiting';
  }
  if (!analysis) return 'unanalysed';
  if (analysis.recommendation?.status === 'supported') return 'opportunity';
  if (analysis.recommendation?.status === 'no-opportunity') return 'no-opportunity';
  return 'needs-context';
}
