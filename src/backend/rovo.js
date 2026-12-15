import { createHash } from 'node:crypto';
import { recommendSupplierEmployee } from '../recommendations/supplier-employee.js';
import { supplierRequestDefaults } from '../recommendations/supplier-request.js';
import { publicContext, publicRecommendation } from './recommendations.js';
import { requestModel } from '../frontend/request-model.js';
import { findingModel } from '../frontend/finding-model.js';

const issuePattern = /^[A-Z][A-Z0-9_]*-\d+$/;
const requestPattern = /^[0-9a-f]{8}-[0-9a-f-]{27,}$/i;
const outputFor = { overlap: 'indicator', cardinality: 'count', matched_references: 'client_references' };
// Rovo extracts free-text action inputs. Keep the application's stored values
// canonical, while accepting only well-defined labels for those same three
// outputs. This prevents a display label from blocking an otherwise valid
// proposal and does not introduce any additional disclosure mode.
const operationAliases = new Map([
  ['overlap', 'overlap'], ['overlap yes no', 'overlap'],
  ['overlap no overlap indicator', 'overlap'],
  ['intersection overlap no overlap indicator', 'overlap'], ['yes no', 'overlap'],
  ['binary overlap', 'overlap'], ['indicator', 'overlap'],
  ['cardinality', 'cardinality'], ['intersection count', 'cardinality'],
  ['match count', 'cardinality'], ['count', 'cardinality'],
  ['matched references', 'matched_references'],
  ['matched record references', 'matched_references'],
  ['computing owner matched references', 'matched_references'],
  ['computing owner matched record references', 'matched_references'],
  ['client references', 'matched_references'],
]);

