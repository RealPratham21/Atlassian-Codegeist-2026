import { actorFromResolver, issueFromResolver, requireDevelopment } from './identity.js';

export function createDiagnosticResolvers({ jira, confluence, graph, requests }) {
  // The panel renders these controls only in development. Repeat the check in
  // the resolver because a browser can invoke a resolver without its button.
  function diagnostic(handler) {
    return (request) => {
      requireDevelopment(request);
      return handler(request);
    };
  }

  return {
    jiraContext: diagnostic((request) => jira.context(issueFromResolver(request))),
    jiraAccessProbe: diagnostic((request) => {
      actorFromResolver(request);
      return jira.accessProbe(request.payload?.issueKey);
    }),
    discoverPolicies: diagnostic((request) => {
      actorFromResolver(request);
      return confluence.discover();
    }),
    graphConnectivity: diagnostic((request) => {
      actorFromResolver(request);
      return graph.connectivity();
    }),
    graphUserTeams: diagnostic((request) => graph.userTeams(actorFromResolver(request).accountId)),
    graphTeamMembers: diagnostic((request) => graph.teamMembers(actorFromResolver(request).accountId)),
    graphUserIssues: diagnostic((request) => graph.userIssues(actorFromResolver(request).accountId)),
    graphIssueGoals: diagnostic(async (request) => {
      const caller = issueFromResolver(request);
      const issue = await jira.getIssue(caller.issueKey);
      return graph.issueGoals(request.context.cloudId, issue.id);
    }),
    createSampleRequest: diagnostic(async (request) => {
      const caller = issueFromResolver(request);
      const issue = await jira.getIssue(caller.issueKey);
      return requests.create({ accountId: caller.accountId, issueId: issue.id, issueKey: issue.key });
    }),
    readSampleRequest: diagnostic((request) => requests.read({
      accountId: actorFromResolver(request).accountId,
      requestId: request.payload?.requestId,
    })),
    rovoStatusProbe: diagnostic(async (request) => {
      const item = await requests.read({
        accountId: actorFromResolver(request).accountId,
        requestId: request.payload?.requestId,
      });
      return { requestId: item.id, status: item.status };
    }),
  };
}
