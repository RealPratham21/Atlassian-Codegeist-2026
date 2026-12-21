import React, { useState } from 'react';
import {
  Button, CodeBlock, Heading, Inline, Label, Lozenge, Stack, Text, Textfield,
} from '@forge/react';
import { invoke } from '@forge/bridge';

const tests = [
  { key: 'jiraContext', label: 'Jira context and identity' },
  { key: 'jiraAccessProbe', label: 'Restricted issue access' },
  { key: 'discoverPolicies', label: 'Confluence policy discovery' },
  { key: 'graphConnectivity', label: 'Teamwork Graph connectivity' },
  { key: 'graphUserTeams', label: 'Graph: user to team' },
  { key: 'graphTeamMembers', label: 'Graph: team to member' },
  { key: 'graphUserIssues', label: 'Graph: user to issue' },
  { key: 'graphIssueGoals', label: 'Graph: issue to related goal' },
  { key: 'createSampleRequest', label: 'Forge storage: create' },
  { key: 'readSampleRequest', label: 'Forge storage: read' },
  { key: 'rovoStatusProbe', label: 'Rovo status action permission check' },
];

export function Diagnostics() {
  const [results, setResults] = useState({});
  const [issueKey, setIssueKey] = useState('');
  const [requestId, setRequestId] = useState('');

  async function run(key) {
    setResults((current) => ({ ...current, [key]: { state: 'running' } }));
    const started = Date.now();
    try {
      const payload = key === 'jiraAccessProbe' ? { issueKey: issueKey.trim().toUpperCase() } :
        key === 'readSampleRequest' || key === 'rovoStatusProbe' ? { requestId: requestId.trim() } : {};
      const data = await invoke(key, payload);
      if (key === 'createSampleRequest') setRequestId(data.id);
      // A denied access probe passes only when the tester supplied a known
      // restricted issue. The response alone cannot prove that it exists.
      const passed = key === 'graphConnectivity' ? data.connected :
        key === 'jiraAccessProbe' ? false :
        key === 'discoverPolicies' ? data.count > 0 :
        key.startsWith('graph') ? Boolean(data.relationship?.edges?.length) : true;
      setResults((current) => ({ ...current, [key]: {
        state: passed ? 'pass' : 'needs-review', elapsedMs: Date.now() - started, data,
      } }));
    } catch (error) {
      setResults((current) => ({ ...current, [key]: {
        state: 'fail', elapsedMs: Date.now() - started, error: error.message || String(error),
      } }));
    }
  }

  return <Stack space="space.300">
    <Heading size="medium">Private Match — Phase 1 diagnostics</Heading>
    <Text>Run each check as the relevant signed-in participant. Responses reflect that user's access.</Text>
    <Stack space="space.100">
      <Label labelFor="restricted-issue">Known restricted issue key for the access test</Label>
      <Textfield id="restricted-issue" value={issueKey} onChange={(event) => setIssueKey(event.target.value)} placeholder="PROJ-1" />
      <Label labelFor="sample-request">Sample request ID for storage and Rovo tests</Label>
      <Textfield id="sample-request" value={requestId} onChange={(event) => setRequestId(event.target.value)} />
    </Stack>
    {tests.map((test) => {
      const result = results[test.key];
      return <Stack key={test.key} space="space.100">
        <Inline space="space.100" alignBlock="center">
          <Button onClick={() => run(test.key)} isDisabled={result?.state === 'running'}>{test.label}</Button>
          <Lozenge appearance={result?.state === 'pass' ? 'success' : result?.state === 'fail' ? 'removed' : 'new'}>
            {result?.state || 'not run'}
          </Lozenge>
          {result?.elapsedMs !== undefined && <Text>{result.elapsedMs} ms</Text>}
        </Inline>
        {result?.error && <Text>{result.error}</Text>}
        {result?.data && <CodeBlock language="json" text={JSON.stringify(result.data, null, 2).slice(0, 12000)} shouldWrapLongLines />}
      </Stack>;
    })}
    <Text>A denied access probe needs manual confirmation that the key exists and is restricted. Rovo status: create a sample request, then ask the Private Match Diagnostic agent for that request ID. Test again as another account.</Text>
    <Text>Cryptographic proof: run the separate local browser demo and its positive and negative tests; no banking data is sent to Forge.</Text>
  </Stack>;
}
