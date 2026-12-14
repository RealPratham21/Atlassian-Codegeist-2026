import { createHash, randomUUID } from 'node:crypto';
import { validateSupplierContribution } from '../recommendations/supplier-request.js';
import { requestSummary } from './request-summary.js';

const STATES = ['draft', 'awaiting_contributions', 'awaiting_approvals', 'authorized', 'rejected', 'cancelled'];
const OUTPUTS = ['indicator', 'count', 'client_references'];
const OPERATION_OUTPUT = { overlap: 'indicator', cardinality: 'count',
  matched_references: 'client_references' };
const NORMALIZATIONS = ['identifier-v1', 'exact-v1'];
const MAX_ACTIVITY = 100;
const executionKeys = (record) => record.execution?.sessionId
  ? ['request', 'setup', 'response'].map((kind) => `psi:${record.id}:${record.execution.sessionId}:${kind}`) : [];

function text(value, max = 500, required = false) {
  if (typeof value !== 'string' || value.length > max || (required && !value.trim())) throw new Error('Enter valid request details.');
  return value.trim();
}
function ids(value, max = 5) {
  if (!Array.isArray(value) || value.length > max || value.some((id) => typeof id !== 'string' || !id || id.length > 150)) {
    throw new Error('Select valid participants.');
  }
  return [...new Set(value)];
}
function recipients(record) {
  return [...new Set([record.initiatorAccountId, ...record.contributors.map((item) => item.accountId),
    ...record.reviewerAccountIds, ...record.recipientAccountIds])];
}
function visibleAccounts(record) {
  // A draft is private to its initiator. Explicit invitation is the point
  // where selected people can read the initiator-approved shared summary.
  return record.status === 'draft' ? [record.initiatorAccountId] : recipients(record);
}
function event(record, actor, type, at) {
  return [...record.activity, { actorAccountId: actor, type, at, revision: record.revision }].slice(-MAX_ACTIVITY);
}
function cleanFilter(value, availableFields) {
  if (!value) return null;
  if (value.operator !== 'equals' || !availableFields.includes(value.field)) throw new Error('Select a valid record filter.');
  return { field: value.field, operator: 'equals', value: text(value.value, 80, true) };
}
function scope(record) {
  // The digest binds both decisions to the same explicit, reviewable scope.
  // It is an integrity label for approvals, never a cryptographic PSI input.
  return { revision: record.revision, purpose: record.purpose, operation: record.operation,
    summary: record.summary, contributors: record.contributors.map((item) => ({
      accountId: item.accountId, requirement: item.requirement, contribution: item.contribution,
    })), reviewerAccountIds: record.reviewerAccountIds, recipientAccountIds: record.recipientAccountIds,
    disclosure: record.disclosure, policies: record.policies, protocol: record.protocol || null };
}
// Forge storage may return JSON object keys in a different order. Hashing raw
// JSON.stringify output made a saved owner decision appear invalid on the
// next read. Sort object keys recursively while keeping array order intact.
function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort()
    .filter((key) => value[key] !== undefined).map((key) => [key, canonical(value[key])]));
  return value;
}
const hash = (value, stable = true) => createHash('sha256')
  .update(JSON.stringify(stable ? canonical(value) : value)).digest('hex');
