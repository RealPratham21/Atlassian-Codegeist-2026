import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Button, Frame, Heading, Inline, Link, Lozenge, SectionMessage, Stack, Tab, TabList, TabPanel, Tabs, Text,
} from '@forge/react';
import { useBackend } from './api.js';
import { ErrorView, LoadingView } from './components.jsx';
import { ApprovalsView, RequestsView } from './collaboration.jsx';
import { displayDate, requestCounts, requestModel } from './request-model.js';
import { FindingPanel } from './finding-panel.jsx';

function Findings({ records, actorId, onOpen, onChanged }) {
  const findings = records.filter((record) => record.recipientAccountIds.includes(actorId) && record.execution?.status === 'completed' && record.execution.result);
  return <Stack space="space.150"><Heading size="medium">Findings</Heading>
    {findings.length === 0 && <Text>No completed findings are authorized for your account.</Text>}
    {findings.map((record) => <Stack key={record.id} space="space.100">
      <Heading size="small">{record.title}</Heading>
      <FindingPanel record={record} actorId={actorId} onChanged={onChanged} />
      <Button onClick={() => onOpen(record.id)}>View request</Button>
    </Stack>)}
  </Stack>;
}

function Audit({ records, onOpen }) {
  return <Stack space="space.150"><Heading size="medium">Audit Log</Heading>
    <Text>Recent activity from requests visible to your account.</Text>
    {records.flatMap((record) => record.activity.map((entry, index) => ({ record, entry, index })))
      .sort((a, b) => b.entry.at.localeCompare(a.entry.at)).slice(0, 100)
      .map(({ record, entry, index }) => <Stack key={`${record.id}-${index}`} space="space.050">
        <Text>{displayDate(entry.at)} · {record.participantProfiles?.[entry.actorAccountId] || 'Participant'} {entry.type.replaceAll('_', ' ')}</Text>
        <Button onClick={() => onOpen(record.id)}>{record.title}</Button>
      </Stack>)}
  </Stack>;
}

function Overview({ context, requests, onOpen, onNew }) {
  const { user, teams } = context;
  const counts = requestCounts(requests, user.accountId);
  const pending = requests.filter((record) => requestModel(record, user.accountId).pending);
  const recent = requests.slice(0, 4);
  return <Stack space="space.300">
    <Heading size="medium">Overview</Heading>
    <Text>Your confidential verification activity</Text>
    <Inline space="space.300">
      <Stack space="space.050"><Heading size="small">Your actions</Heading><Text>{counts.pending}</Text></Stack>
      <Stack space="space.050"><Heading size="small">In progress</Heading><Text>{counts.ongoing}</Text></Stack>
      <Stack space="space.050"><Heading size="small">Completed</Heading><Text>{counts.completed}</Text></Stack>
    </Inline>
    <Button appearance="primary" onClick={onNew}>View verification requests</Button>
    <Heading size="small">Next actions</Heading>
    {pending.length === 0 && <Text>No decisions are waiting for you.</Text>}
    {pending.map((record) => <Button key={record.id} onClick={() => onOpen(record.id)}>
      {record.title} · {requestModel(record, user.accountId).action}</Button>)}
    <Heading size="small">Recent requests</Heading>
    {recent.length === 0 && <Text>No requests yet. Start from a work item or create a standalone request.</Text>}
    {recent.map((record) => <Button key={record.id} onClick={() => onOpen(record.id)}>
      {record.title} · {requestModel(record, user.accountId).status}</Button>)}
    <Heading size="small">Recent findings</Heading>
    {requests.filter((record) => requestModel(record, user.accountId).outcome).slice(0, 3)
      .map((record) => <Button key={record.id} onClick={() => onOpen(record.id)}>
        {record.title} · {requestModel(record, user.accountId).outcome}</Button>)}
    {!requests.some((record) => requestModel(record, user.accountId).outcome) &&
      <Text>No findings disclosed to you yet.</Text>}
    {!teams.available && <SectionMessage appearance="warning" title="Team relationships unavailable">
      <Text>Team suggestions are unavailable. Named participants can still collaborate.</Text>
    </SectionMessage>}
  </Stack>;
}

function Workspace() {
  const [tab, setTab] = useState(0);
  const [focusId, setFocusId] = useState(null);
  const { data, error, loading, reload } = useBackend('workspaceContext');
  const requests = useBackend('collaborationList');
  useEffect(() => { const timer = setInterval(() => requests.reload(true), 10000);
    return () => clearInterval(timer); }, [requests.reload]);
  function openRequest(id) { setFocusId(id); setTab(1); }
  return <Stack space="space.400">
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
      <TabPanel><Overview context={data} requests={requests.data || []} onOpen={openRequest} onNew={() => setTab(1)} /></TabPanel>
      <TabPanel><RequestsView records={requests.data || []} actorId={data.user.accountId} onChanged={requests.reload}
        onDatasets={() => setTab(2)} focusId={focusId} /></TabPanel>
      <TabPanel><Frame resource="dataset-manager" /></TabPanel>
      <TabPanel><ApprovalsView records={requests.data || []} actorId={data.user.accountId} onOpen={openRequest} /></TabPanel>
      <TabPanel><Findings records={requests.data || []} actorId={data.user.accountId} onOpen={openRequest} onChanged={requests.reload} /></TabPanel>
      <TabPanel><Audit records={requests.data || []} onOpen={openRequest} /></TabPanel>
    </Tabs>}
  </Stack>;
}

ForgeReconciler.render(<Workspace />);
