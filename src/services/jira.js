function requireOk(response, label) {
  if (!response.ok) throw new Error(`${label} failed (HTTP ${response.status}).`);
  return response;
}

export function createJiraService({ api, route }) {
  async function getSiteUrl() {
    const response = await api.asUser().requestJira(route`/rest/api/3/serverInfo`);
    requireOk(response, 'Jira site lookup');
    return (await response.json()).baseUrl;
  }
  async function getCurrentUser(accountId) {
    // The resolver's account ID is supplied by Forge. Confirm that Jira's
    // asUser identity agrees before presenting a profile to the interface.
    if (!accountId) throw new Error('A signed-in user is required.');
    const response = await api.asUser().requestJira(route`/rest/api/3/myself`);
    requireOk(response, 'Jira identity');
    const user = await response.json();
    if (user.accountId !== accountId) throw new Error('Jira and Forge identities differ.');
    return { accountId, displayName: user.displayName, accountType: user.accountType };
  }

  async function getIssue(issueKey) {
    if (!/^[A-Z][A-Z0-9_]*-\d+$/.test(issueKey || '')) {
      throw new Error('Enter a Jira issue key, such as PROJ-1.');
    }
    const response = await api.asUser().requestJira(
      route`/rest/api/3/issue/${issueKey}?fields=summary,description,status,labels,project,assignee,reporter,issuelinks,security`
    );
    requireOk(response, 'Jira issue');
    return response.json();
  }

  async function getUser(accountId) {
    if (typeof accountId !== 'string' || !accountId || accountId.length > 150) throw new Error('Select an Atlassian user.');
    const response = await api.asUser().requestJira(route`/rest/api/3/user?accountId=${accountId}`);
    requireOk(response, 'Jira user lookup');
    const user = await response.json();
    if (user.accountId !== accountId || user.active === false || user.accountType !== 'atlassian') {
      throw new Error('Select an active Atlassian user.');
    }
    return { accountId: user.accountId, displayName: user.displayName };
  }

  async function searchUsers(query) {
    if (typeof query !== 'string' || query.trim().length < 2 || query.length > 80) return [];
    const response = await api.asUser().requestJira(route`/rest/api/3/user/search?query=${query}&maxResults=20`);
    requireOk(response, 'Jira user search');
    return (await response.json()).filter((user) => user.active !== false && user.accountType === 'atlassian')
      .map((user) => ({ accountId: user.accountId, displayName: user.displayName }));
  }

  async function context({ accountId, issueKey }) {
    const [identity, issue] = await Promise.all([getCurrentUser(accountId), getIssue(issueKey)]);
    return {
      identity,
      issue: {
        id: issue.id,
        key: issue.key,
        summary: issue.fields?.summary,
        description: issue.fields?.description,
        status: issue.fields?.status?.name,
        labels: issue.fields?.labels || [],
        url: issue.self ? new URL(`/browse/${encodeURIComponent(issue.key)}`, issue.self).toString() : null,
        project: issue.fields?.project && {
          id: issue.fields.project.id,
          key: issue.fields.project.key,
          name: issue.fields.project.name,
        },
        assignee: issue.fields?.assignee && {
          accountId: issue.fields.assignee.accountId,
          displayName: issue.fields.assignee.displayName,
        },
        reporter: issue.fields?.reporter && {
          accountId: issue.fields.reporter.accountId,
          displayName: issue.fields.reporter.displayName,
        },
        linkedIssues: (issue.fields?.issuelinks || []).map((link) => ({
          id: link.id,
          type: link.type?.name,
          outwardDescription: link.type?.outward,
          inwardDescription: link.type?.inward,
          outward: link.outwardIssue && { key: link.outwardIssue.key, summary: link.outwardIssue.fields?.summary },
          inward: link.inwardIssue && { key: link.inwardIssue.key, summary: link.inwardIssue.fields?.summary },
        })),
      },
    };
  }

  async function accessProbe(issueKey) {
    if (!/^[A-Z][A-Z0-9_]*-\d+$/.test(issueKey || '')) {
      throw new Error('Enter a Jira issue key, such as PROJ-1.');
    }
    // A 404 is intentionally indistinguishable from a missing issue. Jira
    // applies project and issue security to this asUser request.
    const response = await api.asUser().requestJira(route`/rest/api/3/issue/${issueKey}?fields=id`);
    if (response.status === 403 || response.status === 404) return { accessible: false, httpStatus: response.status };
    requireOk(response, 'Jira access probe');
    return { accessible: true, httpStatus: response.status };
  }

  async function findComment(issueKey, marker) {
    // Search a bounded issue history before writing. This recovers safely
    // when Jira accepted the comment but the Forge function lost its reply.
    for (let startAt = 0; startAt < 1000; startAt += 100) {
      const response = await api.asUser().requestJira(
        route`/rest/api/3/issue/${issueKey}/comment?startAt=${startAt}&maxResults=100`);
      requireOk(response, 'Jira comments');
      const page = await response.json();
      const found = (page.comments || []).find((comment) => JSON.stringify(comment.body || {}).includes(marker));
      if (found) return found.id;
      if (startAt + (page.comments || []).length >= page.total) return null;
    }
    throw new Error('Too many issue comments to verify idempotency safely.');
  }

  async function publishSafeVerification(issueKey, marker) {
    const existing = await findComment(issueKey, marker);
    if (existing) return existing;
    // This comment intentionally contains no outcome, matched reference,
    // participant identity or dataset detail. A JSM public comment is safe.
    const body = { type: 'doc', version: 1, content: [{ type: 'paragraph', content: [
      { type: 'text', text: 'Private Match verification completed. Authorized reviewers can inspect the finding and evidence in Private Match.' },
      { type: 'text', text: ` Reference: ${marker}` },
    ] }] };
    const response = await api.asUser().requestJira(route`/rest/api/3/issue/${issueKey}/comment`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ body }),
    });
    requireOk(response, 'Publish Jira summary');
    return (await response.json()).id;
  }

  return { getSiteUrl, getCurrentUser, getIssue, getUser, searchUsers, context, accessProbe,
    publishSafeVerification };
}