function scopeDigest(record) {
  // Existing legacy approvals keep their original digest format. New workflow
  // requests use the order-independent format for every later PSI transition.
  return hash(scope(record), record.workflowVersion === 2);
}
function consentScope(record) {
  // Phase 6.5 consent binds the immutable shared scope. Contributions are
  // deliberately excluded: the first owner can consent before the second
  // owner selects a dataset without invalidating the first decision.
  return { purpose: record.purpose, operation: record.operation,
    summary: record.summary, contributors: record.contributors.map((item) => ({
      accountId: item.accountId, requirement: item.requirement,
    })), reviewerAccountIds: record.reviewerAccountIds,
    recipientAccountIds: record.recipientAccountIds, disclosure: record.disclosure,
    policies: record.policies, protocol: record.protocol };
}
export function consentScopeDigest(record) { return hash(consentScope(record)); }
export const contributionDigest = (contribution) => hash(contribution);
export function hasConsent(record, item) {
  // Unversioned decisions were created before canonical hashing. Preserve
  // those that still validate in their original field order. Decisions that
  // cannot be verified require the owner to confirm the exact scope again.
  if (!item.contribution || !item.approval || item.approval.accountId !== item.accountId) return false;
  if (record.workflowVersion !== 2) return item.approval.revision === record.revision &&
    item.approval.scopeDigest === scopeDigest(record);
  if (item.approval.scopeDigest === consentScopeDigest(record) &&
      item.approval.contributionDigest === contributionDigest(item.contribution)) return true;
  return !item.approval.digestVersion &&
    item.approval.scopeDigest === hash(consentScope(record), false) &&
    item.approval.contributionDigest === hash(item.contribution, false);
}
function requireAccess(record, actor) {
  if (!record || !visibleAccounts(record).includes(actor)) throw new Error('Resource unavailable.');
}
function requireInitiator(record, actor) {
  requireAccess(record, actor);
  if (record.initiatorAccountId !== actor) throw new Error('Only the initiator can change this request.');
}
function requireOpen(record) {
  if (['rejected', 'cancelled'].includes(record.status)) throw new Error('This request is closed.');
}
function requireFresh(record, expectedChangeNumber) {
  if (!Number.isSafeInteger(expectedChangeNumber) || record.changeNumber !== expectedChangeNumber) {
    throw new Error('Request changed. Refresh and review the latest revision.');
  }
}
function publicRecord(record, actor) {
  const copy = structuredClone(record);
  copy.scopeDigest = scopeDigest(record);
  copy.readyForComputation = false;
  // An approval object can outlive the exact scope it approved. Expose the
  // validated decision, so the UI can offer reconfirmation instead of hiding
  // the owner's action merely because an old object still exists.
  copy.contributors = copy.contributors.map((item, index) => ({ ...item,
    confirmed: hasConsent(record, record.contributors[index]) }));
  if (copy.execution?.result && !record.recipientAccountIds.includes(actor)) {
    delete copy.execution.result;
  }
  if (copy.evidence?.result && !record.recipientAccountIds.includes(actor)) delete copy.evidence.result;
  if (!record.recipientAccountIds.includes(actor) && !record.reviewerAccountIds.includes(actor)) {
    copy.reviewDecisions = (copy.reviewDecisions || []).map(({ version, decision, at }) =>
      ({ version, decision, at }));
    delete copy.reviewLinks;
  }
  if (copy.execution && ![record.protocol?.clientAccountId, record.protocol?.serverAccountId].includes(actor)) {
    delete copy.execution.clientSize;
  }
  // Only the initiator sees the Jira origin. Other participants receive an
  // approved collaboration summary, never the issue title or description.
  if (actor !== record.initiatorAccountId) {
    copy.originIssueKey = null;
    if (copy.evidence) copy.evidence.originIssueKey = null;
  }
  return copy;
}

