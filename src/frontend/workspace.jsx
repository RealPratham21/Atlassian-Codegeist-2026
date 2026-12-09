import React from 'react';
import ForgeReconciler, {
  Frame, Heading, Inline, SectionMessage, Stack, Tab, TabList, TabPanel, Tabs, Text,
} from '@forge/react';
import { useBackend } from './api.js';
import { ErrorView, FutureSection, LoadingView } from './components.jsx';

function Overview({ context }) {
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
    <FutureSection title="No verification activity yet" description="Requests, approvals, and findings will appear here after their workflows are implemented." />
  </Stack>;
}

function Workspace() {
  const { data, error, loading, reload } = useBackend('workspaceContext');
  return <Stack space="space.400">
    <Heading size="large">Private Match</Heading>
    <Text>Confidential verification workspace</Text>
    {loading && <LoadingView />}
    {!loading && error && <ErrorView message={error} onRetry={reload} />}
    {!loading && data && <Tabs id="private-match-workspace">
      <TabList>
        <Tab>Overview</Tab>
        <Tab>Verification Requests</Tab>
        <Tab>Datasets</Tab>
        <Tab>Approvals</Tab>
        <Tab>Findings</Tab>
        <Tab>Audit Log</Tab>
      </TabList>
      <TabPanel><Overview context={data} /></TabPanel>
      <TabPanel><FutureSection title="No verification requests" description="A request will identify its purpose, participants, scope, and permitted outputs when this workflow is introduced." /></TabPanel>
      <TabPanel><Frame resource="dataset-manager" /></TabPanel>
      <TabPanel><FutureSection title="No approvals to review" description="Independent data-owner approval decisions will appear here when requests are enabled." /></TabPanel>
      <TabPanel><FutureSection title="No findings available" description="Only findings authorized for your account will appear here after verification is implemented." /></TabPanel>
      <TabPanel><FutureSection title="No audit entries" description="Request, approval, execution, and disclosure events will be recorded in a later phase." /></TabPanel>
    </Tabs>}
  </Stack>;
}

ForgeReconciler.render(<Workspace />);
