import { rovo } from '@forge/bridge';

// Bridge opens the same Forge agent in a sidebar. Prompts include only an
// issue key or request ID; the action rechecks authorization on every call.
export async function openPrivateMatchAgent(prompt) {
  if (!(await rovo.isEnabled())) throw new Error('Rovo is not enabled on this site.');
  await rovo.open({ type: 'forge', agentName: 'Private Match',
    agentKey: 'private-match-diagnostic-agent', prompt });
}
