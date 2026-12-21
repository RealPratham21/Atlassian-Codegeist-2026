import React, { useEffect, useRef, useState } from 'react';
import ForgeReconciler, {
  Box, Button, DonutChart, Frame, Heading, Image, Inline, LineChart, Link, Lozenge, SectionMessage,
  Stack, Tab, TabList, TabPanel, Tabs, Text,
} from '@forge/react';
import { events, invoke, view } from '@forge/bridge';
import { useBackend, useRefreshOnAppEvent, useRefreshOnFocus, useRequestDetail, useVisiblePolling } from './api.js';
import { ErrorView, LoadingView } from './components.jsx';
import { ApprovalsView, RequestsView } from './collaboration.jsx';
import { displayDate, requestModel } from './request-model.js';
import { findingModel } from './finding-model.js';
import { EvidenceFacts } from './finding-panel.jsx';
import { openPrivateMatchAgent } from './rovo.js';
import { dashboardModel } from './dashboard-model.js';
import { People, SectionTitle, StatTile, Status, Surface } from './design.jsx';
import brandMark from './assets/private-match-64.png';

function FindingDetail({ id, actorId }) {
  // Mount this only for the open card. Full request reads are authorized and
  // happen on demand; the compact list does not replicate restricted rows.
  const detail = useRequestDetail(id);
  const [showEvidence, setShowEvidence] = useState(false);
  if (detail.loading || (!detail.data && !detail.error)) return <LoadingView />;
  if (detail.error) return <ErrorView message={detail.error} onRetry={detail.reload} />;
  const record = detail.data;
  if (!record || !record.recipientAccountIds.includes(actorId) ||
      record.execution?.status !== 'completed' || !record.execution.result) {
    return <Text>This finding is no longer available to your account.</Text>;
  }
  const result = record.execution.result;
  const finding = findingModel(record);
  const references = result.references || [];
  const resultLabel = record.operation === 'overlap'
    ? result.overlap ? 'Overlap detected' : 'No overlap detected'
    : `${result.count} matching identifier${result.count === 1 ? '' : 's'}`;
  const resultDetail = record.operation === 'matched_references'
    ? `${references.length} matched reference${references.length === 1 ? '' : 's'} from the computing owner’s dataset`
    : record.operation === 'cardinality' ? 'Intersection count for the approved dataset snapshots'
      : 'Overlap indicator for the approved dataset snapshots';
  return <Stack space="space.150">
    {/* This result is read from the authorized full request. List projections
        never contain matched references or the evidence shown below. */}
    <Box padding="space.200" xcss={{ backgroundColor: 'elevation.surface.sunken',
      borderRadius: 'radius.medium', width: '100%' }}><Stack space="space.050">
      <Text>Verified result</Text>
      <Heading size="large">{resultLabel}</Heading>
      <Text>{resultDetail}</Text>
    </Stack></Box>
    {record.operation === 'matched_references' && <Stack space="space.100">
      <Heading size="small">Matched record references</Heading>
      {references.length ? <Inline shouldWrap space="space.100">{references.map((reference) =>
        <Box key={reference} padding="space.100" xcss={{ backgroundColor: 'elevation.surface.sunken',
          borderRadius: 'radius.small' }}><Text>{reference}</Text></Box>)}</Inline>
        : <Text>No computing-owner references matched.</Text>}
      <Text>These references identify records in the computing owner’s dataset only. The responding owner’s records remain private.</Text>
    </Stack>}
    <SectionMessage appearance={finding.appearance} title="Next business step">
      <Text>{finding.nextAction}</Text>
    </SectionMessage>
    <Inline><Button appearance="subtle" onClick={() => setShowEvidence((value) => !value)}>
      {showEvidence ? 'Hide verification evidence' : 'View verification evidence'}</Button></Inline>
    {showEvidence && <Box padding="space.150" xcss={{ backgroundColor: 'elevation.surface.sunken',
      borderRadius: 'radius.medium', width: '100%' }}><EvidenceFacts record={record} /></Box>}
  </Stack>;
}

