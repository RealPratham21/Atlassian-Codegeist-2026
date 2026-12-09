export function createRequestStore({ kvs }) {
  function key(id) {
    if (!/^[0-9a-f]{8}-[0-9a-f-]{27,}$/.test(id || '')) throw new Error('Invalid request ID.');
    return `diagnostic-request:${id}`;
  }

  // KVS is app-scoped storage, so every read is authorized in the service
  // layer. A key's presence alone is never permission to return its value.
  return {
    get: (id) => kvs.get(key(id)),
    set: (item) => kvs.set(key(item.id), item),
  };
}
