// Accept current IDs and the legacy SHA-1 shape for compatible deployments.
// This rejects malformed transport headers, not unknown-but-well-formed IDs:
// Next.js still owns action lookup, authorization and origin validation.
const SERVER_ACTION_ID = /^(?:[a-f0-9]{40}|[a-f0-9]{42})$/;

export function isMalformedServerActionRequest(method: string, actionId: string | null): boolean {
  return method === 'POST' && actionId !== null && !SERVER_ACTION_ID.test(actionId);
}