function Findings({ records, actorId, onOpen, onExplain }) {
  const findings = records.filter((record) => record.recipientAccountIds.includes(actorId) &&
    record.execution?.status === 'completed' && record.execution.result);
  const [expandedId, setExpandedId] = useState(undefined);
  // Show the newest finding immediately. Older findings expand in place so a
  // long history never triggers a full KVS read for every row at tab load.
  const openId = expandedId === undefined ? findings[0]?.id : expandedId;
  return <Stack space="space.200"><Heading size="medium">Authorized findings</Heading>
    <Text>Only results disclosed to your account appear here. The newest result is open below.</Text>
    {findings.length === 0 && <Surface><Text>No completed findings are authorized for your account.</Text></Surface>}
    {findings.map((record) => { const finding = findingModel(record);
      const open = openId === record.id;
      return <Surface key={record.id}><Stack space="space.150">
        <Inline shouldWrap alignBlock="center" space="space.100"><Heading size="small">{record.title}</Heading>
          <Lozenge appearance={finding.appearance === 'warning' ? 'warning' : 'information'}>
            {finding.appearance === 'warning' ? 'Review needed' : 'Completed'}</Lozenge></Inline>
        <Text>{finding.implication}</Text>
        {open && <FindingDetail id={record.id} actorId={actorId} />}
        <Inline shouldWrap alignBlock="center" space="space.100"><Text>Completed {displayDate(record.execution.completedAt)}</Text>
          {record.originIssueKey && <Text>Source {record.originIssueKey}</Text>}</Inline>
        <Inline shouldWrap space="space.100">
          <Button appearance={open ? 'subtle' : 'primary'} onClick={() => setExpandedId(open ? null : record.id)}>
            {open ? 'Hide result' : 'View result'}</Button>
          <Button appearance={open ? 'primary' : 'default'} onClick={() => onOpen(record.id)}>
            Open request for review</Button>
          <Button appearance="subtle" onClick={() => onExplain(record.id)}>Ask Private Match</Button>
        </Inline>
      </Stack></Surface>; })}
  </Stack>;
}

function Audit({ onOpen }) {
  // The full activity ledger can be large. Load it only when someone opens
  // Audit Log; normal list and overview reads use bounded summaries.
  const records = useBackend('collaborationList');
  const [expanded, setExpanded] = useState(null);
  const activity = (records.data || []).flatMap((record) => record.activity.map((entry, index) => ({ record, entry, index })))
    .sort((a, b) => b.entry.at.localeCompare(a.entry.at)).slice(0, 100);
  return <Stack space="space.150"><SectionTitle title="Activity history"
    action={<Button onClick={() => records.reload(true)}>Refresh</Button>} />
    <Text>Recent events from requests you can access. Open a request for its full scope and evidence.</Text>
    {records.loading && <LoadingView />}
    {records.error && <ErrorView message={records.error} onRetry={records.reload} />}
    {!records.loading && !activity.length && <Surface><Text>No activity is visible yet.</Text></Surface>}
    {activity.map(({ record, entry, index }) => <Surface key={`${record.id}-${index}`}><Stack space="space.050">
      <Inline shouldWrap alignBlock="center" space="space.100">
        <Lozenge appearance="neutral">{entry.type.replaceAll('_', ' ')}</Lozenge>
        <Text>{record.participantProfiles?.[entry.actorAccountId] || 'Participant'} · {displayDate(entry.at)}</Text>
      </Inline>
      <Text>{record.title}</Text>
      <Inline shouldWrap space="space.100">
        <Button onClick={() => onOpen(record.id)}>Open request</Button>
        <Button onClick={() => setExpanded(expanded === `${record.id}-${index}` ? null : `${record.id}-${index}`)}>
          {expanded === `${record.id}-${index}` ? 'Hide details' : 'Technical details'}</Button>
      </Inline>
      {expanded === `${record.id}-${index}` && <Text>Event: {entry.type} · Request: {record.id} ·
        Revision: {entry.revision ?? 'unavailable'} · Time: {entry.at}</Text>}
    </Stack></Surface>)}
  </Stack>;
}

