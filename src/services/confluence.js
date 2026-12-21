// Confluence storage format is HTML. Extract text for evidence matching; never
// render or execute this markup in the recommendation panel.
export function storageToText(storage) {
  return String(storage || '')
    .replace(/<\/(?:p|li|h[1-6]|tr|div)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

export function createConfluenceService({ api, route, getSiteUrl }) {
  async function pageBase(search, page) {
    // Confluence search normally provides the tenant base URL. If it does not,
    // derive it from this installation's Jira site instead of a demo tenant.
    const base = search._links?.base || page?._links?.base ||
      (getSiteUrl && `${(await getSiteUrl()).replace(/\/$/, '')}/wiki`);
    if (!base) throw new Error('Confluence did not provide a site URL for policy links.');
    return base.replace(/\/$/, '');
  }
  async function pageUrl(search, page) {
    const base = await pageBase(search, page);
    return page._links?.webui ? `${base}${page._links.webui}` :
      `${base}/pages/viewpage.action?pageId=${page.id}`;
  }
  async function readPolicySummary(id, expectedVersion) {
    if (!/^\d{1,30}$/.test(String(id || ''))) throw new Error('Invalid policy ID.');
    const response = await api.asUser().requestConfluence(route`/wiki/api/v2/pages/${id}?body-format=storage`);
    // A recipient's access to a finding does not imply access to the source
    // page. A missing or restricted policy is represented without its text.
    if (response.status === 403 || response.status === 404) return { available: false };
    if (!response.ok) throw new Error(`Confluence policy retrieval failed (HTTP ${response.status}).`);
    const page = await response.json();
    const version = page.version?.number;
    if (version !== expectedVersion) return { available: false, currentVersion: version,
      note: 'The policy changed since the verification; review the linked page.' };
    return { available: true, version, excerpt: storageToText(page.body?.storage?.value).slice(0, 400) };
  }
  async function discover() {
    // The diagnostic shows recent accessible pages across this installation.
    // Contextual recommendation uses the narrower issue-derived search below.
    const cql = 'type = page ORDER BY lastmodified DESC';
    const searchResponse = await api.asUser().requestConfluence(
      route`/wiki/rest/api/search?cql=${cql}&limit=25`
    );
    if (!searchResponse.ok) throw new Error(`Confluence search failed (HTTP ${searchResponse.status}).`);
    const search = await searchResponse.json();
    const results = (search.results || []).filter((result) => result.content?.id);
    const pages = await Promise.all(results.map(async (result) => {
      const response = await api.asUser().requestConfluence(
        route`/wiki/api/v2/pages/${result.content.id}?body-format=storage`
      );
      if (!response.ok) throw new Error(`Confluence page ${result.content.id} failed (HTTP ${response.status}).`);
      const page = await response.json();
      return {
        id: page.id,
        title: page.title,
        spaceId: page.spaceId,
        status: page.status,
        version: page.version?.number,
        updatedAt: page.version?.createdAt,
        url: await pageUrl(search, page),
        body: page.body?.storage?.value,
      };
    }));
    return { spaceKey: null, count: pages.length, hasMore: Boolean(search._links?.next), pages };
  }

  async function searchRelevant(terms) {
    // Only issue-derived, validated words enter CQL. Search pages the user can
    // access across the site, then bound candidates before reading bodies.
    const words = [...new Set((terms || []).map((term) => String(term).toLowerCase()))]
      .filter((term) => /^[a-z][a-z0-9-]{2,}$/.test(term)).slice(0, 5);
    if (!words.length) return { pages: [], searchTerms: [], hasMore: false };
    const clause = words.map((term) => `text ~ "${term}"`).join(' OR ');
    const cql = `type = page AND (${clause}) ORDER BY lastmodified DESC`;
    const response = await api.asUser().requestConfluence(route`/wiki/rest/api/search?cql=${cql}&limit=12`);
    if (!response.ok) throw new Error(`Confluence contextual search failed (HTTP ${response.status}).`);
    const search = await response.json();
    const candidates = (search.results || []).filter((item) => item.content?.id)
      .map((item) => ({ ...item, score: words.reduce((sum, word) =>
        sum + (String(item.content?.title || '').toLowerCase().includes(word) ? 3 : 0) +
        (String(item.excerpt || '').toLowerCase().includes(word) ? 1 : 0), 0) }))
      .sort((a, b) => b.score - a.score).slice(0, 6);
    const pages = await Promise.all(candidates.map(async ({ content }) => {
      const pageResponse = await api.asUser().requestConfluence(
        route`/wiki/api/v2/pages/${content.id}?body-format=storage`
      );
      if (pageResponse.status === 403 || pageResponse.status === 404) return null;
      if (!pageResponse.ok) throw new Error(`Confluence policy retrieval failed (HTTP ${pageResponse.status}).`);
      const page = await pageResponse.json();
      return {
        id: page.id,
        title: page.title,
        version: page.version?.number,
        url: await pageUrl(search, page),
        text: storageToText(page.body?.storage?.value).slice(0, 20000),
      };
    }));
    return { pages: pages.filter(Boolean), searchTerms: words, hasMore: Boolean(search._links?.next) };
  }
  return { discover, searchRelevant, readPolicySummary };
}
