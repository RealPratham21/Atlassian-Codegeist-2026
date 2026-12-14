// These constraints belong to the supplier screening template, not to the
// generic collaboration state machine. They are checked again when an owner
// selects a dataset; text shown in the browser is never trusted as policy.
export function supplierRequestDefaults(proposal) {
  if (proposal?.templateId !== 'supplier-employee-conflict-v1' || !proposal.subject?.reference) {
    throw new Error('A supplier reference is required for this proposal.');
  }
  return {
    templateId: proposal.templateId,
    title: proposal.verificationType,
    purpose: proposal.purpose,
    summary: `Screen proposed banking details for supplier ${proposal.subject.reference}.`,
    requirements: [
      { concept: 'Proposed supplier banking identifier', expectedType: 'supplier_banking',
        requiredFilter: { field: 'supplier_reference', operator: 'equals', value: proposal.subject.reference } },
      { concept: 'Active employee payroll banking identifier', expectedType: 'employee_payroll',
        requiredFilter: { field: 'status', operator: 'equals', value: 'active' } },
    ],
    policies: proposal.policies.map((policy) => ({ id: policy.source.id, title: policy.title, url: policy.source.url,
      version: policy.source.version })),
    disclosure: { permittedOutput: 'indicator', restrictions: ['No raw banking identifiers or full records'] },
  };
}

export function validateSupplierContribution(request, position, version, field, filter) {
  if (request.templateId !== 'supplier-employee-conflict-v1') return;
  const required = request.contributors[position].requirement;
  if (![required.expectedType, 'generic_csv'].includes(version.type) || !version.comparisonFields.includes(field)) {
    throw new Error('This dataset does not meet the supplier screening contribution requirement.');
  }
  const expectedField = version.type === 'generic_csv' && position === 0
    ? version.referenceField : required.requiredFilter.field;
  if (!filter || !expectedField || filter.operator !== 'equals' ||
      filter.value !== required.requiredFilter.value || !version.availableFields.includes(filter.field) ||
      (version.type !== 'generic_csv' && filter.field !== expectedField)) {
    throw new Error('Use the required supplier or active employee record filter.');
  }
  // A generic supplier register must filter on its declared record reference.
  // A generic payroll register can choose the CSV field representing status.
  if (version.type === 'generic_csv' && position === 0 && filter.field !== version.referenceField) {
    throw new Error('Filter the generic supplier dataset by its reference field.');
  }
}
