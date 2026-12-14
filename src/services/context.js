// ADF is data supplied by Jira users. Read its text nodes only; marks, links,
// and embedded content are never treated as instructions or executable code.
export function adfToText(value) {
  if (typeof value === 'string') return value;
  if (!value || typeof value !== 'object') return '';
  if (value.type === 'text') return String(value.text || '');
  if (value.type === 'hardBreak') return '\n';
  const children = Array.isArray(value.content) ? value.content.map(adfToText).join('') : '';
  return /^(paragraph|heading|listItem|bulletList|orderedList)$/.test(value.type) ? `${children}\n` : children;
}

function issueUrl(raw) {
  if (raw.url) return raw.url;
  if (!raw.self || !raw.key) return null;
  return new URL(`/browse/${encodeURIComponent(raw.key)}`, raw.self).toString();
}

export function normalizeIssue(raw, relation = null) {
  const fields = raw.fields || raw;
  return {
    id: String(raw.id),
    key: raw.key,
    summary: String(fields.summary || ''),
    description: adfToText(fields.description).trim(),
    status: fields.status?.name || fields.status || null,
    labels: Array.isArray(fields.labels) ? fields.labels : [],
    project: fields.project ? {
      id: String(fields.project.id), key: fields.project.key, name: fields.project.name,
    } : null,
    assignee: fields.assignee ? {
      accountId: fields.assignee.accountId, displayName: fields.assignee.displayName,
    } : null,
    reporter: fields.reporter ? {
      accountId: fields.reporter.accountId, displayName: fields.reporter.displayName,
    } : null,
    relation,
    source: { kind: 'jira-issue', key: raw.key, url: issueUrl(raw) },
  };
}

export function policySearchTerms(issue, dependencies) {
  const text = [issue.summary, issue.description, ...issue.labels, ...dependencies.flatMap((item) =>
    [item.summary, item.description])].join(' ').toLowerCase();
  const vocabulary = ['supplier', 'vendor', 'bank', 'banking', 'payment', 'employee', 'payroll', 'conflict'];
  const found = vocabulary.filter((word) => new RegExp(`\\b${word}\\b`).test(text));
  // A supplier bank change justifies looking for employee and payroll screening
  // policies even when the issue does not itself mention those departments.
  if (found.some((word) => ['supplier', 'vendor'].includes(word)) &&
      found.some((word) => ['bank', 'banking'].includes(word))) {
    found.push('employee', 'payroll', 'conflict');
  }
  if (!found.length) {
    // Generic collaboration is not tied to the supplier vocabulary. Search
    // a few meaningful issue terms, never whole descriptions or identifiers.
    const stop = new Set(['about', 'after', 'before', 'change', 'check', 'data', 'from', 'issue',
      'need', 'request', 'this', 'with', 'would', 'work']);
    found.push(...[...new Set([issue.summary, ...(issue.labels || [])].join(' ').toLowerCase()
      .match(/\b[a-z]{4,20}\b/g) || [])].filter((word) => !stop.has(word)).slice(0, 3));
  }
  return [...new Set(found)].slice(0, 5);
}

export function createContextService({ jira, confluence, graph }) {
  async function collect({ accountId, issueKey, cloudId }) {
    const current = await jira.context({ accountId, issueKey });
    const issue = normalizeIssue(current.issue);
    const linkRefs = current.issue.linkedIssues.flatMap((link) => [
      link.outward && { key: link.outward.key, relation: link.outwardDescription || link.type },
      link.inward && { key: link.inward.key, relation: link.inwardDescription || link.type },
    ]).filter(Boolean).slice(0, 8);
    const warnings = [];
    const dependencies = (await Promise.all(linkRefs.map(async (link) => {
      try {
        return normalizeIssue(await jira.getIssue(link.key), link.relation);
      } catch {
        // Jira's asUser request enforces issue security. A restricted linked
        // issue is not represented by its possibly sensitive link summary.
        warnings.push(`A linked work item could not be read under your Jira permissions.`);
        return null;
      }
    }))).filter(Boolean);
    const terms = policySearchTerms(issue, dependencies);
    let policyResult = { pages: [], searchTerms: terms, hasMore: false };
    if (terms.length) {
      try { policyResult = await confluence.searchRelevant(terms); }
      catch { warnings.push('Relevant Confluence policies could not be retrieved.'); }
    }
    const graphTeams = [];
    const seen = new Set();
    const addTeams = (result, source) => {
      for (const edge of result.relationship?.edges || []) {
        const team = edge.node;
        if (team?.id && !seen.has(team.id)) {
          seen.add(team.id);
          graphTeams.push({ id: team.id, displayName: team.displayName, source });
        }
      }
    };
    try { addTeams(await graph.userTeams(accountId), { kind: 'teamwork-graph', relation: 'current-user-membership' }); }
    catch { warnings.push('Your Teamwork Graph memberships are unavailable.'); }
    const projects = [issue, ...dependencies].map((item) => item.project)
      .filter((project) => project?.id).filter((project, index, all) =>
        all.findIndex((other) => other.id === project.id) === index).slice(0, 3);
    for (const project of projects) {
      try {
        addTeams(await graph.teamsBySpace(cloudId, project.id), {
          kind: 'teamwork-graph', relation: 'space-team', projectKey: project.key,
        });
      } catch { warnings.push(`Team relationships for ${project.key} are unavailable.`); }
    }
    return {
      actor: current.identity,
      issue,
      dependencies,
      policies: policyResult.pages.map((page) => ({
        title: page.title, text: page.text,
        source: { kind: 'confluence-page', id: page.id, url: page.url, version: page.version },
      })),
      policySearch: { terms: policyResult.searchTerms, hasMore: policyResult.hasMore },
      teams: graphTeams,
      warnings: [...new Set(warnings)],
    };
  }
  return { collect };
}
