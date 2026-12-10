import React, { useState } from 'react';
import { Button, Heading, Link, SectionMessage, Spinner, Stack, Text } from '@forge/react';
import { invoke, router } from '@forge/bridge';
import { useBackend } from './api.js';
import { ErrorView, LoadingView } from './components.jsx';
import { Diagnostics } from './diagnostics.jsx';
import { RequestDetails, RequestForm } from './collaboration.jsx';

export function IssuePanel() {
  const { data, error, loading, reload } = useBackend('issuePanelContext');
  const [showDiagnostics, setShowDiagnostics] = useState(false);
  const [navigationError, setNavigationError] = useState(null);
  const [analysis, setAnalysis] = useState({ loading: false, result: null, error: null });
  const [reviewOpen, setReviewOpen] = useState(false);
  const [creationMode, setCreationMode] = useState(null);
  const requests = useBackend('collaborationIssueList');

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

  return <Stack space="space.300">
    <Heading size="medium">Private Match</Heading>
    {loading && <LoadingView />}
    {!loading && error && <ErrorView message={error} onRetry={reload} />}
    {!loading && data && <Stack space="space.200">
      <Text>Work item: {data.issue.key} — {data.issue.summary}</Text>
      <Text>Project: {data.issue.project?.name || data.issue.project?.key || 'Unavailable'}</Text>
      <Text>Assignee: {data.issue.assignee?.displayName || 'Unassigned'}</Text>
      <Text>Signed in as {data.identity.displayName || data.identity.accountId}.</Text>
      <Button appearance="primary" onClick={analyze} isDisabled={analysis.loading}>
        Analyze this work item
      </Button>
      {analysis.loading && <Stack space="space.100"><Spinner /><Text>Reading accessible work items and policies…</Text></Stack>}
      {analysis.error && <SectionMessage appearance="error" title="Analysis unavailable"><Text>{analysis.error}</Text></SectionMessage>}
      {analysis.result && <Recommendation result={analysis.result} reviewOpen={reviewOpen}
        onToggleReview={() => setReviewOpen((open) => !open)} />}
      <Button onClick={() => setCreationMode((mode) => mode === 'manual' ? null : 'manual')}>
        {creationMode === 'manual' ? 'Hide manual collaboration form' : 'Start confidential collaboration'}
      </Button>
      {analysis.result?.recommendation?.status === 'supported' && <Button onClick={() => setCreationMode((mode) => mode === 'proposal' ? null : 'proposal')}>
        {creationMode === 'proposal' ? 'Hide proposal request form' : 'Create request from this proposal'}
      </Button>}
      {creationMode && <RequestForm key={creationMode} issue
        proposal={creationMode === 'proposal' ? analysis.result?.recommendation?.proposal : null}
        onCreated={() => { setCreationMode(null); requests.reload(); }} />}
      <Heading size="small">Requests for this work item</Heading>
      {requests.loading && <Spinner />}
      {requests.error && <SectionMessage appearance="warning"><Text>{requests.error}</Text></SectionMessage>}
      {(requests.data || []).length === 0 && !requests.loading && <Text>No requests visible to your account yet.</Text>}
      {(requests.data || []).map((record) => <RequestDetails key={`${record.id}-${record.changeNumber}`}
        record={record} actorId={data.identity.accountId} onChanged={requests.reload} />)}
      <Button appearance="primary" onClick={openWorkspace}>Open Private Match workspace</Button>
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
    <Text>Origin: <SourceLink source={proposal.origin.source} label={proposal.origin.key} /> — {proposal.origin.summary}</Text>
    {proposal.subject && <Text>Supplier subject: {proposal.subject.name || 'Name to confirm'} ({proposal.subject.reference})</Text>}
    <Heading size="small">Business context</Heading>
    {context.dependencies.length === 0 && <Text>No accessible linked work items were returned.</Text>}
    {context.dependencies.map((item) => <Text key={item.key}>
      {item.relation || 'Related to'} <SourceLink source={item.source} label={item.key} />: {item.summary} ({item.status || 'status unavailable'})
    </Text>)}
    <Heading size="small">Applicable policies</Heading>
    {proposal.policies.map((policy) => <Stack key={policy.source.id} space="space.050">
      <SourceLink source={policy.source} label={`${policy.title} · version ${policy.source.version}`} />
      <Text>{policy.evidenceExcerpt}</Text>
    </Stack>)}
    <Button onClick={onToggleReview}>{reviewOpen ? 'Hide verification proposal' : 'Review verification proposal'}</Button>
    {reviewOpen && <ProposalReview proposal={proposal} />}
    {(context.warnings || []).map((item) => <Text key={item}>{item}</Text>)}
    <Text>This is a draft recommendation. It does not grant access, collect records, or start verification.</Text>
  </Stack>;
}

function ProposalReview({ proposal }) {
  return <Stack space="space.200">
    <Heading size="small">Proposed purpose and scope</Heading>
    <Text>{proposal.purpose}</Text>
    {proposal.datasets.map((dataset) => <Text key={dataset.ownerRole}>
      {dataset.type}: {dataset.fields.join(', ')}. Selection: {dataset.selection}.
    </Text>)}
    <Heading size="small">Participants and approvals</Heading>
    {proposal.participants.map((item) => <Text key={item.role}>
      {item.role}: {item.department || 'department to confirm'}; named owner/reviewer to confirm.
    </Text>)}
    {proposal.approvals.map((item) => <Text key={item.ownerRole}>{item.ownerRole}: {item.decision}.</Text>)}
    <Heading size="small">Disclosure and consequences</Heading>
    {proposal.disclosure.permittedOutputs.map((item) => <Text key={item}>Proposed output: {item}</Text>)}
    {proposal.disclosure.restrictions.map((item) => <Text key={item}>{item}</Text>)}
    {proposal.consequences.map((item) => <Text key={item.source.id}>{item.text}</Text>)}
    {proposal.missingInformation.map((item) => <Text key={item}>To resolve: {item}</Text>)}
  </Stack>;
}
