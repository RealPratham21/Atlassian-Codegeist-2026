// Product copy is deliberately separate from the generic PSI engine. Only a
// recognized template can attach a business implication; generic requests
// report the authorized calculation without inventing a policy decision.
export function findingModel(record) {
  const result = record.execution?.result;
  if (!result) return null;
  const outcome = record.operation === 'overlap'
    ? result.overlap ? 'Overlap detected' : 'No overlap detected'
    : record.operation === 'cardinality'
      ? `${result.count} matching identifiers`
      : `${result.count} matching identifiers; ${result.references?.length ?? result.referenceCount ?? 0} own-side record references`;
  const positive = record.operation === 'overlap' ? result.overlap : result.count > 0;
  const supplier = record.templateId === 'supplier-employee-conflict-v1';
  return { outcome, appearance: supplier && positive ? 'warning' : 'information',
    implication: supplier
      ? positive ? 'A possible supplier–employee banking conflict needs restricted investigation before the change is approved.'
        : 'No overlap was detected in the approved dataset snapshots. Continue the normal supplier review; this does not grant clearance.'
      : 'Review this calculation against the request purpose and applicable policies before taking a business action.',
    nextAction: supplier && positive ? 'Arrange a restricted compliance review.'
      : 'Record a reviewer decision when the business review is complete.' };
}