export function createCollaborationService({ store, datasets, jira, graph, createId = randomUUID,
  now = () => new Date().toISOString() }) {
  async function present(record, actor) {
    // Keep the stored status aligned with the validated decisions. Earlier
    // order-dependent digests can leave a request pending after both owners
    // confirmed, or label a request authorized when a decision no longer
    // validates. A completed finding remains historical and is not rewritten.
    const bothConfirmed = record.contributors.every((item) => hasConsent(record, item));
    const shouldAuthorize = record.workflowVersion === 2 &&
      record.status === 'awaiting_contributions' && bothConfirmed;
    const shouldReconfirm = record.workflowVersion === 2 && record.status === 'authorized' &&
      !bothConfirmed && record.execution?.status !== 'completed';
    if (shouldAuthorize || shouldReconfirm) {
      const updated = bump(record, 'system', shouldAuthorize ? 'authorization_reconciled' : 'authorization_invalidated',
        { status: shouldAuthorize ? 'authorized' : 'awaiting_contributions',
          ...(shouldReconfirm ? { execution: null } : {}) });
      try { await persist(record, updated, shouldReconfirm ? executionKeys(record) : []); record = updated; }
      catch (error) {
        if (!/Request changed/.test(error.message || '')) throw error;
        record = await store.get(record.id);
      }
    }
    requireAccess(record, actor);
    const copy = publicRecord(record, actor);
    if (record.status !== 'authorized' || !record.protocol) return copy;
    try {
      // Registration can be archived after approval. Recheck the exact
      // versions whenever a client reads an authorized request.
      for (const item of record.contributors) {
        const { version } = await datasets.inspectVersion({ accountId: item.accountId,
          id: item.contribution.datasetId, version: item.contribution.version });
        if (version.commitment !== item.contribution.commitment) return copy;
      }
      copy.readyForComputation = true;
    } catch { /* A missing or archived snapshot makes readiness false. */ }
    return copy;
  }
  async function resolveUsers(accountIds) {
    const unique = [...new Set(accountIds)];
    if (unique.length > 12) throw new Error('Too many request participants.');
    return Promise.all(unique.map((accountId) => jira.getUser(accountId)));
  }
  async function persist(previous, updated, deletes = []) {
    await store.update(previous, updated, visibleAccounts(previous), visibleAccounts(updated), [], deletes);
    return updated;
  }
  async function load(id, actor) {
    const record = await store.get(id);
    requireAccess(record, actor);
    return record;
  }
  function bump(previous, actor, kind, changes, material = false) {
    const record = { ...previous, ...changes, changeNumber: previous.changeNumber + 1,
      revision: previous.revision + (material ? 1 : 0), updatedAt: now() };
    if (material && !(previous.workflowVersion === 2 && kind === 'participated')) {
      record.contributors = record.contributors.map((item) => ({ ...item, approval: null }));
      if (previous.status !== 'draft') record.status = previous.workflowVersion === 2
        ? 'awaiting_contributions'
        : record.contributors.every((item) => item.contribution)
          ? 'awaiting_approvals' : 'awaiting_contributions';
    }
    record.activity = event(record, actor, kind, record.updatedAt);
    return record;
  }
  async function checkedContribution(record, position, accountId, selection) {
    if (!selection || !Number.isSafeInteger(selection.version)) throw new Error('Select a dataset version.');
    const { dataset, version } = await datasets.inspectVersion({ accountId,
      id: selection.datasetId, version: selection.version });
    const comparisonField = text(selection.comparisonField, 50, true);
    if (!version.availableFields.includes(comparisonField) || !version.comparisonFields.includes(comparisonField)) {
      throw new Error('Select the registered comparison field.');
    }
    if (record.operation === 'matched_references' &&
        (version.referenceField || (version.type === 'supplier_banking' ? 'supplier_reference'
          : version.type === 'employee_payroll' ? 'employee_reference' : null)) === comparisonField) {
      throw new Error('A record reference cannot be the comparison identifier.');
    }
    const normalization = selection.normalization || version.normalization || 'identifier-v1';
    if (!NORMALIZATIONS.includes(normalization) || normalization !== (version.normalization || 'identifier-v1')) {
      throw new Error('Use the dataset version’s registered normalization.');
    }
    const recordFilter = cleanFilter(selection.recordFilter, version.availableFields);
    validateSupplierContribution(record, position, version, comparisonField, recordFilter);
    return { datasetId: dataset.id, datasetType: dataset.type, version: version.version,
      commitment: version.commitment, comparisonField, normalization,
      snapshotFilter: version.recordFilter || null, recordFilter,
      selectedCount: version.selectedCount };
  }
  return {
    async create({ accountId, input, originIssueKey = null, template = null, draftOnly = false }) {
      if (!input || typeof input !== 'object') throw new Error('Enter request details.');
      if (draftOnly && input.selfSelection) throw new Error('A private draft cannot authorize a contribution.');
      const owners = ids(input.ownerAccountIds, 2);
      if (owners.length !== 2) throw new Error('Select two different data owners.');
      const reviewers = ids(input.reviewerAccountIds || []);
      const resultRecipients = ids(input.recipientAccountIds || []);
      const operation = input.operation;
      if (!OPERATION_OUTPUT[operation]) throw new Error('Select a verification operation.');
      const permittedOutput = input.permittedOutput || OPERATION_OUTPUT[operation];
      if (!OUTPUTS.includes(permittedOutput) || permittedOutput !== OPERATION_OUTPUT[operation]) {
        throw new Error('The permitted output must match the operation.');
      }
      if (!resultRecipients.length) throw new Error('Select at least one authorized result recipient.');
      const profiles = await resolveUsers([...owners, ...reviewers, ...resultRecipients]);
      const defaults = template || {};
      const requirements = owners.map((_, index) => ({
        concept: text(input.requirements?.[index]?.concept || defaults.requirements?.[index]?.concept || '', 120, true),
        ...(defaults.requirements?.[index]?.expectedType ? { expectedType: defaults.requirements[index].expectedType,
          requiredFilter: defaults.requirements[index].requiredFilter } : {}),
      }));
      const timestamp = now();
      const workflowVersion = input.workflowVersion === 2 ? 2 : 1;
      const clientAccountId = workflowVersion === 2
        ? (input.clientAccountId || owners.find((id) => resultRecipients.includes(id))) : null;
      if (workflowVersion === 2 && (!owners.includes(clientAccountId) || !resultRecipients.includes(clientAccountId))) {
        throw new Error('Select a data owner who is authorized to receive the result.');
      }
      const protocol = workflowVersion === 2 ? {
        name: 'openmined-psi-cardinality-v1', clientAccountId,
        serverAccountId: owners.find((id) => id !== clientAccountId),
        disclosure: operation === 'matched_references'
          ? 'Computing owner learns matching positions in their own dataset, the exact count and responding set size. Responding owner learns computing set size. No responding-owner rows are revealed.'
          : 'Computing owner learns the exact intersection count and responding set size. Responding owner learns the computing set size.',
      } : null;
      const record = { id: createId(), changeNumber: 1, revision: 1,
        title: text(input.title || defaults.title || '', 120, true),
        purpose: text(input.purpose || defaults.purpose || '', 1000, true),
        summary: text(input.summary || defaults.summary || '', 500, true),
        initiatorAccountId: accountId, originIssueKey,
        participantProfiles: Object.fromEntries(profiles.map((user) => [user.accountId, user.displayName])),
        templateId: defaults.templateId || null, workflowVersion, operation, protocol, execution: null,
        contributors: owners.map((owner, index) => ({ accountId: owner, requirement: requirements[index],
          contribution: null, approval: null })),
        reviewerAccountIds: reviewers.filter((id) => !owners.includes(id)),
        recipientAccountIds: resultRecipients,
        policies: (defaults.policies || []).map((policy) => ({ ...(policy.id ? { id: text(policy.id, 80, true) } : {}),
          title: text(policy.title, 150, true),
          url: text(policy.url, 500, true), version: policy.version })),
        disclosure: { permittedOutput, restrictions: [
          ...(defaults.disclosure?.restrictions || []),
          ...((input.restrictions || []).filter((item) => typeof item === 'string').slice(0, 5).map((item) => text(item, 200, true))),
        ] },
        // Rovo prepares a private, reviewable draft. The initiator must use
        // the existing Share request control before owners can see it.
        status: draftOnly || workflowVersion !== 2 ? 'draft' : 'awaiting_contributions', createdAt: timestamp, updatedAt: timestamp,
        activity: [{ actorAccountId: accountId, type: 'created', at: timestamp, revision: 1 }] };
      if (workflowVersion === 2 && input.selfSelection) {
        const position = record.contributors.findIndex((item) => item.accountId === accountId);
        if (position < 0) throw new Error('Only a selected data owner can contribute during creation.');
        const contribution = await checkedContribution(record, position, accountId, input.selfSelection);
        record.contributors[position] = { ...record.contributors[position], contribution,
          approval: { accountId, digestVersion: 2, scopeDigest: consentScopeDigest(record),
            contributionDigest: contributionDigest(contribution), at: timestamp } };
        record.activity.push({ actorAccountId: accountId, type: 'participated', at: timestamp, revision: 1 });
      }
      await store.create(record, visibleAccounts(record));
      return present(record, accountId);
    },
    async list({ accountId, issueKey = null }) {
      const records = await Promise.all((await store.idsFor(accountId)).map((id) => store.get(id)));
      return Promise.all(records.filter((record) => record && visibleAccounts(record).includes(accountId) &&
        (!issueKey || record.originIssueKey === issueKey))
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).map((record) => present(record, accountId)));
    },
    async summaries({ accountId, issueKey = null }) {
      // Older installations have membership entries with an ID only. Read
      // those records once until their next mutation writes a projection.
      // Every current entry can be listed with one narrow KVS query page.
      if (!store.summariesFor) return (await this.list({ accountId, issueKey }))
        .map((record) => requestSummary(record, accountId));
      const entries = await store.summariesFor(accountId);
      const summaries = await Promise.all(entries.map(async (entry) => {
        if (entry.summary) return entry.summary;
        const record = await store.get(entry.id);
        if (!record || !visibleAccounts(record).includes(accountId)) return null;
        return requestSummary(await present(record, accountId), accountId);
      }));
      return summaries.filter((item) => item && (!issueKey || item.originIssueKey === issueKey))
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    },
    async read({ accountId, id }) { return present(await load(id, accountId), accountId); },
    async invite({ accountId, id, expectedChangeNumber }) {
      const previous = await load(id, accountId); requireInitiator(previous, accountId); requireFresh(previous, expectedChangeNumber);
      if (previous.status !== 'draft') throw new Error('Only drafts can be invited.');
      const updated = bump(previous, accountId, 'invited', { status: 'awaiting_contributions' });
      await persist(previous, updated); return present(updated, accountId);
    },
    async revise({ accountId, id, expectedChangeNumber, input }) {
      const previous = await load(id, accountId); requireInitiator(previous, accountId); requireOpen(previous);
      requireFresh(previous, expectedChangeNumber);
      if (previous.execution?.status === 'completed') throw new Error('Completed evidence is immutable. Create a new verification request.');
      if (previous.execution && ['awaiting_client_request', 'awaiting_server_response', 'awaiting_client_result'].includes(previous.execution.status) &&
          Date.now() < Date.parse(previous.execution.expiresAt)) throw new Error('End the active computation before revising its scope.');
      const reviewers = ids(input.reviewerAccountIds || previous.reviewerAccountIds);
      const resultRecipients = ids(input.recipientAccountIds || previous.recipientAccountIds);
      const ownerIds = previous.status === 'draft' && input.ownerAccountIds
        ? ids(input.ownerAccountIds, 2) : previous.contributors.map((item) => item.accountId);
      if (ownerIds.length !== 2 || !resultRecipients.length) throw new Error('Two owners and a recipient are required.');
      const profiles = await resolveUsers([...ownerIds, ...reviewers, ...resultRecipients]);
      const operation = input.operation || previous.operation;
      const permittedOutput = input.permittedOutput || previous.disclosure.permittedOutput;
      if (!OPERATION_OUTPUT[operation] || permittedOutput !== OPERATION_OUTPUT[operation]) {
        throw new Error('The output must match the operation.');
      }
      const changed = { participantProfiles: { ...previous.participantProfiles,
        ...Object.fromEntries(profiles.map((user) => [user.accountId, user.displayName])) },
        title: text(input.title || previous.title, 120, true),
        purpose: text(input.purpose || previous.purpose, 1000, true),
        summary: text(input.summary || previous.summary, 500, true), operation,
        reviewerAccountIds: reviewers.filter((id) => !ownerIds.includes(id)),
        recipientAccountIds: resultRecipients,
        protocol: previous.workflowVersion === 2
          ? (() => { const clientAccountId = ownerIds.find((id) => resultRecipients.includes(id));
            if (!clientAccountId) throw new Error('A contributing owner must be a result recipient.');
            return { name: 'openmined-psi-cardinality-v1', clientAccountId,
              serverAccountId: ownerIds.find((id) => id !== clientAccountId),
              disclosure: operation === 'matched_references'
                ? 'Computing owner learns matching positions in their own dataset, the exact count and responding set size. Responding owner learns computing set size. No responding-owner rows are revealed.'
                : 'Computing owner learns the exact intersection count and responding set size. Responding owner learns the computing set size.' }; })()
          : previous.protocol && resultRecipients.includes(previous.protocol.clientAccountId)
            ? previous.protocol : null,
        execution: null,
        disclosure: { permittedOutput, restrictions: [
          ...(previous.templateId === 'supplier-employee-conflict-v1' ? ['No raw banking identifiers or full records'] : []),
          ...(Array.isArray(input.restrictions)
            ? input.restrictions.slice(0, 5).map((item) => text(item, 200, true)) : previous.disclosure.restrictions),
        ].filter((item, index, all) => all.indexOf(item) === index) },
        contributors: previous.contributors.map((item, index) => ({ ...item,
          accountId: ownerIds[index], contribution: ownerIds[index] === item.accountId ? item.contribution : null,
          requirement: {
          ...item.requirement,
          concept: text(input.requirements?.[index]?.concept || item.requirement.concept, 120, true),
        } })) };
      const material = previous.workflowVersion !== 2 ||
        consentScopeDigest({ ...previous, ...changed }) !== consentScopeDigest(previous);
      if (!material) changed.execution = previous.execution;
      const updated = bump(previous, accountId, 'revised', changed, material);
      await persist(previous, updated, material ? executionKeys(previous) : []); return present(updated, accountId);
    },
    async contribute({ accountId, id, expectedChangeNumber, selection }) {
      const previous = await load(id, accountId); requireOpen(previous); requireFresh(previous, expectedChangeNumber);
      if (previous.execution && !['failed', 'expired'].includes(previous.execution.status)) {
        throw new Error('Revise and reapprove the request before changing a computed contribution.');
      }
      if (!['awaiting_contributions', 'awaiting_approvals', 'authorized'].includes(previous.status)) {
        throw new Error('The request has not been invited.');
      }
      const position = previous.contributors.findIndex((item) => item.accountId === accountId);
      if (position < 0) throw new Error('Only a selected data owner can contribute.');
      const contribution = await checkedContribution(previous, position, accountId, selection);
      if (previous.workflowVersion === 2) {
        const item = previous.contributors[position];
        if (item.approval && hasConsent(previous, item)) throw new Error('You already confirmed this contribution.');
        const other = previous.contributors[1 - position];
        if (other.contribution && other.contribution.normalization !== contribution.normalization) {
          throw new Error('The selected datasets use incompatible normalization.');
        }
        const approval = { accountId, digestVersion: 2, scopeDigest: consentScopeDigest(previous),
          contributionDigest: contributionDigest(contribution), at: now() };
        const contributors = previous.contributors.map((entry, index) => index === position
          ? { ...entry, contribution, approval } : entry);
        const authorized = contributors.every((entry) => hasConsent({ ...previous, contributors }, entry));
        const updated = bump(previous, accountId, 'participated', { contributors, execution: null,
          status: authorized ? 'authorized' : 'awaiting_contributions' }, true);
        await persist(previous, updated, executionKeys(previous)); return present(updated, accountId);
      }
      const contributors = previous.contributors.map((item, index) => index === position
        ? { ...item, contribution, approval: null } : item);
      const updated = bump(previous, accountId, 'contributed', { contributors, execution: null }, true);
      if (updated.status !== 'draft') updated.status = contributors.every((item) => item.contribution)
        ? 'awaiting_approvals' : 'awaiting_contributions';
      await persist(previous, updated, executionKeys(previous)); return present(updated, accountId);
    },
    async approve({ accountId, id, expectedChangeNumber, expectedRevision, expectedDigest }) {
      const previous = await load(id, accountId); requireFresh(previous, expectedChangeNumber);
      if (previous.workflowVersion === 2) throw new Error('Participation already includes authorization.');
      if (previous.status !== 'awaiting_approvals' || !previous.contributors.every((item) => item.contribution)) {
        throw new Error('Both contributions must be finalized before approval.');
      }
      const position = previous.contributors.findIndex((item) => item.accountId === accountId);
      if (position < 0) throw new Error('Only a data owner can approve.');
      if (previous.contributors[position].approval) throw new Error('You already approved this revision.');
      const digest = scopeDigest(previous);
      if (expectedRevision !== previous.revision || expectedDigest !== digest) {
        throw new Error('The scope changed. Refresh and review it before approving.');
      }
      if (previous.contributors[0].contribution.normalization !== previous.contributors[1].contribution.normalization) {
        throw new Error('The contributions use incompatible normalization.');
      }
      // An archived version must not become authorized simply because it was
      // active when selected. Each owner can inspect only their own record.
      for (const item of previous.contributors) {
        await datasets.inspectVersion({ accountId: item.accountId, id: item.contribution.datasetId,
          version: item.contribution.version });
      }
      const contributors = previous.contributors.map((item, index) => index === position ? {
        ...item, approval: { accountId, revision: previous.revision, scopeDigest: digest, at: now() },
      } : item);
      const authorized = contributors.every((item) => item.approval?.revision === previous.revision &&
        item.approval.scopeDigest === digest);
      const updated = bump(previous, accountId, authorized ? 'authorized' : 'approved',
        { contributors, status: authorized ? 'authorized' : 'awaiting_approvals' });
      await persist(previous, updated); return present(updated, accountId);
    },
    async reject({ accountId, id, expectedChangeNumber }) {
      const previous = await load(id, accountId); requireOpen(previous); requireFresh(previous, expectedChangeNumber);
      if (!['awaiting_contributions', 'awaiting_approvals'].includes(previous.status) ||
          !previous.contributors.some((item) => item.accountId === accountId && !item.approval)) {
        throw new Error('Only an invited data owner can decline.');
      }
      const updated = bump(previous, accountId, 'rejected', { status: 'rejected' });
      await persist(previous, updated); return present(updated, accountId);
    },
    async cancel({ accountId, id, expectedChangeNumber }) {
      const previous = await load(id, accountId); requireInitiator(previous, accountId); requireOpen(previous);
      requireFresh(previous, expectedChangeNumber);
      if (previous.execution?.status === 'completed') throw new Error('Completed evidence cannot be cancelled.');
      const updated = bump(previous, accountId, 'cancelled', { status: 'cancelled', execution: null });
      await persist(previous, updated, executionKeys(previous)); return present(updated, accountId);
    },
    async recordDecision({ accountId, id, expectedChangeNumber, decision, note }) {
      const previous = await load(id, accountId); requireFresh(previous, expectedChangeNumber);
      if (previous.execution?.status !== 'completed' || !previous.evidence ||
          ![...previous.reviewerAccountIds, ...previous.recipientAccountIds].includes(accountId)) {
        throw new Error('A completed verification and authorized reviewer are required.');
      }
      if (!['investigate', 'needs_information', 'reviewed_no_action'].includes(decision)) {
        throw new Error('Select a review decision.');
      }
      const decisionNote = text(note || '', 1000, false);
      const entry = { version: (previous.reviewDecisions?.length || 0) + 1, decision,
        note: decisionNote, actorAccountId: accountId, at: now() };
      const updated = bump(previous, accountId, 'review_decision_recorded', {
        reviewDecisions: [...(previous.reviewDecisions || []), entry] });
      await persist(previous, updated); return present(updated, accountId);
    },
    async publishSummary({ accountId, id, expectedChangeNumber }) {
      const previous = await load(id, accountId); requireFresh(previous, expectedChangeNumber);
      if (previous.initiatorAccountId !== accountId || !previous.originIssueKey ||
          previous.execution?.status !== 'completed') throw new Error('Only the originator can publish a completed verification to its source issue.');
      if (previous.jiraPublication?.status === 'published') return present(previous, accountId);
      if (previous.jiraPublication?.status === 'pending' &&
          Date.now() - Date.parse(previous.jiraPublication.at) < 5 * 60 * 1000) {
        throw new Error('Publication is already in progress. Check again shortly.');
      }
      // Reserve the one permitted publication before the Jira side effect.
      // A stale reservation can be retried; Jira is searched for the unique
      // marker before a second comment is ever created.
      const reserved = bump(previous, accountId, 'jira_publication_requested', {
        jiraPublication: { status: 'pending', at: now() } });
      await persist(previous, reserved);
      const commentId = await jira.publishSafeVerification(previous.originIssueKey, `PM-${previous.id}`);
      const latest = await store.get(id);
      const published = bump(latest, accountId, 'jira_summary_published', {
        jiraPublication: { status: 'published', commentId, at: now() } });
      await persist(latest, published);
      return present(published, accountId);
    },
    async linkReviewIssue({ accountId, id, expectedChangeNumber, issueKey }) {
      const previous = await load(id, accountId); requireFresh(previous, expectedChangeNumber);
      if (previous.execution?.status !== 'completed' || !previous.evidence ||
          ![...previous.reviewerAccountIds, ...previous.recipientAccountIds].includes(accountId)) {
        throw new Error('A completed finding and authorized reviewer are required.');
      }
      if (previous.reviewLinks?.some((item) => item.issueKey === issueKey)) return present(previous, accountId);
      const issue = await jira.getIssue(issueKey);
      // A security level is the minimum visible evidence that this is an
      // explicitly restricted destination. We store only the link inside
      // Private Match; no finding is copied to the Jira work item.
      if (!issue.fields?.security?.id) throw new Error('Choose a Jira work item with an issue security level.');
      const link = { issueKey: issue.key, securityLevelId: issue.fields.security.id,
        actorAccountId: accountId, at: now() };
      const updated = bump(previous, accountId, 'restricted_review_linked', {
        reviewLinks: [...(previous.reviewLinks || []), link] });
      await persist(previous, updated); return present(updated, accountId);
    },
    async setProtocol({ accountId, id, expectedChangeNumber, clientAccountId }) {
      const previous = await load(id, accountId); requireInitiator(previous, accountId);
      requireOpen(previous); requireFresh(previous, expectedChangeNumber);
      if (previous.execution && !['failed', 'expired'].includes(previous.execution.status)) {
        throw new Error('The current computation session must finish or expire before changing roles.');
      }
      if (!previous.contributors.every((item) => item.contribution) ||
          !previous.contributors.some((item) => item.accountId === clientAccountId) ||
          !previous.recipientAccountIds.includes(clientAccountId)) {
        throw new Error('The computing client must be a contributing owner and authorized result recipient.');
      }
      const serverAccountId = previous.contributors.find((item) => item.accountId !== clientAccountId).accountId;
      const protocol = { name: 'openmined-psi-cardinality-v1', clientAccountId, serverAccountId,
        disclosure: 'Computing client learns the exact intersection count, even for an overlap-only result, and the server set size. Server learns client set size.' };
      if (JSON.stringify(previous.protocol) === JSON.stringify(protocol)) return present(previous, accountId);
      const updated = bump(previous, accountId, 'protocol_roles_finalized', { protocol, execution: null }, true);
      await persist(previous, updated, executionKeys(previous)); return present(updated, accountId);
    },
    async suggestions({ accountId, query }) {
      const users = await jira.searchUsers(query);
      let teams = [];
      let graphUsers = [];
      try {
        const result = await graph.userTeams(accountId);
        teams = (result.relationship?.edges || []).map((edge) => edge.node)
          .filter(Boolean).map((item) => ({ id: item.id, displayName: item.displayName }));
      } catch { /* Jira user search remains available if Graph is unavailable. */ }
      try {
        const result = await graph.teamMembers(accountId);
        const accountIds = (result.relationship?.edges || []).map((edge) =>
          /^ari:cloud:identity::user\/(.+)$/.exec(edge.node?.id || '')?.[1]).filter(Boolean).slice(0, 10);
        graphUsers = (await Promise.all(accountIds.map(async (id) => {
          try { return await jira.getUser(id); } catch { return null; }
        }))).filter(Boolean);
      } catch { /* Graph suggestions are optional. */ }
      return { users, teams, graphUsers };
    },
    scopeDigest,
    states: STATES,
  };
}
