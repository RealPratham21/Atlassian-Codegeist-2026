import React, { useState } from 'react';
import ForgeReconciler, {
  Frame, Heading, Inline, SectionMessage, Stack, Tab, TabList, TabPanel, Tabs, Text,
} from '@forge/react';
import { useBackend } from './api.js';
import { ErrorView, LoadingView } from './components.jsx';
import { ApprovalsView, RequestOverview, RequestsView } from './collaboration.jsx';

function Findings({ records, actorId }) {
  const findings = records.filter((record) => record.recipientAccountIds.includes(actorId) && record.execution?.status === 'completed' && record.execution.result);
  return <Stack space="space.150"><Heading size="medium">Findings</Heading>
    {findings.length === 0 && <Text>No completed findings are authorized for your account.</Text>}
    {findings.map((record) => <Stack key={record.id} space="space.050">
      <Heading size="small">{record.title}</Heading>
      <Text>{record.operation === 'overlap'
        ? record.execution.result.overlap ? 'Overlap detected' : 'No overlap detected'
        : `${record.execution.result.count} matching identifiers`}</Text>
      <Text>Request {record.id} · revision {record.revision} · completed {record.execution.completedAt}</Text>
    </Stack>)}
  </Stack>;
}

function Audit({ records }) {
  return <Stack space="space.150"><Heading size="medium">Audit Log</Heading>
    <Text>Actions on requests visible to your account. No CSV rows, keys, or PSI messages are recorded here.</Text>
    {records.flatMap((record) => record.activity.map((entry, index) => ({ record, entry, index })))
      .sort((a, b) => b.entry.at.localeCompare(a.entry.at)).slice(0, 100)
      .map(({ record, entry, index }) => <Text key={`${record.id}-${index}`}>{entry.at} · {record.title} · {entry.type}</Text>)}
  </Stack>;
}

function Overview({ context, requests }) {
  const { user, teams } = context;
  return <Stack space="space.300">
    <Heading size="medium">Overview</Heading>
    <Text>Signed in as {user.displayName || user.accountId}.</Text>
    <Heading size="small">Organizational context</Heading>
    {!teams.available && <SectionMessage appearance="warning" title="Team relationships unavailable">
      <Text>Teamwork Graph could not return memberships. Verification access is never inferred from team membership.</Text>
    </SectionMessage>}
    {teams.available && teams.items.length === 0 && <Text>No accessible team memberships were returned.</Text>}
    {teams.available && teams.items.map((team) =>
      <Inline key={team.id} space="space.100"><Text>{team.displayName || team.id}</Text></Inline>
    )}
    {teams.hasMore && <Text>Additional memberships may be available.</Text>}
    <RequestOverview records={requests} actorId={user.accountId} />
  </Stack>;
}

function Workspace() {
  const [tab, setTab] = useState(0);
  const { data, error, loading, reload } = useBackend('workspaceContext');
  const requests = useBackend('collaborationList');
  return <Stack space="space.400">
    <Heading size="large">Private Match</Heading>
    <Text>Confidential verification workspace</Text>
    {loading && <LoadingView />}
    {!loading && error && <ErrorView message={error} onRetry={reload} />}
    {!requests.loading && requests.error && <ErrorView message={requests.error} onRetry={requests.reload} />}
    {!loading && data && <Tabs id="private-match-workspace" selected={tab} onChange={setTab}>
      <TabList>
        <Tab>Overview</Tab>
        <Tab>Verification Requests</Tab>
        <Tab>Datasets</Tab>
        <Tab>Approvals</Tab>
        <Tab>Findings</Tab>
        <Tab>Audit Log</Tab>
      </TabList>
      <TabPanel><Overview context={data} requests={requests.data || []} /></TabPanel>
      <TabPanel><RequestsView records={requests.data || []} actorId={data.user.accountId} onChanged={requests.reload} onExecute={() => setTab(2)} /></TabPanel>
      <TabPanel><Frame resource="dataset-manager" /></TabPanel>
      <TabPanel><ApprovalsView records={requests.data || []} actorId={data.user.accountId} onChanged={requests.reload} onExecute={() => setTab(2)} /></TabPanel>
      <TabPanel><Findings records={requests.data || []} actorId={data.user.accountId} /></TabPanel>
      <TabPanel><Audit records={requests.data || []} /></TabPanel>
    </Tabs>}
  </Stack>;
}

ForgeReconciler.render(<Workspace />);
