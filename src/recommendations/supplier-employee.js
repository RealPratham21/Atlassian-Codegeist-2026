/**
 * @typedef {Object} VerificationProposal
 * @property {string} templateId
 * @property {Object} origin - The Jira source for the analyzed work item.
 * @property {string} verificationType
 * @property {string} purpose
 * @property {Object|null} subject - Supplier name/code only when found in Jira text.
 * @property {Array<Object>} participants - Roles, discovered departments, and unresolved owners.
 * @property {Array<Object>} datasets
 * @property {Array<Object>} approvals
 * @property {Object} disclosure
 * @property {Array<Object>} policies
 * @property {Array<Object>} dependencies
 * @property {Array<string>} missingInformation
 * @property {Array<Object>} evidence
 */

const SUPPLIER = /\b(supplier|vendor)\b/i;
const BANK = /\b(bank|banking|account details|payment details)\b/i;
const CHANGE = /\b(change|changed|update|updated|amend|amendment|new)\b/i;
const EMPLOYEE = /\b(employee|payroll|staff)\b/i;
const SCREEN = /\b(screen|screening|match|matching|compare|comparison|cross.check|overlap|conflict)\b/i;

const ROLE_TERMS = {
  supplier: /\b(payable|procurement|supplier|finance)\b/i,
  payroll: /\b(payroll|people operations|human resources)\b/i,
  compliance: /\b(compliance|risk)\b/i,
};

function excerpt(text, pattern) {
  const value = String(text || '');
  const match = pattern.exec(value);
  if (!match) return value.slice(0, 180);
  const start = Math.max(0, match.index - 65);
  return value.slice(start, Math.min(value.length, match.index + 145)).trim();
}

function policyFacts(policies) {
  return policies.map((policy) => {
    const text = `${policy.title} ${policy.text}`;
    const prohibited = /\b(?:must not|do not|never|prohibit(?:ed)?)\b(?:\s+\w+){0,7}\s+\b(?:screen|match|compare)\b/i.test(text);
    return {
      ...policy,
      supplierBank: SUPPLIER.test(text) && BANK.test(text),
      screening: SUPPLIER.test(text) && EMPLOYEE.test(text) && SCREEN.test(text) && !prohibited,
      approvals: /\b(independent|separate|approval|authorize|authorisation|authorization)\b/i.test(text),
      disclosure: /\b(raw|confidential|disclos|restrict|minimum necessary)\b/i.test(text),
      hold: /\b(hold|suspend|investigat|escalat)\b/i.test(text),
      excerpt: excerpt(policy.text, /\b(screen|conflict|match|compare|bank|approval)\b/i),
    };
  });
}

function departmentFor(role, context, facts) {
  const pattern = ROLE_TERMS[role];
  const graphTeam = context.teams.find((team) => pattern.test(team.displayName || ''));
  if (graphTeam) return { name: graphTeam.displayName, source: graphTeam.source, teamAri: graphTeam.id };
  // Match a role phrase only when the actual policy text contains it. The
  // matched spelling is returned, so organization names are not invented.
  const phrases = role === 'supplier' ? [/\bAccounts Payable\b/, /\bProcurement(?: Operations)?\b/] :
    role === 'payroll' ? [/\bPayroll Operations\b/, /\bPeople Operations\b/, /\bPayroll\b/] :
      [/\bCompliance\s*(?:&|and)\s*Risk\b/, /\bCompliance\b/];
  for (const fact of facts) {
    for (const phrase of phrases) {
      const match = phrase.exec(fact.text);
      if (match) return { name: match[0].replace(/^'|'$/g, ''), source: fact.source, teamAri: null };
    }
  }
  return { name: null, source: null, teamAri: null };
}

function supplierSubject(issue) {
  const text = `${issue.summary} ${issue.description}`;
  const codeMatch = /\b(?:VND|SUP)[-_]?\d{2,}\b/i.exec(text);
  if (!codeMatch) return null;
  const before = text.slice(Math.max(0, codeMatch.index - 100), codeMatch.index);
  const nameMatch = /([A-Z][A-Za-z0-9&.'-]+(?:\s+[A-Z][A-Za-z0-9&.'-]+){1,4})\s*\(?\s*$/.exec(before);
  return { name: nameMatch?.[1] || null, reference: codeMatch[0], source: issue.source };
}

function publicPolicy(fact) {
  return { title: fact.title, source: fact.source, evidenceExcerpt: fact.excerpt };
}

export function validateProposal(proposal) {
  if (!proposal || proposal.templateId !== 'supplier-employee-conflict-v1') throw new Error('Invalid proposal template.');
  if (!proposal.origin?.key || !proposal.origin?.source?.url) throw new Error('Proposal needs a Jira source.');
  if (!proposal.policies?.length || proposal.policies.some((policy) =>
    !policy.source?.url || !Number.isInteger(policy.source.version))) {
    throw new Error('Proposal needs versioned policy sources.');
  }
  if (proposal.participants?.length !== 3 || proposal.datasets?.length !== 2 ||
      proposal.approvals?.length !== 2 || !proposal.disclosure?.permittedOutputs?.length) {
    throw new Error('Proposal is missing required screening controls.');
  }
  if (proposal.participants.some((item) => item.dataOwnerAccountId !== null)) {
    throw new Error('Unverified data owners cannot be assigned.');
  }
  return proposal;
}

