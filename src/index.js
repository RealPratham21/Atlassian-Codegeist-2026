import { makeResolver } from '@forge/resolver';
import api, { route } from '@forge/api';
import { kvs } from '@forge/kvs';
import { createJiraService } from './services/jira.js';
import { createConfluenceService } from './services/confluence.js';
import { createGraphService } from './services/graph.js';
import { createRequestService } from './services/requests.js';
import { createAuthorizationService } from './backend/authorization.js';
import { createIdentityService } from './backend/identity.js';
import { createDiagnosticResolvers } from './backend/diagnostics.js';
import { createWorkspaceResolvers } from './backend/workspace.js';
import { createRovoActions } from './backend/rovo.js';
import { createRequestStore } from './storage/request-store.js';
import { createContextService } from './services/context.js';
import { createRecommendationResolvers } from './backend/recommendations.js';
import { createDatasetStore } from './storage/dataset-store.js';
import { createDatasetService } from './services/datasets.js';
import { createDatasetResolvers } from './backend/datasets.js';
import { createCollaborationStore } from './storage/collaboration-store.js';
import { createCollaborationService } from './services/collaboration.js';
import { createCollaborationResolvers } from './backend/collaboration.js';
import { createExecutionService } from './services/execution.js';
import { createExecutionResolvers } from './backend/execution.js';
import { requestSummary } from './services/request-summary.js';
import { createWorkspaceLinks } from './services/workspace-links.js';

// Build each service once per function runtime. Resolver definitions and the
// Rovo action share these services, including the same request access policy.
const jira = createJiraService({ api, route });
const confluence = createConfluenceService({ api, route, getSiteUrl: jira.getSiteUrl });
const graph = createGraphService({ api });
const authorization = createAuthorizationService({ jira });
const identity = createIdentityService({ jira, graph });
const store = createRequestStore({ kvs });
const requests = createRequestService({ store, authorization });
const contextService = createContextService({ jira, confluence, graph });
const datasets = createDatasetService({ store: createDatasetStore({ kvs }), authorization, graph });
const collaborationStore = createCollaborationStore({ kvs, summarize: requestSummary });
const collaboration = createCollaborationService({ store: collaborationStore, datasets, jira, graph });
const execution = createExecutionService({ store: collaborationStore, datasets,
  scopeDigest: collaboration.scopeDigest });
const workspaceLinks = createWorkspaceLinks({ kvs, jira });

export const handler = makeResolver({
  ...createWorkspaceResolvers({ identity, jira, workspaceLinks }),
  ...createDiagnosticResolvers({ jira, confluence, graph, requests }),
  ...createRecommendationResolvers({ contextService }),
  ...createDatasetResolvers({ datasets }),
  ...createCollaborationResolvers({ collaboration, contextService, datasets }),
  ...createExecutionResolvers({ execution }),
});

const rovo = createRovoActions({ requests, collaboration, contextService, jira, confluence, workspaceLinks });
export async function getSampleRequestStatus(payload, context) {
  return rovo.getSampleRequestStatus(payload, context);
}
export const rovoAnalyzeOpportunity = (payload, context) => rovo.analyzeOpportunity(payload, context);
export const rovoDiscoverParticipants = (payload, context) => rovo.discoverParticipants(payload, context);
export const rovoPrepareDraft = (payload, context) => rovo.prepareDraft(payload, context);
export const rovoCreateDraft = (payload, context) => rovo.createDraft(payload, context);
export const rovoMyRequests = (payload, context) => rovo.myRequests(payload, context);
export const rovoRequestStatus = (payload, context) => rovo.requestStatus(payload, context);
export const rovoAuthorizedFinding = (payload, context) => rovo.authorizedFinding(payload, context);
