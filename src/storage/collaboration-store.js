import { Filter, FilterConditions, WhereConditions } from '@forge/kvs';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ENTITY = 'collaboration-request';

function requestKey(id) {
  if (!UUID.test(id || '')) throw new Error('Resource unavailable.');
  return id;
}
const membershipKey = (accountId, id) => `collab-user:${accountId}:${requestKey(id)}`;

export function createCollaborationStore({ kvs }) {
  return {
    async get(id) {
      const value = await kvs.entity(ENTITY).get(requestKey(id));
      return value?.record || null;
    },
    async create(record, accountIds) {
      let transaction = kvs.transact().set(requestKey(record.id),
        { changeNumber: record.changeNumber, record }, { entityName: ENTITY });
      for (const accountId of accountIds) transaction = transaction.set(membershipKey(accountId, record.id), { id: record.id });
      await transaction.execute();
    },
    async update(previous, updated, oldAccounts, newAccounts) {
      // A conditional Custom Entity write is the compare-and-swap gate. Two
      // simultaneous decisions based on the same changeNumber cannot both win.
      const condition = new Filter().and('changeNumber', FilterConditions.equalTo(previous.changeNumber));
      let transaction = kvs.transact().set(requestKey(updated.id),
        { changeNumber: updated.changeNumber, record: updated },
        { entityName: ENTITY, conditions: condition });
      for (const accountId of newAccounts.filter((id) => !oldAccounts.includes(id))) {
        transaction = transaction.set(membershipKey(accountId, updated.id), { id: updated.id });
      }
      for (const accountId of oldAccounts.filter((id) => !newAccounts.includes(id))) {
        transaction = transaction.delete(membershipKey(accountId, updated.id));
      }
      try {
        await transaction.execute();
      } catch (error) {
        const current = await this.get(updated.id);
        if (current?.changeNumber !== previous.changeNumber) throw new Error('Request changed. Refresh and review the latest revision.');
        throw error;
      }
    },
    async idsFor(accountId) {
      const ids = [];
      let cursor;
      do {
        let query = kvs.query().where('key', WhereConditions.beginsWith(`collab-user:${accountId}:`)).limit(20);
        if (cursor) query = query.cursor(cursor);
        const page = await query.getMany();
        ids.push(...(page.results || []).map(({ value }) => value.id));
        cursor = page.nextCursor;
      } while (cursor);
      return [...new Set(ids)];
    },
  };
}
