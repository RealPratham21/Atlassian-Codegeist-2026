import { requestModel } from './request-model.js';

// Dashboard figures are derived from the same authorized, bounded request
// summaries used by the rest of the workspace. No detail or audit read is
// needed to draw the overview.
export function dashboardModel(records, actorId) {
  const entries = records.map((record) => ({ record, model: requestModel(record, actorId) }));
  const pending = entries.filter(({ model }) => model.pending).sort((a, b) => {
    const priority = { participate: 0, approve: 0, share: 1, unlock: 2, restore: 2, compute: 2 };
    return (priority[a.model.next.kind] ?? 3) - (priority[b.model.next.kind] ?? 3) ||
      b.record.updatedAt.localeCompare(a.record.updatedAt);
  });
  const active = entries.filter(({ model }) => !model.completed && !model.closed);
  const completed = entries.filter(({ model }) => model.completed);
  const status = [
    { label: 'Draft', value: entries.filter(({ record }) => record.status === 'draft').length },
    { label: 'Waiting for owners', value: entries.filter(({ record }) =>
      ['awaiting_contributions', 'awaiting_approvals'].includes(record.status)).length },
    { label: 'Computing', value: entries.filter(({ record, model }) =>
      record.status === 'authorized' && !model.completed).length },
    { label: 'Completed', value: completed.length },
    { label: 'Closed', value: entries.filter(({ model }) => model.closed).length },
  ].filter((item) => item.value > 0);
  const findings = completed.filter(({ model }) => model.outcome);
  const outcomes = [
    { label: 'Overlap or matches', value: findings.filter(({ record }) =>
      record.operation === 'overlap' ? record.execution.result.overlap : record.execution.result.count > 0).length },
    { label: 'No overlap', value: findings.filter(({ record }) =>
      record.operation === 'overlap' ? !record.execution.result.overlap : record.execution.result.count === 0).length },
  ].filter((item) => item.value > 0);
  const activity = entries.map(({ record }) => record.lastActivity?.at).filter((at) => at && !Number.isNaN(Date.parse(at)));
  const days = [...new Set(activity.map((at) => at.slice(0, 10)))].sort();
  const trend = days.length >= 3 && activity.length >= 4 ? days.slice(-7).map((day) => ({
    day, events: activity.filter((at) => at.startsWith(day)).length,
  })) : [];
  return { active, pending, completed, findings, status, outcomes, trend,
    recent: entries.slice(0, 5), recentFindings: findings.slice(0, 3) };
}
