import { WhereConditions } from '@forge/kvs';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function createDatasetStore({ kvs }) {
  // Including the authenticated owner in the key makes list queries narrow and
  // ensures a guessed ID is never looked up under another person's namespace.
  const prefix = (ownerAccountId) => `dataset:v1:${ownerAccountId}:`;
  const key = (ownerAccountId, id) => {
    if (!UUID.test(id || '')) throw new Error('Resource unavailable.');
    return `${prefix(ownerAccountId)}${id}`;
  };

  return {
    get: (ownerAccountId, id) => kvs.get(key(ownerAccountId, id)),
    set: (record) => kvs.set(key(record.ownerAccountId, record.id), record),
    async list(ownerAccountId) {
      const records = [];
      let cursor;
      do {
        let query = kvs.query().where('key', WhereConditions.beginsWith(prefix(ownerAccountId))).limit(20);
        if (cursor) query = query.cursor(cursor);
        const page = await query.getMany();
        records.push(...(page.results || []).map(({ value }) => value));
        cursor = page.nextCursor;
      } while (cursor);
      return records;
    },
  };
}
