export function createRovoActions({ requests }) {
  return {
    async getSampleRequestStatus(payload, context) {
      try {
        // The model may supply a request ID but never an identity. Forge's
        // function context supplies the authenticated principal.
        const accountId = context?.principal?.accountId ?? context?.accountId;
        const item = await requests.read({ accountId, requestId: payload?.requestId });
        return { requestId: item.id, status: item.status };
      } catch {
        return { status: 'unavailable' };
      }
    },
  };
}
