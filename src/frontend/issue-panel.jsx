import React, { useEffect, useState } from 'react';
import { Button, Heading, Inline, Link, SectionMessage, Spinner, Stack, Text } from '@forge/react';
import { invoke, router } from '@forge/bridge';
import { useBackend, useRefreshOnAppEvent, useRefreshOnFocus, useRequestDetail, useVisiblePolling } from './api.js';
import { ErrorView, LoadingView } from './components.jsx';
import { Diagnostics } from './diagnostics.jsx';
import { RequestDetails, RequestForm } from './collaboration.jsx';
import { requestModel } from './request-model.js';
import { findingModel } from './finding-model.js';
import { openPrivateMatchAgent } from './rovo.js';
import { Status, Surface } from './design.jsx';

export function IssuePanel() {
  const { data, error, loading, reload } = useBackend('issuePanelContext');
  const [showDiagnostics, setShowDiagnostics] = useState(false);
  const [navigationError, setNavigationError] = useState(null);
  async function askRovo(prompt) {
    try { setNavigationError(null); await openPrivateMatchAgent(prompt); }
    catch (failure) { setNavigationError(failure.message || String(failure)); }
  }
  const [analysis, setAnalysis] = useState({ loading: false, result: null, error: null });
  const [reviewOpen, setReviewOpen] = useState(false);
  const [creationMode, setCreationMode] = useState(null);
  const [selectedId, setSelectedId] = useState(null);
  const [showMore, setShowMore] = useState(false);
  const [showAll, setShowAll] = useState(false);
  useEffect(() => {
    // Capture the installed workspace route when the issue panel is used as
    // the Rovo entry point. The resolver checks its tenant and app path.
    router.getUrl({ target: 'module', moduleKey: 'private-match-workspace' })
      .then((url) => invoke('workspaceRegisterLink', { location: url.toString() }))
      .catch(() => {});
  }, []);
  const requests = useBackend('collaborationIssueSummaries');
  const visibleRequests = (requests.data || []).slice(0, showAll ? undefined : 3);
  const nextRequest = (requests.data || []).find((record) =>
    requestModel(record, data?.identity?.accountId).pending);
  const selected = useRequestDetail(selectedId);
  useEffect(() => {
    const summary = (requests.data || []).find((item) => item.id === selectedId);
    if (summary && selected.data && summary.changeNumber > selected.data.changeNumber) selected.reload();
  }, [requests.data, selectedId, selected.data?.changeNumber, selected.reload]);
  useRefreshOnFocus(requests.reload);
  useRefreshOnAppEvent('private-match-request-changed', requests.reload);
  useVisiblePolling(requests.reload, (requests.data || []).some((record) =>
    record.status !== 'draft' && !requestModel(record, data?.identity?.accountId).closed &&
    !requestModel(record, data?.identity?.accountId).completed));
  async function changed(record) { await Promise.all([selected.reload(record), requests.reload(true)]); }

  async function analyze() {
    setReviewOpen(false);
    setAnalysis({ loading: true, result: null, error: null });
    try {
      // The resolver ignores browser-supplied issue keys and uses Forge's
      // trusted issue-panel context and the currently signed-in user.
      const result = await invoke('analyzeIssue');
      setAnalysis({ loading: false, result, error: null });
    } catch (failure) {
      setAnalysis({ loading: false, result: null, error: failure.message || String(failure) });
    }
  }

  async function openWorkspace() {
    try {
      setNavigationError(null);
      await router.navigate({ target: 'module', moduleKey: 'private-match-workspace' });
    } catch (navigationFailure) {
      setNavigationError(navigationFailure.message || String(navigationFailure));
    }
  }

  return <Stack space="space.200">
    <Heading size="small">Private Match</Heading>
    {loading && <LoadingView />}
    {!loading && error && <ErrorView message={error} onRetry={reload} />}
    {!loading && data && <Stack space="space.150">
      <Text>{data.issue.key} · {data.issue.summary}</Text>
      {nextRequest && <Surface><Stack space="space.100"><Heading size="small">Your next action</Heading>
        <Text>{nextRequest.title}</Text>
        <Text>{requestModel(nextRequest, data.identity.accountId).action}</Text>
        <Button appearance="primary" onClick={() => setSelectedId(nextRequest.id)}>Open request</Button>
      </Stack></Surface>}
      <Inline shouldWrap space="space.100">
        <Button appearance={nextRequest ? 'default' : 'primary'} onClick={analyze} isDisabled={analysis.loading}>
          Find verification opportunities</Button>
        <Button onClick={() => askRovo(`Analyze Jira work item ${data.issue.key} for confidential verification. Cite sources and explain any recommendation.`)}>
          Ask Private Match</Button>
      </Inline>
      {analysis.loading && <Stack space="space.100"><Spinner /><Text>Reading accessible work items and policies…</Text></Stack>}
      {analysis.error && <SectionMessage appearance="error" title="Analysis unavailable"><Text>{analysis.error}</Text></SectionMessage>}
      {analysis.result && <Recommendation result={analysis.result} reviewOpen={reviewOpen}
        onToggleReview={() => setReviewOpen((open) => !open)} />}
      {analysis.result?.recommendation?.status === 'supported' && <Button appearance="primary" onClick={() => setCreationMode((mode) => mode === 'proposal' ? null : 'proposal')}>
        {creationMode === 'proposal' ? 'Close request form' : 'Start suggested verification'}
      </Button>}
      <Button onClick={() => setShowMore((open) => !open)}>{showMore ? 'Hide other options' : 'More options'}</Button>
      {showMore && <Stack space="space.100">
        <Button onClick={() => setCreationMode((mode) => mode === 'manual' ? null : 'manual')}>
          {creationMode === 'manual' ? 'Close request form' : 'Start a different verification'}</Button>
        <Button onClick={() => askRovo(`Help me prepare a confidential verification request linked to Jira work item ${data.issue.key}. Use accessible context and ask for missing essentials.`)}>
          Prepare with Private Match</Button>
        <Button onClick={openWorkspace}>Open workspace</Button>
      </Stack>}
      {creationMode && <RequestForm key={creationMode} issue
        actorId={data.identity.accountId}
        proposal={creationMode === 'proposal' ? analysis.result?.recommendation?.proposal : null}
        onCreated={(record) => { setCreationMode(null); setSelectedId(record.id); requests.reload(true); }} />}
      <Inline spread="space-between" grow="fill" alignBlock="center" shouldWrap space="space.100">
        <Heading size="small">Verification requests</Heading>
        <Button onClick={() => requests.reload(true)}>Refresh</Button>
      </Inline>
      {requests.loading && <Spinner />}
      {requests.error && <SectionMessage appearance="warning"><Text>{requests.error}</Text></SectionMessage>}
      {(requests.data || []).length === 0 && !requests.loading && <Surface><Text>No verifications linked to this work item yet.</Text></Surface>}
      {visibleRequests.map((record) => { const model = requestModel(record, data.identity.accountId);
        return <Surface key={record.id}><Stack space="space.100">
          <Inline shouldWrap alignBlock="center" space="space.100"><Heading size="small">{record.title}</Heading>
            <Status record={record} model={model} /></Inline>
          <Text>{model.names.join(' and ')}</Text>
          {model.outcome && <SectionMessage appearance={findingModel(record).appearance} title={model.outcome}>
            <Text>{findingModel(record).nextAction}</Text></SectionMessage>}
          {model.action && <Text>Next: {model.action}</Text>}
          <Button onClick={() => setSelectedId(record.id)}>{selectedId === record.id ? 'Viewing request' : 'Open request'}</Button>
        </Stack></Surface>; })}
      {(requests.data || []).length > 3 && <Button onClick={() => setShowAll((value) => !value)}>
        {showAll ? 'Show fewer requests' : `Show all ${requests.data.length} requests`}</Button>}
      {selectedId && <Stack space="space.150">
        {selected.loading && <Spinner />}
        {selected.error && <SectionMessage appearance="error"><Text>{selected.error}</Text>
          <Button onClick={() => selected.reload()}>Retry</Button></SectionMessage>}
        {selected.data && <RequestDetails key={selected.data.id}
          record={selected.data} actorId={data.identity.accountId} onChanged={changed} compact />}
        {selected.data?.execution?.status === 'completed' && selected.data?.recipientAccountIds?.includes(data.identity.accountId) &&
          <Button onClick={() => askRovo(`Explain my authorized finding for request ${selectedId} and the next review step.`)}>
            Explain finding with Private Match</Button>}
      </Stack>}
      {navigationError && <SectionMessage appearance="error"><Text>{navigationError}</Text></SectionMessage>}
      {data.diagnosticsEnabled && <Button onClick={() => setShowDiagnostics((shown) => !shown)}>
        {showDiagnostics ? 'Hide developer diagnostics' : 'Show developer diagnostics'}
      </Button>}
      {data.diagnosticsEnabled && showDiagnostics && <Diagnostics />}
    </Stack>}
  </Stack>;
}

