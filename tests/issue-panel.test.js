import test from 'node:test';
import assert from 'node:assert/strict';
import { featuredIssueRequest, issuePanelState } from '../src/frontend/issue-panel-model.js';

const actorId = 'owner-a';
function summary(changes = {}) {
  return {
    id: 'request-1', title: 'Confidential screening', status: 'awaiting_contributions',
    initiatorAccountId: actorId, operation: 'overlap', recipientAccountIds: [actorId],
    participantProfiles: { 'owner-a': 'Owner A', 'owner-b': 'Owner B' },
    contributors: [{ accountId: actorId, confirmed: false }, { accountId: 'owner-b', confirmed: false }],
    ...changes,
  };
}

test('issue panel distinguishes analysis, participation, execution and outcome states', () => {
  assert.equal(issuePanelState(null, null), 'unanalysed');
  assert.equal(issuePanelState(null, { recommendation: { status: 'supported' } }), 'opportunity');
  assert.equal(issuePanelState(null, { recommendation: { status: 'no-opportunity' } }), 'no-opportunity');
  assert.equal(issuePanelState(null, { recommendation: { status: 'insufficient-context' } }), 'needs-context');

  assert.equal(issuePanelState(featuredIssueRequest([summary()], actorId)), 'awaiting');
  assert.equal(issuePanelState(featuredIssueRequest([summary({ status: 'authorized',
    contributors: [{ accountId: actorId, confirmed: true }, { accountId: 'owner-b', confirmed: true }],
    execution: { status: 'awaiting_server_response' } })], actorId)), 'in-progress');
  assert.equal(issuePanelState(featuredIssueRequest([summary({ status: 'authorized',
    execution: { status: 'failed' } })], actorId)), 'interrupted');
  assert.equal(issuePanelState(featuredIssueRequest([summary({ status: 'authorized',
    execution: { status: 'completed', result: { overlap: true } } })], actorId)), 'completed');
  assert.equal(issuePanelState(featuredIssueRequest([summary({ status: 'cancelled' })], actorId)), 'closed');
});

test('the current actor’s pending request takes precedence over older findings', () => {
  const completed = summary({ id: 'completed', status: 'authorized',
    execution: { status: 'completed', result: { overlap: false } } });
  const pending = summary({ id: 'pending' });
  assert.equal(featuredIssueRequest([completed, pending], actorId).record.id, 'pending');
});
