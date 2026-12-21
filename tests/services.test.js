import test from 'node:test';
import assert from 'node:assert/strict';
import { createJiraService } from '../src/services/jira.js';
import { createConfluenceService } from '../src/services/confluence.js';
import { createGraphService } from '../src/services/graph.js';
import { createRequestService } from '../src/services/requests.js';
import { createRequestStore } from '../src/storage/request-store.js';
import { createAuthorizationService } from '../src/backend/authorization.js';
import { actorFromResolver, createIdentityService, isDevelopment } from '../src/backend/identity.js';
import { createDiagnosticResolvers } from '../src/backend/diagnostics.js';

const route = (parts, ...values) => parts.reduce((path, part, index) => path + (index ? encodeURIComponent(values[index - 1]) : '') + part, '');
const response = (status, value) => ({ ok: status >= 200 && status < 300, status, json: async () => value });

test('Jira uses the invoking user and returns issue fields without bypassing permissions', async () => {
  const paths = [];
  const api = { asUser: () => ({ requestJira: async (path) => {
    paths.push(path);
    if (path.includes('myself')) return response(200, { accountId: 'daniel', displayName: 'Daniel Carter' });
    if (path.includes('CMP-1')) return response(404, {});
    return response(200, { id: '101', key: 'FIN-1', fields: {
      summary: 'Check', description: { type: 'doc', content: [] },
      project: { id: '11', key: 'FIN', name: 'Finance' },
      assignee: { accountId: 'daniel', displayName: 'Daniel Carter' },
      issuelinks: [{ id: '7', type: { name: 'blocks' }, outwardIssue: { key: 'FIN-2' } }],
    } });
  } }) };
  const jira = createJiraService({ api, route });
  const context = await jira.context({ accountId: 'daniel', issueKey: 'FIN-1' });
  assert.equal(context.issue.project.key, 'FIN');
  assert.equal(context.issue.linkedIssues[0].outward.key, 'FIN-2');
  assert.deepEqual(await jira.accessProbe('CMP-1'), { accessible: false, httpStatus: 404 });
  assert.equal(paths.length, 3);
  await assert.rejects(jira.context({ accountId: 'emma', issueKey: 'FIN-1' }), /identities differ/);
});

test('safe Jira publication uses asUser and finds an existing marker before writing twice', async () => {
  let comments = []; let writes = 0; let asUserCalls = 0;
  const api = { asUser: () => { asUserCalls += 1; return { requestJira: async (path, options) => {
    if (options?.method === 'POST') {
      writes += 1; comments = [{ id: '42', body: JSON.parse(options.body).body }];
      return response(201, { id: '42' });
    }
    return response(200, { comments, total: comments.length });
  } }; } };
  const jira = createJiraService({ api, route });
  assert.equal(await jira.publishSafeVerification('FIN-1', 'PM-unique'), '42');
  assert.equal(await jira.publishSafeVerification('FIN-1', 'PM-unique'), '42');
  assert.equal(writes, 1);
  assert.equal(asUserCalls, 3);
  assert.doesNotMatch(JSON.stringify(comments[0].body), /overlap|bank|employee/i);
});

test('Confluence discovers accessible pages then retrieves body and version as the user', async () => {
  const paths = [];
  const api = { asUser: () => ({ requestConfluence: async (path) => {
    paths.push(path);
    if (path.includes('/search')) return response(200, { _links: { base: 'https://example.atlassian.net/wiki' }, results: [{ content: { id: '42' } }] });
    return response(200, { id: '42', title: 'Policy', spaceId: '9', version: { number: 3 }, body: { storage: { value: '<p>text</p>' } } });
  } }) };
  const result = await createConfluenceService({ api, route }).discover();
  assert.equal(result.pages[0].version, 3);
  assert.equal(result.pages[0].body, '<p>text</p>');
  assert.doesNotMatch(paths[0], /space\s*=/);
  assert.equal(result.pages[0].url, 'https://example.atlassian.net/wiki/pages/viewpage.action?pageId=42');
  assert.match(paths[1], /body-format=storage/);
});