function SourceLink({ source, label }) {
  return source?.url ? <Link href={source.url}>{label}</Link> : label;
}

function Recommendation({ result, reviewOpen, onToggleReview }) {
  const { context, recommendation } = result;
  if (recommendation.status === 'no-opportunity') {
    return <Stack space="space.100">
      <Heading size="small">No supported verification opportunity</Heading>
      <Text>{recommendation.reason}</Text>
    </Stack>;
  }
  if (recommendation.status === 'insufficient-context') {
    return <Stack space="space.100">
      <SectionMessage appearance="warning" title="More context needed"><Text>{recommendation.reason}</Text></SectionMessage>
      {(recommendation.missingInformation || []).map((item) => <Text key={item}>• {item}</Text>)}
      {(context.warnings || []).map((item) => <Text key={item}>{item}</Text>)}
    </Stack>;
  }
  const proposal = recommendation.proposal;
  return <Stack space="space.200">
    <Heading size="small">Verification opportunity: {proposal.verificationType}</Heading>
    <Text>{recommendation.reason}</Text>
    <Button onClick={onToggleReview}>{reviewOpen ? 'Hide supporting context' : 'Review scope and policies'}</Button>
    {reviewOpen && <Stack space="space.100">
      {context.dependencies.map((item) => <Text key={item.key}>
        {item.relation || 'Related to'} <SourceLink source={item.source} label={item.key} />: {item.summary}</Text>)}
      {proposal.policies.map((policy) => <SourceLink key={policy.source.id} source={policy.source} label={policy.title} />)}
    </Stack>}
    {reviewOpen && <ProposalReview proposal={proposal} />}
    {(context.warnings || []).map((item) => <Text key={item}>{item}</Text>)}
  </Stack>;
}

function ProposalReview({ proposal }) {
  return <Stack space="space.200">
    <Heading size="small">Proposed purpose and scope</Heading>
    <Text>{proposal.purpose}</Text>
    {proposal.datasets.map((dataset) => <Text key={dataset.ownerRole}>
      {dataset.type}: {dataset.fields.join(', ')}. Selection: {dataset.selection}.
    </Text>)}
    <Heading size="small">Suggested participants</Heading>
    {proposal.participants.map((item) => <Text key={item.role}>
      {item.role}: {item.department || 'department to confirm'}; named owner/reviewer to confirm.
    </Text>)}
    <Heading size="small">Disclosure and consequences</Heading>
    {proposal.disclosure.permittedOutputs.map((item) => <Text key={item}>Proposed output: {item}</Text>)}
    {proposal.disclosure.restrictions.map((item) => <Text key={item}>{item}</Text>)}
    {proposal.consequences.map((item) => <Text key={item.source.id}>{item.text}</Text>)}
    {proposal.missingInformation.map((item) => <Text key={item}>To resolve: {item}</Text>)}
  </Stack>;
}
