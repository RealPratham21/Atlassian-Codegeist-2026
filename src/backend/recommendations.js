import { issueFromResolver } from './identity.js';
import { recommendSupplierEmployee } from '../recommendations/supplier-employee.js';

function redactText(value) {
  return String(value || '')
    .replace(/\b[A-Z]{2}\d{2}[A-Z0-9]{8,30}\b/g, '[redacted identifier]')
    .replace(/\b\d[\d -]{7,}\d\b/g, '[redacted identifier]');
}

function publicSource(source) {
  return source && { ...source };
}

export function publicContext(context) {
  // The resolver analyzes full Jira and Confluence text privately. Return only
  // bounded, sourced summaries to the panel. Never log or return raw bank data.
  return {
    issue: {
      key: context.issue.key, summary: redactText(context.issue.summary),
      status: context.issue.status, labels: context.issue.labels.map(redactText),
      project: context.issue.project, assignee: context.issue.assignee,
      source: publicSource(context.issue.source),
    },
    dependencies: context.dependencies.map((item) => ({
      key: item.key, relation: item.relation, summary: redactText(item.summary),
      status: item.status, source: publicSource(item.source),
    })),
    policies: context.policies.map((item) => ({
      title: redactText(item.title), source: publicSource(item.source),
    })),
    teams: context.teams,
    policySearch: context.policySearch,
    warnings: context.warnings,
  };
}

export function publicRecommendation(result) {
  if (!result.proposal) return { ...result, reason: redactText(result.reason) };
  const proposal = result.proposal;
  return {
    ...result,
    reason: redactText(result.reason),
    proposal: {
      ...proposal,
      origin: { ...proposal.origin, summary: redactText(proposal.origin.summary) },
      subject: proposal.subject && { ...proposal.subject, name: proposal.subject.name && redactText(proposal.subject.name) },
      policies: proposal.policies.map((item) => ({
        ...item, title: redactText(item.title), evidenceExcerpt: redactText(item.evidenceExcerpt),
      })),
      dependencies: proposal.dependencies.map((item) => ({
        ...item, summary: redactText(item.summary),
      })),
      consequences: proposal.consequences.map((item) => ({
        ...item, text: redactText(item.text),
      })),
      evidence: proposal.evidence.map((item) => ({ ...item, claim: redactText(item.claim) })),
    },
  };
}

export function createRecommendationResolvers({ contextService }) {
  return {
    analyzeIssue: async (request) => {
      // Ignore payload issue keys and user IDs. Forge supplies the actual actor
      // and issue panel extension context, and every product read runs asUser.
      const caller = issueFromResolver(request);
      const context = await contextService.collect({ ...caller, cloudId: request.context.cloudId });
      const recommendation = recommendSupplierEmployee(context);
      return { context: publicContext(context), recommendation: publicRecommendation(recommendation) };
    },
  };
}
