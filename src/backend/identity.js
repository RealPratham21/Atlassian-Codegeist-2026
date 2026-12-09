// Resolver context comes from Forge, whereas payload values come from the
// browser. Keep that trust boundary in one place for both Jira entry points.
export function actorFromResolver(request) {
  const accountId = request?.context?.accountId;
  if (!accountId) throw new Error('A signed-in Atlassian user is required.');
  return { accountId };
}

export function issueFromResolver(request) {
  const actor = actorFromResolver(request);
  const issueKey = request?.context?.extension?.issue?.key;
  if (!issueKey) throw new Error('Open this panel from a Jira issue.');
  return { ...actor, issueKey };
}

export function isDevelopment(request) {
  return String(request?.context?.environmentType || '').toLowerCase() === 'development';
}

export function requireDevelopment(request) {
  if (!isDevelopment(request)) throw new Error('Diagnostics are available only in development.');
}

export function createIdentityService({ jira, graph }) {
  async function profile(request) {
    const { accountId } = actorFromResolver(request);
    const user = await jira.getCurrentUser(accountId);
    let teams;
    try {
      const result = await graph.userTeams(accountId);
      const edges = result.relationship?.edges || [];
      teams = {
        available: true,
        items: edges.map((edge) => edge.node).filter(Boolean),
        hasMore: Boolean(result.relationship?.pageInfo?.hasNextPage),
      };
    } catch {
      // Graph relationship permissions are currently unreliable on this site.
      // An unknown team must never be treated as a role or an authorization.
      teams = { available: false, items: [], hasMore: false };
    }
    return { user, teams };
  }

  return { profile };
}
