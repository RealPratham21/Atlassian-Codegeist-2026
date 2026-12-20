import React, { useEffect, useState } from 'react';
import { Button, Heading, Image, Inline, Link, Lozenge, ProgressBar, SectionMessage, Spinner, Stack, Text } from '@forge/react';
import { invoke, router } from '@forge/bridge';
import { useBackend, useRefreshOnAppEvent, useRefreshOnFocus, useVisiblePolling } from './api.js';
import { ErrorView, LoadingView } from './components.jsx';
import { RequestForm } from './collaboration.jsx';
import { findingModel } from './finding-model.js';
import { featuredIssueRequest, issuePanelState } from './issue-panel-model.js';
import { openPrivateMatchAgent } from './rovo.js';
import { People, Status, Surface } from './design.jsx';
import brandMark from './assets/private-match-64.png';

// The panel is a short business decision surface. Full participation, evidence
// and review controls live in the shared workspace, reached through a direct
// request link. Only the authorized summary resolver is read in this view.
export function IssuePanel() {
  const { data, error, loading, reload } = useBackend('issuePanelContext');
  const requests = useBackend('collaborationIssueSummaries');
  const [analysis, setAnalysis] = useState({ loading: false, result: null, error: null });
  const [creationMode, setCreationMode] = useState(null);
  const [showMore, setShowMore] = useState(false);
  const [showOtherRequests, setShowOtherRequests] = useState(false);
  const [navigationError, setNavigationError] = useState(null);
  const actorId = data?.identity?.accountId;
  const featured = featuredIssueRequest(requests.data, actorId);
  const state = issuePanelState(featured, analysis.result);

  useEffect(() => {
    // Register the installed workspace route for links produced by Rovo.
    router.getUrl({ target: 'module', moduleKey: 'private-match-workspace' })
      .then((url) => invoke('workspaceRegisterLink', { location: url.toString() }))
      .catch(() => {});
  }, []);
  useRefreshOnFocus(requests.reload);
  useRefreshOnAppEvent('private-match-request-changed', requests.reload);
  useVisiblePolling(requests.reload, (requests.data || []).some((record) =>
    record.status !== 'draft' && !['completed', 'failed', 'expired'].includes(record.execution?.status) &&
    !['cancelled', 'rejected'].includes(record.status)));

  async function analyze() {
    setAnalysis({ loading: true, result: null, error: null });
    try {
      // Forge issue context, not a browser supplied issue key, scopes analysis.
      const result = await invoke('analyzeIssue');
      setAnalysis({ loading: false, result, error: null });
    } catch (failure) {
      setAnalysis({ loading: false, result: null, error: failure.message || String(failure) });
    }
  }

  async function navigateToRequest(id) {
    try {
      setNavigationError(null);
      const url = await router.getUrl({ target: 'module', moduleKey: 'private-match-workspace' });
      url.searchParams.set('privateMatchRequestId', id);
      await router.navigate(url.pathname + url.search);
    } catch (failure) {
      setNavigationError(failure.message || String(failure));
    }
  }

  async function openWorkspace() {
    try {
      setNavigationError(null);
      await router.navigate({ target: 'module', moduleKey: 'private-match-workspace' });
    } catch (failure) {
      setNavigationError(failure.message || String(failure));
    }
  }

  async function askRovo(prompt) {
    try { setNavigationError(null); await openPrivateMatchAgent(prompt); }
    catch (failure) { setNavigationError(failure.message || String(failure)); }
  }

  function toggleForm(mode) { setCreationMode((current) => current === mode ? null : mode); }
  const otherRequests = (requests.data || []).filter((record) => record.id !== featured?.record.id);
  const recommendationVisible = analysis.result && (!featured || showMore);

  return <Stack space="space.150">
    <Inline alignBlock="center" space="space.100">
      <Image src={brandMark} alt="Private Match logo" width={28} height={28} />
      <Text>Confidential verification</Text>
    </Inline>
    {loading && <LoadingView />}
    {!loading && error && <ErrorView message={error} onRetry={reload} />}
    {requests.loading && !featured && <Spinner />}
    {requests.error && <SectionMessage appearance="warning" title="Requests unavailable">
      <Text>{requests.error}</Text><Button onClick={() => requests.reload(true)}>Retry</Button>
    </SectionMessage>}
    {!loading && data && !requests.loading && !featured && !analysis.result && !analysis.loading && <Surface>
      <Stack space="space.100">
        <Heading size="small">Is confidential verification needed?</Heading>
        <Text>Review this work item against accessible screening policies before starting a request.</Text>
        <Inline shouldWrap space="space.100">
          <Button appearance="primary" onClick={analyze}>Analyze this work item</Button>
        </Inline>
      </Stack>
    </Surface>}
    {featured && <RequestSnapshot featured={featured} state={state}
      onOpen={() => navigateToRequest(featured.record.id)} />}
    {analysis.loading && <Inline alignBlock="center" space="space.100"><Spinner />
      <Text>Checking accessible work items and policies…</Text></Inline>}
    {analysis.error && <SectionMessage appearance="error" title="Analysis unavailable">
      <Text>{analysis.error}</Text><Button onClick={analyze}>Try again</Button>
    </SectionMessage>}
    {recommendationVisible && <Recommendation result={analysis.result} secondary={Boolean(featured)}
      onStart={() => toggleForm('proposal')}
      onManual={() => toggleForm('manual')}
      onAsk={() => askRovo('Help me review the verification context for ' + data.issue.key + '. Cite sources and ask only for missing essentials.')} />}
    {creationMode && <Surface><RequestForm key={creationMode} issue actorId={actorId}
      proposal={creationMode === 'proposal' ? analysis.result?.recommendation?.proposal : null}
      onCreated={(record) => {
        setCreationMode(null);
        requests.reload(true);
        navigateToRequest(record.id);
      }} /></Surface>}
    {otherRequests.length > 0 && <Stack space="space.050">
      <Button appearance="subtle" onClick={() => setShowOtherRequests((shown) => !shown)}>
        {showOtherRequests ? 'Hide other verifications' : 'Other verifications (' + otherRequests.length + ')'}</Button>
      {showOtherRequests && otherRequests.slice(0, 5).map((record) => <Inline key={record.id}
        shouldWrap alignBlock="center" space="space.100">
        <Button appearance="subtle" onClick={() => navigateToRequest(record.id)}>{record.title}</Button>
        <Status record={record} model={featuredIssueRequest([record], actorId).model} />
      </Inline>)}
    </Stack>}
    {!loading && data && <Stack space="space.050">
      <Button appearance="subtle" onClick={() => setShowMore((shown) => !shown)}>
        {showMore ? 'Hide other options' : 'More options'}</Button>
      {showMore && <Inline shouldWrap alignBlock="center" space="space.050">
        <Button appearance="subtle" onClick={analyze}>Analyze again</Button>
        <Button appearance="subtle" onClick={() => toggleForm('manual')}>Manual verification</Button>
        <Button appearance="subtle" onClick={() => askRovo('Analyze Jira work item ' + data.issue.key +
          ' for confidential verification. Cite sources and explain any recommendation.')}>Ask Private Match</Button>
        <Button appearance="subtle" onClick={openWorkspace}>Open workspace</Button>
        <Button appearance="subtle" onClick={() => requests.reload(true)}>Refresh requests</Button>
      </Inline>}
    </Stack>}
    {navigationError && <SectionMessage appearance="error"><Text>{navigationError}</Text></SectionMessage>}
  </Stack>;
}