function Overview({ context, requests, datasets, datasetError, onOpen, onNew, onDatasets, onAsk }) {
  const dashboard = dashboardModel(requests, context.user.accountId);
  const chart = (items) => items.map((item) => ({ label: item.label, value: item.value, type: item.label }));
  const statusColors = [{ key: 'Draft', value: '#8590A2' }, { key: 'Waiting for owners', value: '#E2B203' },
    { key: 'Computing', value: '#0C66E4' }, { key: 'Completed', value: '#2ABB7F' },
    { key: 'Closed', value: '#626F86' }];
  const outcomeColors = [{ key: 'Overlap or matches', value: '#E56910' },
    { key: 'No overlap', value: '#0C66E4' }];
  return <Stack space="space.250">
    <Inline grow="fill" spread="space-between" alignBlock="center" shouldWrap space="space.100">
      <Stack space="space.050"><Heading size="medium">Verification overview</Heading>
        <Text>Confidential collaborations and the work that needs your attention.</Text></Stack>
      <Button appearance="primary" onClick={onNew}>Create verification</Button>
    </Inline>
    {datasets && !datasets.some((item) => item.status === 'active') && <Surface><Stack space="space.100">
      <Heading size="small">Start with your private dataset</Heading>
      <Text>Register your CSV and keep its recovery JSON. Then open a Jira work item to start a verification, or create one here.</Text>
      <Inline shouldWrap space="space.100"><Button appearance="primary" onClick={onDatasets}>Register dataset</Button>
        <Button onClick={onNew}>Create a request first</Button></Inline>
    </Stack></Surface>}
    <Inline space="space.150" shouldWrap alignBlock="stretch">
      <StatTile label="Active requests" value={dashboard.active.length} detail="Including drafts" />
      <StatTile label="Your pending actions" value={dashboard.pending.length} detail="Requests needing your step" />
      <StatTile label="Completed" value={dashboard.completed.length} detail="Private verifications" />
      <StatTile label="Registered datasets" value={datasets?.length ?? '—'}
        detail={datasetError ? 'Count unavailable' : datasets ? 'Your datasets' : 'Loading datasets'} />
    </Inline>
    <Inline space="space.150" shouldWrap alignBlock="start">
      <Box xcss={{ minWidth: '280px', flexGrow: 1 }}><Surface><Stack space="space.100">
        <Heading size="small">Request status</Heading>
        {dashboard.status.length ? <DonutChart data={chart(dashboard.status)} colorAccessor="type" colorPalette={statusColors}
          labelAccessor="label" valueAccessor="value" height={240} hideMenu showBorder={false} />
          : <Text>No requests yet. Create a verification to start tracking progress.</Text>}
        {dashboard.status.map((item) => <Text key={item.label}>{item.label}: {item.value}</Text>)}
      </Stack></Surface></Box>
      <Box xcss={{ minWidth: '280px', flexGrow: 1 }}><Surface><Stack space="space.100">
        <Heading size="small">Authorized outcomes</Heading>
        {dashboard.outcomes.length ? <DonutChart data={chart(dashboard.outcomes)} colorAccessor="type" colorPalette={outcomeColors}
          labelAccessor="label" valueAccessor="value" height={240} hideMenu showBorder={false} />
          : <Text>No completed findings are disclosed to you yet.</Text>}
        {dashboard.outcomes.map((item) => <Text key={item.label}>{item.label}: {item.value}</Text>)}
        {dashboard.outcomes.some((item) => item.label === 'Overlap or matches') &&
          <Text>Matches require review; this chart is not a clearance decision.</Text>}
      </Stack></Surface></Box>
      <Box xcss={{ minWidth: '280px', flexGrow: 1 }}><Surface><Stack space="space.100">
        <Heading size="small">Recent update trend</Heading>
        {dashboard.trend.length ? <LineChart data={dashboard.trend} xAccessor="day" yAccessor="events"
          height={240} hideMenu showBorder={false} />
          : <Text>A trend appears after at least four request updates across three days.</Text>}
        <Text>Based on the latest visible activity per request.</Text>
      </Stack></Surface></Box>
    </Inline>
    <Inline space="space.150" shouldWrap alignBlock="start">
      <Box xcss={{ minWidth: '330px', flexGrow: 1 }}><Surface><Stack space="space.150">
        <SectionTitle title="Your next actions" action={<Button onClick={onAsk}>Ask Private Match</Button>} />
        {!dashboard.pending.length && <Text>You are up to date. No action is waiting for you.</Text>}
        {dashboard.pending.slice(0, 5).map(({ record, model }) => <Stack key={record.id} space="space.050">
          <Inline shouldWrap alignBlock="center" space="space.100"><Button onClick={() => onOpen(record.id)}>
            {record.title}</Button><Status record={record} model={model} /></Inline>
          <Text>{model.action}</Text>
        </Stack>)}
      </Stack></Surface></Box>
      <Box xcss={{ minWidth: '330px', flexGrow: 1 }}><Surface><Stack space="space.150">
        <Heading size="small">Recent verifications</Heading>
        {!dashboard.recent.length && <Text>No requests yet. Create one to begin a confidential comparison.</Text>}
        {dashboard.recent.map(({ record, model }) => <Stack key={record.id} space="space.050">
          <Inline shouldWrap alignBlock="center" space="space.100"><Button onClick={() => onOpen(record.id)}>
            {record.title}</Button><Status record={record} model={model} /></Inline>
          <Inline shouldWrap space="space.100" alignBlock="center"><People record={record} />
            <Text>Updated {displayDate(record.updatedAt)}</Text></Inline>
        </Stack>)}
      </Stack></Surface></Box>
    </Inline>
    <Surface><Stack space="space.150"><Heading size="small">Recent findings</Heading>
      {!dashboard.recentFindings.length && <Text>Authorized findings will appear here after private verification completes.</Text>}
      {dashboard.recentFindings.map(({ record, model }) => <Inline key={record.id} shouldWrap alignBlock="center" space="space.150">
        <Button onClick={() => onOpen(record.id)}>{record.title}</Button>
        <Lozenge appearance={findingModel(record).appearance === 'warning' ? 'warning' : 'information'}>{model.outcome}</Lozenge>
        <Text>{findingModel(record).nextAction}</Text>
      </Inline>)}
    </Stack></Surface>
    {!context.teams.available && <SectionMessage appearance="information" title="Team suggestions unavailable">
      <Text>You can still choose named participants from the directory.</Text>
    </SectionMessage>}
  </Stack>;
}

