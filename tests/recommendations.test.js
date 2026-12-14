import test from 'node:test';
import assert from 'node:assert/strict';
import { adfToText, createContextService, normalizeIssue, policySearchTerms } from '../src/services/context.js';
import { createConfluenceService } from '../src/services/confluence.js';
import { recommendSupplierEmployee, validateProposal } from '../src/recommendations/supplier-employee.js';
import { createRecommendationResolvers } from '../src/backend/recommendations.js';

const jiraSource = (key) => ({ kind: 'jira-issue', key, url: `https://example.atlassian.net/browse/${key}` });
const policySource = (id) => ({ kind: 'confluence-page', id, url: `https://example.atlassian.net/wiki/pages/${id}`, version: 2 });

function supportedContext() {
  return {
    actor: { accountId: 'daniel', displayName: 'Daniel Carter' },
    issue: {
      id: '101', key: 'FIN-1', summary: 'Supplier bank change for Meridian Office Solutions (VND-042)',
      description: 'A proposed supplier banking identifier needs verification.', status: 'In progress', labels: [],
      project: { id: '11', key: 'FIN', name: 'Finance' },
      assignee: { accountId: 'daniel', displayName: 'Daniel Carter' }, source: jiraSource('FIN-1'),
    },
    dependencies: [{ key: 'FIN-2', relation: 'blocks', summary: 'Pending $24,800 supplier payment',
      status: 'Waiting', source: jiraSource('FIN-2') }],
    policies: [{ title: 'Supplier employee conflict screening', source: policySource('42'),
      text: 'Supplier banking changes must be screened against active employee payroll banking records for conflicts. Accounts Payable and Payroll Operations provide independent approvals. Compliance & Risk reviews a positive match and places a hold pending investigation. Raw bank records stay confidential.' }],
    teams: [{ id: 'ari:cloud:identity::team/ap', displayName: 'Accounts Payable', source: { kind: 'teamwork-graph' } }],
    policySearch: { terms: ['supplier', 'bank'], hasMore: false }, warnings: [],
  };
}

test('ADF normalization keeps text and referenced Jira dependency context', () => {
  const description = { type: 'doc', content: [{ type: 'paragraph', content: [
    { type: 'text', text: 'Supplier change' }, { type: 'hardBreak' }, { type: 'text', text: 'needs review' },
  ] }] };
  assert.match(adfToText(description), /Supplier change\nneeds review/);
  const issue = normalizeIssue({ id: '1', key: 'FIN-1', self: 'https://example.atlassian.net/rest/api/3/issue/1',
    fields: { summary: 'Change', description, status: { name: 'Open' }, labels: ['banking'], project: { id: '11', key: 'FIN' } } });
  assert.equal(issue.source.url, 'https://example.atlassian.net/browse/FIN-1');
  assert.equal(issue.status, 'Open');
  assert.deepEqual(policySearchTerms(issue, []), ['supplier', 'banking', 'employee', 'payroll', 'conflict']);
});

test('supported supplier screening proposal is sourced and remains a draft', () => {
  const result = recommendSupplierEmployee(supportedContext());
  assert.equal(result.status, 'supported');
  assert.equal(result.proposal.subject.reference, 'VND-042');
  assert.equal(result.proposal.participants[0].department, 'Accounts Payable');
  assert.equal(result.proposal.participants[1].department, 'Payroll Operations');
  assert.equal(result.proposal.participants[2].department, 'Compliance & Risk');
  assert.equal(result.proposal.dependencies[0].key, 'FIN-2');
  assert.equal(result.proposal.policies[0].source.version, 2);
  assert.equal(result.proposal.authorizationStatus, 'draft-only');
  assert.ok(result.proposal.participants.every((item) => item.dataOwnerAccountId === null));
  assert.equal(validateProposal(result.proposal), result.proposal);
  assert.throws(() => validateProposal({ ...result.proposal, policies: [{ source: { url: 'https://example.com' } }] }), /versioned policy/);
});

