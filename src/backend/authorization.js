function requireListedActor(actorAccountId, accountIds) {
  if (!actorAccountId || !Array.isArray(accountIds) || !accountIds.includes(actorAccountId)) {
    // A generic error avoids revealing whether the protected record exists.
    throw new Error('Resource unavailable.');
  }
}

export function createAuthorizationService({ jira }) {
  function requireRequestOwner(actorAccountId, request) {
    requireListedActor(actorAccountId, request && [request.ownerAccountId]);
  }

  // These explicit account-ID checks are the minimal reusable policy points
  // for later phases. Team Graph data can inform the UI, but never grants
  // access to a dataset, approval, or finding by itself.
  function requireDatasetOwner(actorAccountId, dataset) {
    requireListedActor(actorAccountId, dataset && [dataset.ownerAccountId]);
  }
  function requireRequestParticipant(actorAccountId, request) {
    requireListedActor(actorAccountId, request?.participantAccountIds);
  }
  function requireApprover(actorAccountId, approval) {
    requireListedActor(actorAccountId, approval?.approverAccountIds);
  }
  function requireFindingRecipient(actorAccountId, finding) {
    requireListedActor(actorAccountId, finding?.recipientAccountIds);
  }
  async function requireIssueAccess(issueKey) {
    // Jira enforces the invoking user's issue permissions on this call.
    await jira.getIssue(issueKey);
  }

  return { requireRequestOwner, requireDatasetOwner, requireRequestParticipant,
    requireApprover, requireFindingRecipient, requireIssueAccess };
}