function RequestSnapshot({ featured, state, onOpen }) {
  const { record, model } = featured;
  const finding = model.outcome ? findingModel(record) : null;
  const confirmed = record.contributors.filter((item) => item.confirmed).length;
  const total = record.contributors.length;
  const title = state === 'interrupted' ? 'Verification interrupted'
    : state === 'completed' ? 'Verification completed'
      : state === 'closed' ? 'Verification closed'
        : state === 'in-progress' ? 'Private verification in progress'
          : model.pending ? 'Your action is needed' : 'Waiting for participants';
  const next = state === 'interrupted'
    ? 'The private attempt needs attention. Open the request to review or restart it.'
    : model.next.label || (state === 'completed' ? finding?.nextAction : null);
  const action = state === 'completed' && finding ? 'Review finding'
    : state === 'interrupted' ? 'Resolve interruption'
      : model.next.kind === 'participate' ? 'Review and participate'
        : model.next.kind === 'share' ? 'Share request'
          : model.next.kind === 'compute' ? 'Continue verification' : 'Open request';

  return <Surface><Stack space="space.100">
    <Inline shouldWrap alignBlock="center" space="space.100">
      <Heading size="small">{title}</Heading>
      {state === 'interrupted' ? <Lozenge appearance="warning">Interrupted</Lozenge>
        : <Status record={record} model={model} />}
    </Inline>
    <Text>{record.title}</Text>
    {record.summary && <Text>{record.summary}</Text>}
    <People record={record} />
    {state === 'awaiting' && <Stack space="space.050">
      <Text>{confirmed} of {total} data owners confirmed</Text>
      <ProgressBar value={confirmed / Math.max(1, total)}
        ariaLabel={confirmed + ' of ' + total + ' data owners confirmed'} />
    </Stack>}
    {state === 'completed' && finding && <SectionMessage appearance={finding.appearance} title={finding.outcome}>
      <Text>{finding.implication}</Text>
    </SectionMessage>}
    {state === 'completed' && !finding && <Text>The finding is available only to named recipients.</Text>}
    {next && state !== 'completed' && <Text>{next}</Text>}
    {state === 'completed' && finding && <Text>{finding.nextAction}</Text>}
    <Inline shouldWrap space="space.100"><Button appearance="primary" onClick={onOpen}>{action}</Button></Inline>
  </Stack></Surface>;
}

