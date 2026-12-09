import { randomUUID } from 'node:crypto';

export function createRequestService({ store, authorization, createId = randomUUID }) {
  async function create({ accountId, issueId, issueKey }) {
    if (!accountId) throw new Error('A signed-in user is required.');
    const item = {
      id: createId(), ownerAccountId: accountId, issueId, issueKey,
      status: 'pending', createdAt: new Date().toISOString(),
    };
    await store.set(item);
    return { id: item.id, issueKey, status: item.status, createdAt: item.createdAt };
  }
  async function read({ accountId, requestId }) {
    if (!accountId) throw new Error('A signed-in user is required.');
    const item = await store.get(requestId);
    // A generic response avoids confirming another user's request exists.
    if (!item) throw new Error('Request unavailable.');
    authorization.requireRequestOwner(accountId, item);
    await authorization.requireIssueAccess(item.issueKey);
    return { id: item.id, issueKey: item.issueKey, status: item.status, createdAt: item.createdAt };
  }
  return { create, read };
}