function Workspace() {
  const [tab, setTab] = useState(0);
  const [focusId, setFocusId] = useState(null);
  const [focusToken, setFocusToken] = useState(0);
  const [datasetFrameHeight, setDatasetFrameHeight] = useState('1100px');
  const [createSignal, setCreateSignal] = useState(0);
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
  const datasets = useBackend('collaborationMyDatasets');
  const previousTab = useRef(null);
  useRefreshOnFocus(requests.reload);
  useRefreshOnAppEvent('private-match-request-changed', requests.reload);
  useRefreshOnAppEvent('private-match-dataset-changed', datasets.reload);
  useEffect(() => {
    let active = true;
    let subscription;
    // The local dataset Frame can guide the owner to the next workspace step
    // without a new resolver call or a hard-coded Jira URL.
    events.on('private-match-open-requests', () => {
      if (active) setTab(1);
    }).then((value) => {
      if (active) subscription = value; else value.unsubscribe();
    }).catch(() => {});
    return () => { active = false; subscription?.unsubscribe(); };
  }, []);
  useEffect(() => {
    let active = true;
    let subscription;
    // Explicit Frame width disables Forge's content sizing. The local dataset
    // view reports only its height so the full workflow stays visible without
    // an inner scrollbar or any dataset data leaving the browser.
    events.on('private-match-dataset-height', ({ height }) => {
      if (active && Number.isFinite(height) && height >= 150 && height <= 20000)
        setDatasetFrameHeight(`${Math.ceil(height)}px`);
    }).then((value) => {
      if (active) subscription = value; else value.unsubscribe();
    }).catch(() => {});
    return () => { active = false; subscription?.unsubscribe(); };
  }, []);
  useVisiblePolling(requests.reload, (requests.data || []).some((record) =>
    record.status !== 'draft' && !requestModel(record, data?.user?.accountId).closed &&
    !requestModel(record, data?.user?.accountId).completed));
  useEffect(() => {
    if (previousTab.current !== null && tab !== 5) requests.reload(true);
    previousTab.current = tab;
  }, [tab, requests.reload]);
  // Increment even when reopening the same request after returning to the list.
  function openRequest(id) { setFocusId(id); setFocusToken((value) => value + 1); setTab(1); }
  return <Box paddingInline="space.300" paddingBlockStart="space.200"><Stack space="space.200">
    {/* The basic global-page layout leaves the product heading to the app.
        Keep its image, name and descriptor together at the leading edge. */}
    <Inline alignBlock="center" space="space.150">
      {/* Image supplies auto inline margins in UI Kit. Constraining its own
          column keeps it immediately beside the product name. */}
      <Box xcss={{ width: '40px' }}>
        <Image src={brandMark} alt="Private Match logo" width={40} height={40} />
      </Box>
      <Stack space="space.025">
        <Heading size="large">Private Match</Heading>
        <Text>Confidential verification workspace</Text>
      </Stack>
    </Inline>
    {loading && <LoadingView />}
    {!loading && error && <ErrorView message={error} onRetry={reload} />}
    {!requests.loading && requests.error && <ErrorView message={requests.error} onRetry={requests.reload} />}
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
      <TabPanel><Box paddingBlockStart="space.200"><Overview context={data} requests={requests.data || []} datasets={datasets.data}
        datasetError={datasets.error} onOpen={openRequest}
        onNew={() => { setCreateSignal((value) => value + 1); setTab(1); }}
        onDatasets={() => setTab(2)}
        onAsk={() => askRovo('What Private Match actions need my attention? Use my current requests and give direct links.')} /></Box></TabPanel>
      <TabPanel><Box paddingBlockStart="space.200"><Stack space="space.150">
        <RequestsView records={requests.data || []} actorId={data.user.accountId} onChanged={requests.reload}
          onDatasets={() => setTab(2)} focusId={focusId} focusToken={focusToken} createSignal={createSignal}
          onPrepare={() => askRovo('Help me prepare a confidential verification request. Ask only for missing essentials, then prepare a reviewable draft proposal.')} />
        </Stack></Box></TabPanel>
      <TabPanel><Box paddingBlockStart="space.200" xcss={{ width: '100%' }}>
        {tab === 2 && <Frame resource="dataset-manager" width="100%" height={datasetFrameHeight} />}</Box></TabPanel>
      <TabPanel><Box paddingBlockStart="space.200"><ApprovalsView records={requests.data || []} actorId={data.user.accountId} onOpen={openRequest} /></Box></TabPanel>
      <TabPanel><Box paddingBlockStart="space.200">{tab === 4 && <Findings records={requests.data || []} actorId={data.user.accountId} onOpen={openRequest}
        onExplain={(id) => askRovo(`Explain my authorized finding for request ${id} and the next review step.`)} />}</Box></TabPanel>
      <TabPanel><Box paddingBlockStart="space.200">{tab === 5 && <Audit onOpen={openRequest} />}</Box></TabPanel>
    </Tabs>}
  </Stack></Box>;
}

ForgeReconciler.render(<Workspace />);
