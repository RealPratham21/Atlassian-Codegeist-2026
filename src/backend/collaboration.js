import { actorFromResolver, issueFromResolver } from './identity.js';
import { recommendSupplierEmployee } from '../recommendations/supplier-employee.js';
import { supplierRequestDefaults } from '../recommendations/supplier-request.js';

export function createCollaborationResolvers({ collaboration, contextService, datasets }) {
  const actor = (request) => actorFromResolver(request).accountId;
  const mutation = (request) => ({ accountId: actor(request), id: request.payload?.id,
    expectedChangeNumber: request.payload?.expectedChangeNumber });
  return {
    collaborationList: (request) => collaboration.list({ accountId: actor(request) }),
    collaborationSummaries: (request) => collaboration.summaries({ accountId: actor(request) }),
    collaborationIssueList: (request) => {
      const { accountId, issueKey } = issueFromResolver(request);
      return collaboration.list({ accountId, issueKey });
    },
    collaborationIssueSummaries: (request) => {
      const { accountId, issueKey } = issueFromResolver(request);
      return collaboration.summaries({ accountId, issueKey });
    },
    collaborationRead: (request) => collaboration.read({ accountId: actor(request), id: request.payload?.id }),
    collaborationCreate: (request) => collaboration.create({ accountId: actor(request), input: request.payload?.input }),
    collaborationCreateFromIssue: async (request) => {
      const { accountId, issueKey } = issueFromResolver(request);
      const input = request.payload?.input;
      let template = null;
      if (request.payload?.useRecommendation) {
        // Recompute from asUser product reads. Browser proposal text is never
        // accepted as a source of policies, filters, or issue identity.
        const context = await contextService.collect({ accountId, issueKey, cloudId: request.context.cloudId });
        const recommendation = recommendSupplierEmployee(context);
        if (recommendation.status !== 'supported') throw new Error('A supported proposal is not available for this issue.');
        template = supplierRequestDefaults(recommendation.proposal);
      }
      return collaboration.create({ accountId, input, originIssueKey: issueKey, template });
    },
    collaborationInvite: (request) => collaboration.invite(mutation(request)),
    collaborationRevise: (request) => collaboration.revise({ ...mutation(request), input: request.payload?.input }),
    collaborationContribute: (request) => collaboration.contribute({ ...mutation(request), selection: request.payload?.selection }),
    collaborationApprove: (request) => collaboration.approve({ ...mutation(request),
      expectedRevision: request.payload?.expectedRevision, expectedDigest: request.payload?.expectedDigest }),
    collaborationReject: (request) => collaboration.reject(mutation(request)),
    collaborationCancel: (request) => collaboration.cancel(mutation(request)),
    collaborationRecordDecision: (request) => collaboration.recordDecision({ ...mutation(request),
      decision: request.payload?.decision, note: request.payload?.note }),
    collaborationPublishSummary: (request) => collaboration.publishSummary(mutation(request)),
    collaborationLinkReviewIssue: (request) => collaboration.linkReviewIssue({ ...mutation(request),
      issueKey: request.payload?.issueKey }),
    collaborationSetProtocol: (request) => collaboration.setProtocol({ ...mutation(request),
      clientAccountId: request.payload?.clientAccountId }),
    collaborationMyDatasets: (request) => datasets.list({ accountId: actor(request) }),
    collaborationSuggestions: (request) => collaboration.suggestions({ accountId: actor(request), query: request.payload?.query }),
  };
}
