import React from 'react';
import ForgeReconciler, {
  Frame, Heading, Inline, SectionMessage, Stack, Tab, TabList, TabPanel, Tabs, Text,
} from '@forge/react';
import { useBackend } from './api.js';
import { ErrorView, FutureSection, LoadingView } from './components.jsx';
import { ApprovalsView, RequestOverview, RequestsView } from './collaboration.jsx';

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
  const { data, error, loading, reload } = useBackend('workspaceContext');
  const requests = useBackend('collaborationList');
  return <Stack space="space.400">
    <Heading size="large">Private Match</Heading>
    <Text>Confidential verification workspace</Text>
    {loading && <LoadingView />}
    {!loading && error && <ErrorView message={error} onRetry={reload} />}
    {!requests.loading && requests.error && <ErrorView message={requests.error} onRetry={requests.reload} />}
    {!loading && data && <Tabs id="private-match-workspace">
      <TabList>
        <Tab>Overview</Tab>
        <Tab>Verification Requests</Tab>
        <Tab>Datasets</Tab>
        <Tab>Approvals</Tab>
        <Tab>Findings</Tab>
        <Tab>Audit Log</Tab>
      </TabList>
      <TabPanel><Overview context={data} requests={requests.data || []} /></TabPanel>
      <TabPanel><RequestsView records={requests.data || []} actorId={data.user.accountId} onChanged={requests.reload} /></TabPanel>
      <TabPanel><Frame resource="dataset-manager" /></TabPanel>
      <TabPanel><ApprovalsView records={requests.data || []} actorId={data.user.accountId} onChanged={requests.reload} /></TabPanel>
      <TabPanel><FutureSection title="No findings available" description="Only findings authorized for your account will appear here after verification is implemented." /></TabPanel>
      <TabPanel><FutureSection title="Request activity is shown in each request" description="Execution and disclosure audit entries will appear after those workflows are implemented." /></TabPanel>
    </Tabs>}
  </Stack>;
}

ForgeReconciler.render(<Workspace />);