export function recommendSupplierEmployee(context) {
  const issueText = [context.issue.summary, context.issue.description, ...context.issue.labels].join(' ');
  const hasSupplier = SUPPLIER.test(issueText);
  const hasBank = BANK.test(issueText);
  const hasChange = CHANGE.test(issueText);
  if (!hasSupplier && !hasBank) {
    return { status: 'no-opportunity', reason: 'No built-in supplier banking screening opportunity was found. A different confidential comparison can still be prepared if the business purpose and owners are known.' };
  }
  if (!(hasSupplier && hasBank && hasChange)) {
    return { status: 'insufficient-context', reason: 'The work item does not clearly establish a supplier bank-detail change.', missingInformation: ['Confirm the supplier banking change in the Jira work item.'] };
  }
  const facts = policyFacts(context.policies);
  const screening = facts.filter((fact) => fact.screening);
  if (!screening.length) {
    return {
      status: 'insufficient-context',
      reason: 'No accessible, versioned policy was found that supports supplier–employee screening.',
      missingInformation: ['Find an applicable screening policy in NTOPS or confirm that none applies.'],
    };
  }
  const applicable = facts.filter((fact) => fact.screening || fact.supplierBank || fact.approvals || fact.disclosure)
    .slice(0, 5);
  const supplier = departmentFor('supplier', context, applicable);
  const payroll = departmentFor('payroll', context, applicable);
  const compliance = departmentFor('compliance', context, applicable);
  const subject = supplierSubject(context.issue);
  const missingInformation = [];
  if (!subject) missingInformation.push('Confirm the supplier name and reference in the Jira work item.');
  else if (!subject.name) missingInformation.push('Confirm the supplier name associated with the cited reference.');
  for (const [role, department] of [['supplier data owner', supplier], ['payroll data owner', payroll], ['compliance reviewer', compliance]]) {
    if (!department.name) missingInformation.push(`Identify the ${role} department.`);
  }
  missingInformation.push('Confirm named data owners and the compliance reviewer before any request or access is granted.');
  const policySources = applicable.map(publicPolicy);
  const proposal = {
    templateId: 'supplier-employee-conflict-v1',
    origin: { key: context.issue.key, summary: context.issue.summary, source: context.issue.source },
    verificationType: 'Supplier–employee banking conflict screening',
    purpose: 'Check whether proposed supplier banking details overlap active employee payroll banking details before the supplier change is released.',
    subject,
    participants: [
      { role: 'supplier-data-owner', department: supplier.name, departmentSource: supplier.source, dataOwnerAccountId: null, teamAri: supplier.teamAri },
      { role: 'payroll-data-owner', department: payroll.name, departmentSource: payroll.source, dataOwnerAccountId: null, teamAri: payroll.teamAri },
      { role: 'compliance-reviewer', department: compliance.name, departmentSource: compliance.source, dataOwnerAccountId: null, teamAri: compliance.teamAri },
    ],
    datasets: [
      { ownerRole: 'supplier-data-owner', type: 'Proposed supplier banking change', fields: ['normalized banking identifier'], selection: 'Only the supplier and proposed change cited by the originating work item' },
      { ownerRole: 'payroll-data-owner', type: 'Active employee payroll banking register', fields: ['normalized banking identifier'], selection: 'Active employees only, using an approved snapshot' },
    ],
    approvals: [
      { ownerRole: 'supplier-data-owner', decision: 'Independent authorization required before that owner contributes data' },
      { ownerRole: 'payroll-data-owner', decision: 'Independent authorization required before that owner contributes data' },
    ],
    disclosure: {
      permittedOutputs: ['Proposed overlap/no-overlap indicator only'],
      restrictions: ['No raw banking identifiers or full records in findings', 'Recipients require explicit authorization'],
      status: 'proposed; subject to policy and owner approval',
    },
    policies: policySources,
    dependencies: context.dependencies.map((item) => ({
      key: item.key, relation: item.relation, summary: item.summary, status: item.status, source: item.source,
    })),
    consequences: facts.filter((fact) => fact.hold && fact.screening).map((fact) => ({
      text: `Policy wording on investigation or hold: ${excerpt(fact.text, /\b(hold|suspend|investigat|escalat)\b/i)}`,
      source: fact.source,
    })),
    missingInformation,
    evidence: [
      { claim: 'The originating work item describes a supplier banking change.', source: context.issue.source },
      ...screening.map((fact) => ({ claim: `Screening policy: ${fact.title}`, source: fact.source })),
    ],
    authorizationStatus: 'draft-only',
  };
  return {
    status: 'supported',
    reason: `The work item describes a supplier banking change and ${screening[0].title} supports cross-dataset screening.`,
    proposal: validateProposal(proposal),
  };
}
