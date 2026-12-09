import { issueFromResolver, isDevelopment } from './identity.js';

export function createWorkspaceResolvers({ identity, jira }) {
  return {
    workspaceContext: async (request) => ({
      ...(await identity.profile(request)),
      diagnosticsEnabled: isDevelopment(request),
    }),
    issuePanelContext: async (request) => {
      const caller = issueFromResolver(request);
      return {
        ...(await jira.context(caller)),
        diagnosticsEnabled: isDevelopment(request),
      };
    },
  };
}
