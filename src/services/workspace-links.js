const KEY = 'private-match:workspace-link';
const APP_ID = '6de4662f-32fe-46e7-8f28-a7aab0047a76';

export function createWorkspaceLinks({ kvs, jira }) {
  return {
    async get() { return await kvs.get(KEY) || null; },
    async register(location) {
      if (typeof location !== 'string' || location.length > 500) throw new Error('Invalid workspace URL.');
      const candidate = new URL(location);
      const base = new URL(await jira.getSiteUrl());
      // The browser supplies location, so validate both tenant and Forge app
      // route before using it in a Rovo response. Remove any request selector
      // before saving the reusable workspace base URL.
      if (candidate.origin !== base.origin || !new RegExp(`^/jira/apps/${APP_ID}/[a-f0-9-]{36}$`, 'i').test(candidate.pathname))
        throw new Error('Invalid workspace URL.');
      candidate.search = '';
      candidate.hash = '';
      const url = candidate.toString();
      if (await kvs.get(KEY) !== url) await kvs.set(KEY, url);
      return url;
    },
  };
}
