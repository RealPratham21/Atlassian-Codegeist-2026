import { Filter, FilterConditions, WhereConditions } from '@forge/kvs';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ENTITY = 'collaboration-request';

function requestKey(id) {
  if (!UUID.test(id || '')) throw new Error('Resource unavailable.');
  return id;
}
const membershipKey = (accountId, id) => `collab-user:${accountId}:${requestKey(id)}`;

export function createCollaborationStore({ kvs, summarize = null }) {
  return {
    async get(id) {
      const value = await kvs.entity(ENTITY).get(requestKey(id));
      return value?.record || null;
    },
    async create(record, accountIds) {
      let transaction = kvs.transact().set(requestKey(record.id),
        { changeNumber: record.changeNumber, record }, { entityName: ENTITY });
      // An initiator may also be a data owner and a result recipient. Forge
      // transactions reject a key that appears twice, even if both writes
      // have the same value, so write each account projection once.
      for (const accountId of new Set(accountIds)) transaction = transaction.set(membershipKey(accountId, record.id),
        { id: record.id, ...(summarize ? { summary: summarize(record, accountId) } : {}) });
      await transaction.execute();
    },
    async update(previous, updated, oldAccounts, newAccounts, messages = [], deletes = []) {
      // A conditional Custom Entity write is the compare-and-swap gate. Two
      // simultaneous decisions based on the same changeNumber cannot both win.
      const condition = new Filter().and('changeNumber', FilterConditions.equalTo(previous.changeNumber));
      let transaction = kvs.transact().set(requestKey(updated.id),
        { changeNumber: updated.changeNumber, record: updated },
        { entityName: ENTITY, conditions: condition });
      // Updating each visible member's small list projection in the same
      // transaction keeps every tab's status in step with the authoritative
      // record. It costs a few bounded writes per mutation, but replaces the
      // repeated large record reads previously made by every open browser.
      for (const accountId of new Set(newAccounts)) {
        transaction = transaction.set(membershipKey(accountId, updated.id),
          { id: updated.id, ...(summarize ? { summary: summarize(updated, accountId) } : {}) });
      }
      for (const accountId of new Set(oldAccounts.filter((id) => !newAccounts.includes(id)))) {
        transaction = transaction.delete(membershipKey(accountId, updated.id));
      }
      // PSI envelopes and the state transition commit together. A losing
      // concurrent invocation cannot leave a message from the wrong session.
      for (const message of messages) transaction = transaction.set(message.key, message.value, undefined,
        { ttl: { unit: 'DAYS', value: 8 } });
      for (const key of deletes) transaction = transaction.delete(key);
      try {
        await transaction.execute();
      } catch (error) {
        const current = await this.get(updated.id);
        if (current?.changeNumber !== previous.changeNumber) throw new Error('Request changed. Refresh and review the latest revision.');
        throw error;
      }
    },
    async message(key) { return kvs.get(key); },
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
    async summariesFor(accountId) {
      const entries = [];
      let cursor;
      do {
        let query = kvs.query().where('key', WhereConditions.beginsWith(`collab-user:${accountId}:`)).limit(20);
        if (cursor) query = query.cursor(cursor);
        const page = await query.getMany();
        entries.push(...(page.results || []).map(({ value }) => value));
        cursor = page.nextCursor;
      } while (cursor);
      return [...new Map(entries.map((entry) => [entry.id, entry])).values()];
    },
  };
}
