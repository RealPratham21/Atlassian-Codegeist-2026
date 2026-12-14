import React, { useEffect, useRef, useState } from 'react';
import ForgeReconciler, {
  Button, Frame, Heading, Inline, Link, Lozenge, SectionMessage, Stack, Tab, TabList, TabPanel, Tabs, Text,
} from '@forge/react';
import { invoke, view } from '@forge/bridge';
import { useBackend, useRefreshOnAppEvent, useRefreshOnFocus, useVisiblePolling } from './api.js';
import { ErrorView, LoadingView } from './components.jsx';
import { ApprovalsView, RequestsView } from './collaboration.jsx';
import { displayDate, requestCounts, requestModel } from './request-model.js';
import { findingModel } from './finding-model.js';
import { openPrivateMatchAgent } from './rovo.js';

function Findings({ records, actorId, onOpen, onExplain }) {
  const findings = records.filter((record) => record.recipientAccountIds.includes(actorId) && record.execution?.status === 'completed' && record.execution.result);
  return <Stack space="space.150"><Heading size="medium">Findings</Heading>
    {findings.length === 0 && <Text>No completed findings are authorized for your account.</Text>}
    {findings.map((record) => <Stack key={record.id} space="space.100">
      <Heading size="small">{record.title}</Heading>
      <Lozenge>{findingModel(record)?.outcome}</Lozenge>
      <Text>{record.summary}</Text>
      <Button onClick={() => onOpen(record.id)}>View finding and evidence</Button>
      <Button onClick={() => onExplain(record.id)}>Explain with Private Match</Button>
    </Stack>)}
  </Stack>;
}

function Audit({ onOpen }) {
  // The full activity ledger can be large. Load it only when someone opens
  // Audit Log; normal list and overview reads use bounded summaries.
  const records = useBackend('collaborationList');
  return <Stack space="space.150"><Heading size="medium">Audit Log</Heading>
    <Text>Recent activity from requests visible to your account.</Text>
    <Button onClick={() => records.reload(true)}>Refresh activity</Button>
    {records.loading && <LoadingView />}
    {records.error && <ErrorView message={records.error} onRetry={records.reload} />}
    {(records.data || []).flatMap((record) => record.activity.map((entry, index) => ({ record, entry, index })))
      .sort((a, b) => b.entry.at.localeCompare(a.entry.at)).slice(0, 100)
      .map(({ record, entry, index }) => <Stack key={`${record.id}-${index}`} space="space.050">
        <Text>{displayDate(entry.at)} · {record.participantProfiles?.[entry.actorAccountId] || 'Participant'} {entry.type.replaceAll('_', ' ')}</Text>
        <Button onClick={() => onOpen(record.id)}>{record.title}</Button>
      </Stack>)}
  </Stack>;
}

function Overview({ context, requests, onOpen, onNew, onAsk }) {
  const { user, teams } = context;
  const counts = requestCounts(requests, user.accountId);
  const pending = requests.filter((record) => requestModel(record, user.accountId).pending);
  const ongoing = requests.filter((record) => !requestModel(record, user.accountId).completed && !requestModel(record, user.accountId).closed);
  const recent = requests.slice(0, 4);
  return <Stack space="space.300">
    <Heading size="medium">Overview</Heading>
    <Text>Your confidential verification activity</Text>
    <Inline space="space.300">
      <Stack space="space.050"><Heading size="small">Your actions</Heading><Text>{counts.pending}</Text></Stack>
      <Stack space="space.050"><Heading size="small">In progress</Heading><Text>{counts.ongoing}</Text></Stack>
      <Stack space="space.050"><Heading size="small">Completed</Heading><Text>{counts.completed}</Text></Stack>
    </Inline>
    <Button onClick={onNew}>View verification requests</Button>
    <Button onClick={onAsk}>Explain my next actions</Button>
    <Heading size="small">Next actions</Heading>
    {pending.length === 0 && <Text>You are up to date. No action is waiting for you.</Text>}
    {pending.map((record) => <Button key={record.id} onClick={() => onOpen(record.id)}>
      {record.title} · {requestModel(record, user.accountId).action}</Button>)}
    <Heading size="small">In progress</Heading>
    {ongoing.length === 0 && <Text>No collaborations are in progress.</Text>}
    {ongoing.slice(0, 5).map((record) => <Stack key={record.id} space="space.050">
      <Button onClick={() => onOpen(record.id)}>{record.title}</Button>
      <Text>{record.contributors.filter((item) => item.confirmed).length} of {record.contributors.length} owners confirmed · {requestModel(record, user.accountId).next.label}</Text>
    </Stack>)}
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
    <Heading size="small">Recent activity</Heading>
    {requests.filter((record) => record.lastActivity).slice(0, 4).map((record) =>
      <Button key={record.id} onClick={() => onOpen(record.id)}>
        {record.title} · {record.lastActivity.type.replaceAll('_', ' ')} · {displayDate(record.lastActivity.at)}
      </Button>)}
    {!teams.available && <SectionMessage appearance="warning" title="Team relationships unavailable">
      <Text>Team suggestions are unavailable. Named participants can still collaborate.</Text>
    </SectionMessage>}
  </Stack>;
}

