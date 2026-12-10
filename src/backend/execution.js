import { actorFromResolver } from './identity.js';

// The browser supplies session identifiers and opaque PSI protobuf messages.
// Identity always comes from Forge's signed invocation context.
export function createExecutionResolvers({ execution }) {
  const args = (request) => ({ ...request.payload, accountId: actorFromResolver(request).accountId });
  return {
    executionIdentity: (request) => actorFromResolver(request),
    executionStart: (request) => execution.start(args(request)),
    executionInbox: (request) => execution.inbox(args(request)),
    executionSubmitRequest: (request) => execution.submitRequest(args(request)),
    executionSubmitResponse: (request) => execution.submitResponse(args(request)),
    executionComplete: (request) => execution.complete(args(request)),
    executionFail: (request) => execution.fail(args(request)),
  };
}
