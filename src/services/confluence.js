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

export function createConfluenceService({ api, route }) {
  async function discover() {
    // CQL discovers current policies in the shared space. No page ID or
    // organizational relationship is baked into the application.
    const cql = 'space = "NTOPS" AND type = page ORDER BY lastmodified DESC';
    const searchResponse = await api.asUser().requestConfluence(
      route`/wiki/rest/api/search?cql=${cql}&limit=25`
    );
    if (!searchResponse.ok) throw new Error(`Confluence search failed (HTTP ${searchResponse.status}).`);
    const search = await searchResponse.json();
    const results = (search.results || []).filter((result) => result.content?.id);
    const baseUrl = search._links?.base || 'https://one-atlas-uclu.atlassian.net/wiki';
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
        url: page._links?.webui ? `${baseUrl}${page._links.webui}` :
          `${baseUrl}/pages/viewpage.action?pageId=${page.id}`,
        body: page.body?.storage?.value,
      };
    }));
    return { spaceKey: 'NTOPS', count: pages.length, hasMore: Boolean(search._links?.next), pages };
  }

  async function searchRelevant(terms) {
    // Only issue-derived, validated words enter CQL. Limit candidates before
    // fetching page bodies so analysis does not indiscriminately read NTOPS.
    const words = [...new Set((terms || []).map((term) => String(term).toLowerCase()))]
      .filter((term) => /^[a-z][a-z0-9-]{2,}$/.test(term)).slice(0, 5);
    if (!words.length) return { pages: [], searchTerms: [], hasMore: false };
    const clause = words.map((term) => `text ~ "${term}"`).join(' OR ');
    const cql = `space = "NTOPS" AND type = page AND (${clause}) ORDER BY lastmodified DESC`;
    const response = await api.asUser().requestConfluence(route`/wiki/rest/api/search?cql=${cql}&limit=12`);
    if (!response.ok) throw new Error(`Confluence contextual search failed (HTTP ${response.status}).`);
    const search = await response.json();
    const baseUrl = search._links?.base || 'https://one-atlas-uclu.atlassian.net/wiki';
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
        url: page._links?.webui ? `${baseUrl}${page._links.webui}` :
          `${baseUrl}/pages/viewpage.action?pageId=${page.id}`,
        text: storageToText(page.body?.storage?.value).slice(0, 20000),
      };
    }));
    return { pages: pages.filter(Boolean), searchTerms: words, hasMore: Boolean(search._links?.next) };
  }
  return { discover, searchRelevant };
}