function Workspace() {
  const [tab, setTab] = useState(0);
  const [focusId, setFocusId] = useState(null);
  const [rovoError, setRovoError] = useState(null);
  useEffect(() => {
    // The host location is the actual installed global-page URL. Register a
    // validated base link for Rovo and honor an optional request deep link.
    view.getContext().then((context) => {
      const location = context?.extension?.location;
      if (!location) return;
      const id = new URL(location).searchParams.get('privateMatchRequestId');
      if (id) { setFocusId(id); setTab(1); }
      invoke('workspaceRegisterLink', { location }).catch(() => {});
    }).catch(() => {});
  }, []);
  async function askRovo(prompt) {
    try { setRovoError(null); await openPrivateMatchAgent(prompt); }
    catch (failure) { setRovoError(failure.message || String(failure)); }
  }
  const { data, error, loading, reload } = useBackend('workspaceContext');
  const requests = useBackend('collaborationSummaries');
  const previousTab = useRef(null);
  useRefreshOnFocus(requests.reload);
  useRefreshOnAppEvent('private-match-request-changed', requests.reload);
  useVisiblePolling(requests.reload, (requests.data || []).some((record) =>
    record.status !== 'draft' && !requestModel(record, data?.user?.accountId).closed &&
    !requestModel(record, data?.user?.accountId).completed));
  useEffect(() => {
    if (previousTab.current !== null && tab !== 5) requests.reload(true);
    previousTab.current = tab;
  }, [tab, requests.reload]);
  function openRequest(id) { setFocusId(id); setTab(1); }
  return <Stack space="space.400">
    <Text>Confidential verification workspace</Text>
    {loading && <LoadingView />}
    {!loading && error && <ErrorView message={error} onRetry={reload} />}
    {!requests.loading && requests.error && <ErrorView message={requests.error} onRetry={requests.reload} />}
    <Button onClick={() => requests.reload(true)}>Refresh workspace</Button>
    {rovoError && <SectionMessage appearance="warning"><Text>{rovoError}</Text></SectionMessage>}
    {!loading && data && <Tabs id="private-match-workspace" selected={tab} onChange={setTab}>
      <TabList>
        <Tab>Overview</Tab>
        <Tab>Verification Requests</Tab>
        <Tab>Datasets</Tab>
        <Tab>Approvals</Tab>
        <Tab>Findings</Tab>
        <Tab>Audit Log</Tab>
      </TabList>
      <TabPanel><Overview context={data} requests={requests.data || []} onOpen={openRequest} onNew={() => setTab(1)}
        onAsk={() => askRovo('What Private Match actions need my attention? Use my current requests and give direct links.')} /></TabPanel>
      <TabPanel><Stack space="space.150"><Button onClick={() => askRovo('Help me prepare a confidential verification request. Ask only for missing essentials, then prepare a reviewable draft proposal.')}>
        Help prepare a request</Button>
        <RequestsView records={requests.data || []} actorId={data.user.accountId} onChanged={requests.reload}
          onDatasets={() => setTab(2)} focusId={focusId} /></Stack></TabPanel>
      <TabPanel>{tab === 2 && <Frame resource="dataset-manager" />}</TabPanel>
      <TabPanel><ApprovalsView records={requests.data || []} actorId={data.user.accountId} onOpen={openRequest} /></TabPanel>
      <TabPanel><Findings records={requests.data || []} actorId={data.user.accountId} onOpen={openRequest}
        onExplain={(id) => askRovo(`Explain my authorized finding for request ${id} and the next review step.`)} /></TabPanel>
      <TabPanel>{tab === 5 && <Audit onOpen={openRequest} />}</TabPanel>
    </Tabs>}
  </Stack>;
}

ForgeReconciler.render(<Workspace />);