function SourceLink({ source, label }) {
  return source?.url ? <Link href={source.url}>{label}</Link> : label;
}

function Recommendation({ result, secondary, onStart, onManual, onAsk }) {
  const { context, recommendation } = result;
  const [detailsOpen, setDetailsOpen] = useState(false);
  if (recommendation.status === 'no-opportunity') return <Surface><Stack space="space.100">
    <Heading size="small">No built-in screening opportunity found</Heading>
    <Text>{recommendation.reason}</Text>
    <Inline shouldWrap space="space.100"><Button appearance={secondary ? 'default' : 'primary'} onClick={onManual}>
      Start manual verification</Button></Inline>
  </Stack></Surface>;
  if (recommendation.status !== 'supported') return <Surface><Stack space="space.100">
    <Heading size="small">More context is needed</Heading>
    <Text>{recommendation.reason}</Text>
    {(recommendation.missingInformation || []).slice(0, 2).map((item) => <Text key={item}>{item}</Text>)}
    <Inline shouldWrap space="space.100"><Button appearance={secondary ? 'default' : 'primary'} onClick={onAsk}>
      Review with Private Match</Button></Inline>
  </Stack></Surface>;

  const proposal = recommendation.proposal;
  return <Surface><Stack space="space.100">
    <Heading size="small">{proposal.verificationType}</Heading>
    <Text>{recommendation.reason}</Text>
    {proposal.participants?.length > 0 && <Stack space="space.050">
      <Text>Suggested participants</Text>
      {proposal.participants.map((person) => <Text key={person.role}>
        {person.role.replaceAll('-', ' ')} · {person.department || 'Department to confirm'}
      </Text>)}
    </Stack>}
    {proposal.policies?.length > 0 && <Stack space="space.050">
      <Text>Relevant policy</Text>
      {proposal.policies.slice(0, 2).map((policy) => <Text key={policy.source?.id || policy.title}>
        <SourceLink source={policy.source} label={policy.title} /></Text>)}
    </Stack>}
    <Inline shouldWrap space="space.100"><Button appearance={secondary ? 'default' : 'primary'} onClick={onStart}>
      Start verification</Button>
      <Button appearance="subtle" onClick={() => setDetailsOpen((open) => !open)}>
        {detailsOpen ? 'Hide supporting context' : 'Review context'}</Button>
    </Inline>
    {detailsOpen && <Stack space="space.100">
      <Text>Proposed purpose: {proposal.purpose}</Text>
      {proposal.dependencies?.map((item) => <Text key={item.key}>
        {item.relation || 'Related to'} <SourceLink source={item.source} label={item.key} />
        {': ' + item.summary}</Text>)}
      {proposal.consequences?.map((item, index) => <Text key={item.source?.id || index}>
        {item.text} <SourceLink source={item.source} label="Source" /></Text>)}
      {proposal.missingInformation?.map((item) => <Text key={item}>{item}</Text>)}
      {(context.warnings || []).map((item) => <Text key={item}>{item}</Text>)}
    </Stack>}
  </Stack></Surface>;
}