test('Confluence policy links use the installed tenant when search omits its base URL', async () => {
  const api = { asUser: () => ({ requestConfluence: async (path) => path.includes('/search?')
    ? response(200, { results: [{ content: { id: '42', title: 'Policy' } }] })
    : response(200, { id: '42', title: 'Policy', version: { number: 1 },
      body: { storage: { value: '<p>Supplier employee screening</p>' } } }) }) };
  const service = createConfluenceService({ api, route,
    getSiteUrl: async () => 'https://fresh-tenant.atlassian.net' });
  const result = await service.searchRelevant(['supplier']);
  assert.equal(result.pages[0].url,
    'https://fresh-tenant.atlassian.net/wiki/pages/viewpage.action?pageId=42');
});

test('Graph checks the error array even when HTTP succeeds', async () => {
  const graph = createGraphService({ api: { asUser: () => ({ requestTeamworkGraph: async () => response(200, { errors: [{ message: 'Missing scope' }] }) }) } });
  await assert.rejects(graph.connectivity(), /Missing scope/);
});

test('sample requests persist and another account cannot read them', async () => {
  const values = new Map();
  const kvs = { set: async (key, value) => values.set(key, value), get: async (key) => values.get(key) };
  const jira = { getIssue: async (key) => ({ key }) };
  const store = createRequestStore({ kvs });
  const authorization = createAuthorizationService({ jira });
  const requests = createRequestService({ store, authorization, createId: () => '11111111-1111-4111-8111-111111111111' });
  const created = await requests.create({ accountId: 'daniel', issueId: '101', issueKey: 'FIN-1' });
  assert.equal((await requests.read({ accountId: 'daniel', requestId: created.id })).status, 'pending');
  await assert.rejects(requests.read({ accountId: 'emma', requestId: created.id }), /unavailable/);
  jira.getIssue = async () => { throw new Error('HTTP 404'); };
  await assert.rejects(requests.read({ accountId: 'daniel', requestId: created.id }), /HTTP 404/);
});

test('identity uses Forge context and treats Graph failure as unavailable', async () => {
  const request = { context: { accountId: 'daniel', environmentType: 'DEVELOPMENT' }, payload: { accountId: 'emma' } };
  assert.deepEqual(actorFromResolver(request), { accountId: 'daniel' });
  assert.equal(isDevelopment(request), true);
  const identity = createIdentityService({
    jira: { getCurrentUser: async (id) => ({ accountId: id, displayName: 'Daniel Carter' }) },
    graph: { userTeams: async () => { throw new Error('Permission checks unavailable'); } },
  });
  const profile = await identity.profile(request);
  assert.equal(profile.user.accountId, 'daniel');
  assert.deepEqual(profile.teams, { available: false, items: [], hasMore: false });
  await assert.rejects(identity.profile({ context: {}, payload: { accountId: 'emma' } }), /signed-in/);
});

test('explicit account grants authorize future roles without team inference', async () => {
  const authorization = createAuthorizationService({ jira: { getIssue: async () => ({}) } });
  authorization.requireDatasetOwner('emma', { ownerAccountId: 'emma', teamId: 'payroll' });
  authorization.requireRequestParticipant('sarah', { participantAccountIds: ['sarah'] });
  authorization.requireApprover('emma', { approverAccountIds: ['emma'] });
  authorization.requireFindingRecipient('sarah', { recipientAccountIds: ['sarah'] });
  assert.throws(() => authorization.requireDatasetOwner('daniel', { ownerAccountId: 'emma', teamId: 'payroll' }), /unavailable/);
  assert.throws(() => authorization.requireRequestParticipant('daniel', { teamId: 'payroll' }), /unavailable/);
  assert.throws(() => authorization.requireApprover('daniel', { approverAccountIds: ['emma'] }), /unavailable/);
  assert.throws(() => authorization.requireFindingRecipient('daniel', { recipientAccountIds: ['sarah'] }), /unavailable/);
});

test('diagnostic resolvers reject non-development invocation', async () => {
  const resolvers = createDiagnosticResolvers({
    jira: { accessProbe: async () => ({ accessible: true }) }, confluence: {}, graph: {}, requests: {},
  });
  assert.throws(() => resolvers.jiraAccessProbe({ context: { accountId: 'daniel', environmentType: 'PRODUCTION' } }), /only in development/);
  assert.deepEqual(await resolvers.jiraAccessProbe({ context: { accountId: 'daniel', environmentType: 'DEVELOPMENT' }, payload: { issueKey: 'FIN-1' } }), { accessible: true });
});