test('unrelated and poorly evidenced issues do not receive a proposal', () => {
  const unrelated = supportedContext();
  unrelated.issue.summary = 'Replace a meeting room projector';
  unrelated.issue.description = 'The display flickers.';
  assert.equal(recommendSupplierEmployee(unrelated).status, 'no-opportunity');
  const insufficient = supportedContext();
  insufficient.policies = [];
  assert.equal(recommendSupplierEmployee(insufficient).status, 'insufficient-context');
  const vague = supportedContext();
  vague.issue.summary = 'Supplier account question';
  vague.issue.description = '';
  assert.equal(recommendSupplierEmployee(vague).status, 'insufficient-context');
  const prohibited = supportedContext();
  prohibited.policies[0].text = 'Do not compare supplier records with employee payroll records for conflict screening.';
  assert.equal(recommendSupplierEmployee(prohibited).status, 'insufficient-context');
});

test('context collection reads only permitted linked issues and searches policies selectively', async () => {
  const searched = [];
  const jira = {
    context: async () => ({ identity: { accountId: 'daniel' }, issue: {
      ...supportedContext().issue,
      linkedIssues: [{ outward: { key: 'FIN-2' }, outwardDescription: 'blocks' },
        { outward: { key: 'PAY-1' }, outwardDescription: 'relates to' }],
    } }),
    getIssue: async (key) => {
      if (key === 'PAY-1') throw new Error('Jira 404');
      return { id: '102', key, self: `https://example.atlassian.net/rest/api/3/issue/${key}`,
        fields: { summary: 'Pending $24,800 supplier payment', project: { id: '11', key: 'FIN' }, status: { name: 'Waiting' } } };
    },
  };
  const context = await createContextService({
    jira,
    confluence: { searchRelevant: async (terms) => { searched.push(terms); return { pages: [{
      id: '42', title: 'Policy', version: 2, url: policySource('42').url, text: 'Supplier payroll screening',
    }], searchTerms: terms, hasMore: false }; } },
    graph: { userTeams: async () => ({ relationship: { edges: [{ node: { id: 'team/1', displayName: 'Accounts Payable' } }] } }),
      teamsBySpace: async () => ({ relationship: { edges: [] } }) },
  }).collect({ accountId: 'daniel', issueKey: 'FIN-1', cloudId: 'cloud' });
  assert.equal(context.dependencies.length, 1);
  assert.equal(context.dependencies[0].relation, 'blocks');
  assert.ok(context.warnings.some((item) => item.includes('linked work item')));
  assert.ok(searched[0].includes('supplier'));
  assert.equal(context.policies[0].source.version, 2);
  assert.equal(context.teams[0].displayName, 'Accounts Payable');
});

test('Confluence contextual search limits page bodies and keeps source metadata', async () => {
  const paths = [];
  const route = (parts, ...values) => parts.reduce((path, part, index) =>
    path + (index ? encodeURIComponent(values[index - 1]) : '') + part, '');
  const api = { asUser: () => ({ requestConfluence: async (path) => {
    paths.push(path);
    if (path.includes('/search?')) return { ok: true, json: async () => ({
      _links: { base: 'https://example.atlassian.net/wiki' },
      results: Array.from({ length: 12 }, (_, index) => ({ content: { id: String(index + 1), title: 'Supplier policy' } })),
    }) };
    return { ok: true, json: async () => ({ id: '1', title: 'Supplier policy',
      version: { number: 2 }, body: { storage: { value: '<p>Supplier &amp; employee screening</p>' } },
    }) };
  } }) };
  const result = await createConfluenceService({ api, route }).searchRelevant(['supplier', 'bank']);
  assert.equal(paths.length, 7); // One CQL search plus at most six page reads.
  assert.match(paths[0], /type.*page/);
  assert.equal(result.pages[0].text, 'Supplier & employee screening');
  assert.equal(result.pages[0].version, 2);
});

test('recommendation resolver derives issue and actor from Forge context', async () => {
  const calls = [];
  const resolver = createRecommendationResolvers({ contextService: { collect: async (arg) => {
    calls.push(arg); return supportedContext();
  } } }).analyzeIssue;
  const result = await resolver({ context: { accountId: 'daniel', cloudId: 'cloud', extension: { issue: { key: 'FIN-1' } } },
    payload: { accountId: 'emma', issueKey: 'PAY-1' } });
  assert.deepEqual(calls[0], { accountId: 'daniel', issueKey: 'FIN-1', cloudId: 'cloud' });
  assert.equal(result.recommendation.status, 'supported');
  assert.equal(result.context.policies[0].text, undefined);
});