function canonicalOperation(value) {
  const label = required(value, 80, 'Operation');
  const key = label.toLowerCase().replace(/[’']s\b/g, '')
    .replace(/[_\-–—/()’']/g, ' ').replace(/\s+/g, ' ').trim();
  const operation = operationAliases.get(key);
  if (!operation) {
    throw new Error('Unsupported operation. Use overlap (yes/no), cardinality (intersection count), or matched_references (computing-owner matched record references).');
  }
  return operation;
}

// Model-extracted payload fields never establish identity. The second argument
// is the trusted Forge invocation context for every action.
function actor(context) {
  const id = context?.principal?.accountId ?? context?.accountId;
  if (typeof id !== 'string' || !id) throw new Error('A signed-in Atlassian user is required.');
  return id;
}
function required(value, max, name) {
  if (typeof value !== 'string' || !value.trim() || value.length > max) throw new Error(`${name} is required.`);
  return value.trim();
}
function ids(value, max, name) {
  if (!Array.isArray(value) || value.length > max || value.some((id) => typeof id !== 'string' || !id || id.length > 150))
    throw new Error(`Select valid ${name}.`);
  return [...new Set(value)];
}
function parseProposal(json) {
  if (typeof json !== 'string' || json.length > 6000) throw new Error('Provide a bounded proposal JSON object.');
  let raw;
  try { raw = JSON.parse(json); } catch { throw new Error('Proposal JSON is invalid.'); }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Proposal JSON must be an object.');
  const owners = ids(raw.ownerAccountIds, 2, 'data owners');
  const recipients = ids(raw.recipientAccountIds, 5, 'result recipients');
  const reviewers = ids(raw.reviewerAccountIds || [], 5, 'reviewers');
  if (owners.length !== 2 || !recipients.length) throw new Error('Two distinct owners and a recipient are required.');
  const operation = canonicalOperation(raw.operation);
  const clientAccountId = required(raw.clientAccountId, 150, 'Computing owner');
  if (!owners.includes(clientAccountId) || !recipients.includes(clientAccountId))
    throw new Error('The computing owner must be an authorized result recipient.');
  if (!Array.isArray(raw.requirements) || raw.requirements.length !== 2)
    throw new Error('Describe both dataset contributions.');
  const requirements = raw.requirements.map((item) => ({ concept: required(item?.concept, 120, 'Dataset requirement') }));
  if (raw.restrictions != null && (!Array.isArray(raw.restrictions) || raw.restrictions.length > 5))
    throw new Error('Too many disclosure restrictions.');
  const restrictions = (raw.restrictions || []).map((item) => required(item, 200, 'Restriction'));
  const issueKey = raw.issueKey ? required(raw.issueKey, 40, 'Issue key').toUpperCase() : '';
  if (issueKey && !issuePattern.test(issueKey)) throw new Error('Enter a valid Jira issue key.');
  return { workflowVersion: 2, title: required(raw.title, 120, 'Title'),
    purpose: required(raw.purpose, 1000, 'Business purpose'),
    summary: required(raw.summary, 500, 'Shared summary'), operation,
    permittedOutput: outputFor[operation], ownerAccountIds: owners,
    reviewerAccountIds: reviewers, recipientAccountIds: recipients,
    clientAccountId, requirements, restrictions, issueKey,
    useRecommendation: raw.useRecommendation === true };
}
const digest = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
function linkFor(record, workspaceUrl) {
  if (!workspaceUrl) return null;
  const url = new URL(workspaceUrl);
  url.searchParams.set('privateMatchRequestId', record.id);
  return url.toString();
}
function summary(record, accountId, workspaceUrl) {
  const model = requestModel(record, accountId);
  return { id: record.id, title: record.title, status: model.status,
    nextAction: model.next.label, pendingForYou: model.pending,
    confirmedOwners: record.contributors.filter((item) => item.confirmed).length,
    ownerCount: record.contributors.length, requestUrl: linkFor(record, workspaceUrl) };
}

export function createRovoActions({ requests, collaboration, contextService, jira, confluence, workspaceLinks }) {
  const link = async () => {
    try { return await workspaceLinks?.get?.() || null; }
    catch { return null; }
  };
  async function prepare(payload, context) {
    const accountId = actor(context);
    const proposal = parseProposal(payload?.proposalJson);
    // A graph suggestion cannot become a participant until Jira validates
    // each named Atlassian account under the invoking user's access.
    const people = await Promise.all([...new Set([...proposal.ownerAccountIds,
      ...proposal.reviewerAccountIds, ...proposal.recipientAccountIds])].map((id) => jira.getUser(id)));
    let source = null;
    let template = null;
    if (proposal.issueKey) {
      const collected = await contextService.collect({ accountId, issueKey: proposal.issueKey,
        cloudId: payload?.context?.cloudId });
      source = collected.issue.source;
      if (proposal.useRecommendation) {
        const result = recommendSupplierEmployee(collected);
        if (result.status !== 'supported') throw new Error('The referenced issue has no supported recommendation.');
        template = supplierRequestDefaults(result.proposal);
      }
    } else if (proposal.useRecommendation) throw new Error('A recommendation requires a Jira work item.');
    return { proposal, digest: digest(proposal), people, source, template };
  }
  return {
    async getSampleRequestStatus(payload, context) {
      try {
        const item = await requests.read({ accountId: actor(context), requestId: payload?.requestId });
        return { requestId: item.id, status: item.status };
      } catch { return { status: 'unavailable' }; }
    },
    async analyzeOpportunity(payload, context) {
      const accountId = actor(context);
      const issueKey = String(payload?.issueKey || payload?.context?.jira?.issueKey || '').toUpperCase();
      if (!issuePattern.test(issueKey)) return { status: 'needs_issue_key' };
      const collected = await contextService.collect({ accountId, issueKey, cloudId: payload?.context?.cloudId });
      const facts = publicContext(collected);
      return { issue: facts.issue, dependencies: facts.dependencies.slice(0, 8),
        policies: facts.policies.slice(0, 6), teams: facts.teams.slice(0, 8),
        warnings: facts.warnings,
        recommendation: publicRecommendation(recommendSupplierEmployee(collected)) };
    },
    async discoverParticipants(payload, context) {
      const accountId = actor(context);
      const query = required(payload?.query, 80, 'Participant search');
      if (query.length < 2) throw new Error('Enter at least two search characters.');
      const found = await collaboration.suggestions({ accountId, query });
      return { namedUsers: found.users.slice(0, 10), graphUsers: found.graphUsers.slice(0, 10),
        teams: found.teams.slice(0, 8), note: 'Suggestions are not participation or authorization.' };
    },
    async prepareDraft(payload, context) {
      const ready = await prepare(payload, context);
      return { status: 'ready_for_review', proposalJson: JSON.stringify(ready.proposal),
        reviewDigest: ready.digest, people: ready.people, issueSource: ready.source,
        note: 'Review the exact scope and obtain explicit confirmation before creating the private draft.' };
    },
    async createDraft(payload, context) {
      const accountId = actor(context);
      if (payload?.confirmation !== 'Create this Private Match draft')
        throw new Error('Explicit confirmation to create this draft is required.');
      const ready = await prepare(payload, context);
      if (payload?.reviewDigest !== ready.digest) throw new Error('Proposal changed. Prepare and review it again.');
      const { issueKey, useRecommendation, ...input } = ready.proposal;
      const record = await collaboration.create({ accountId, input, originIssueKey: issueKey || null,
        template: ready.template, draftOnly: true });
      return { status: 'draft_created', request: summary(record, accountId, await link()),
        next: 'Open the private draft in Private Match and choose Share request after review.' };
    },
    async myRequests(_payload, context) {
      const accountId = actor(context);
      const records = (await collaboration.summaries({ accountId })).slice(0, 20);
      const url = await link();
      return { totalShown: records.length,
        pending: records.filter((record) => requestModel(record, accountId).pending)
          .map((record) => summary(record, accountId, url)),
        recent: records.slice(0, 8).map((record) => summary(record, accountId, url)) };
    },
    async requestStatus(payload, context) {
      if (!payload?.requestId) return this.myRequests(payload, context);
      const accountId = actor(context);
      const id = required(payload?.requestId, 100, 'Request ID');
      if (!requestPattern.test(id)) throw new Error('Enter a valid request ID.');
      const record = await collaboration.read({ accountId, id });
      const model = requestModel(record, accountId);
      return { ...summary(record, accountId, await link()), operation: record.operation,
        purpose: record.purpose,
        ownerProgress: record.contributors.map((item) => ({ name: record.participantProfiles[item.accountId],
          confirmed: item.confirmed })), privateComputationStatus: record.execution?.status || null,
        guidance: model.next.kind === 'compute'
          ? 'Open the request in Private Match. Your browser may need its local vault unlocked or exact snapshot restored.'
          : model.next.label };
    },
    async authorizedFinding(payload, context) {
      const accountId = actor(context);
      const id = required(payload?.requestId, 100, 'Request ID');
      if (!requestPattern.test(id)) throw new Error('Enter a valid request ID.');
      const record = await collaboration.read({ accountId, id });
      if (!record.recipientAccountIds.includes(accountId) || record.execution?.status !== 'completed' ||
          !record.execution.result) return { status: 'unavailable' };
      const model = findingModel(record);
      const result = record.execution.result;
      const policies = await Promise.all((record.policies || []).slice(0, 5).map(async (item) => {
        let reading = { available: false };
        if (item.id && confluence?.readPolicySummary) {
          try { reading = await confluence.readPolicySummary(item.id, item.version); }
          catch { /* Policy access is optional and never weakens finding access. */ }
        }
        return { title: item.title, url: item.url, version: item.version, ...reading };
      }));
      return { status: 'completed', id, title: record.title, operation: record.operation,
        outcome: model.outcome, implication: model.implication, nextAction: model.nextAction,
        result: record.operation === 'overlap' ? { overlap: result.overlap }
          : { count: result.count, ...(record.operation === 'matched_references'
            ? { ownSideReferenceCount: result.references?.length || 0 } : {}) },
        evidence: record.evidence && { version: record.evidence.version,
          completedAt: record.evidence.completedAt, revision: record.evidence.revision,
          policies },
        requestUrl: linkFor(record, await link()),
        note: 'Matched references and full evidence remain in the authorized Private Match view. This is not a compliance decision.' };
    },
  };
}
