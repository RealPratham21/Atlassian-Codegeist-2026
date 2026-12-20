import React, { useState } from 'react';
import { Box, Button, Heading, Inline, Link, Lozenge, SectionMessage, Select, Stack, Text, TextArea, Textfield } from '@forge/react';
import { invoke } from '@forge/bridge';
import { findingModel } from './finding-model.js';
import { displayDate } from './request-model.js';
import { Surface } from './design.jsx';

const label = (record, id) => record.participantProfiles?.[id] || 'Data owner';

// The exact permitted result is shared by Request details and the Findings
// tab. It is rendered only from a user-authorized full request read; list
// projections intentionally contain counts, never matched references.
export function AuthorizedResult({ record, contained = false }) {
  const result = record.execution?.result;
  if (!result) return <Text>The result is restricted to named recipients.</Text>;
  const references = result.references || [];
  const content = <Stack space="space.100">
    <Heading size="small">Authorized result</Heading>
    {record.operation === 'overlap' && <Text>{result.overlap ? 'Overlap detected' : 'No overlap detected'}</Text>}
    {record.operation === 'cardinality' && <Text>{result.count} matching identifiers</Text>}
    {record.operation === 'matched_references' && <>
      <Text>{result.count} matching identifiers · {references.length} computing-owner record references</Text>
      <Heading size="small">Matching references</Heading>
      {references.length ? references.map((reference) => <Text key={reference}>{reference}</Text>)
        : <Text>No matching references.</Text>}
      <Text>These identify rows in the computing owner’s dataset only. The responding owner’s rows are not disclosed.</Text>
    </>}
  </Stack>;
  return contained ? content : <Surface>{content}</Surface>;
}

export function EvidenceFacts({ record }) {
  const evidence = record.evidence;
  if (!evidence) return <Text>Evidence details are unavailable for this verification.</Text>;
  return <Stack space="space.050">
    <Heading size="small">Verification evidence</Heading>
    <Text>Evidence version {evidence.version} · scope revision {evidence.revision}</Text>
    <Text>Completed {displayDate(evidence.completedAt)} · {record.operation === 'matched_references'
      ? 'Computing-owner matched references' : record.operation === 'cardinality'
        ? 'Matching identifier count' : 'Overlap result'}</Text>
    {(evidence.participants || []).map((item) => <Text key={item.accountId}>
      {label(record, item.accountId)} · dataset version {item.contribution?.version ?? 'unavailable'}</Text>)}
    {evidence.outcomeSource && <Text>{evidence.outcomeSource}</Text>}
  </Stack>;
}

export function FindingPanel({ record, actorId, onChanged }) {
  const finding = findingModel(record);
  const [showEvidence, setShowEvidence] = useState(false);
  const [showTechnical, setShowTechnical] = useState(false);
  const [decision, setDecision] = useState('investigate');
  const [note, setNote] = useState('');
  const [reviewIssueKey, setReviewIssueKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  if (!finding) return <Stack space="space.100">
    <Text>Calculation complete. The finding is restricted to named result recipients.</Text>
    {record.evidence && <Text>Evidence version {record.evidence.version} · scope revision {record.evidence.revision}
      {' · completed '}{displayDate(record.evidence.completedAt)}</Text>}
    {record.originIssueKey && record.initiatorAccountId === actorId && <Button isDisabled={busy || record.jiraPublication?.status === 'published'}
      onClick={() => otherAction('collaborationPublishSummary')}>
      {record.jiraPublication?.status === 'published' ? 'Safe Jira summary published' : 'Publish safe summary to source issue'}
    </Button>}
    {message && <Text>{message}</Text>}
  </Stack>;
  const evidence = record.evidence;
  const canReview = [...record.reviewerAccountIds, ...record.recipientAccountIds].includes(actorId);
  async function saveDecision() {
    setBusy(true); setMessage('');
    try {
      await invoke('collaborationRecordDecision', { id: record.id,
        expectedChangeNumber: record.changeNumber, decision, note });
      setNote(''); setMessage('Review decision recorded.'); await onChanged?.();
    } catch (error) { setMessage(error.message || 'Could not record decision.'); }
    finally { setBusy(false); }
  }
  async function otherAction(name, extra = {}) {
    setBusy(true); setMessage('');
    try {
      await invoke(name, { id: record.id, expectedChangeNumber: record.changeNumber, ...extra });
      setMessage(name === 'collaborationPublishSummary' ? 'Safe summary published to the source issue.'
        : 'Restricted review work item linked.');
      await onChanged?.();
    } catch (error) { setMessage(error.message || 'Action could not be completed.'); }
    finally { setBusy(false); }
  }
  return <Stack space="space.150">
    <Surface><Stack space="space.100">
      <Inline shouldWrap alignBlock="center" space="space.100"><Heading size="small">Verification finding</Heading>
        <Lozenge appearance={finding.appearance === 'warning' ? 'warning' : 'information'}>{finding.outcome}</Lozenge></Inline>
      <SectionMessage appearance={finding.appearance}><Text>{finding.implication}</Text></SectionMessage>
      <Text>{record.purpose}</Text>
      <Text>Completed {displayDate(record.execution.completedAt)} · {record.contributors.map((item) =>
        label(record, item.accountId)).join(' and ')}</Text>
      <Text>Next: {finding.nextAction}</Text>
    </Stack></Surface>
    <AuthorizedResult record={record} />
    <Inline shouldWrap space="space.100">
      <Button onClick={() => setShowEvidence(!showEvidence)}>{showEvidence ? 'Hide evidence' : 'View evidence'}</Button>
      {record.originIssueKey && <Link href={`/browse/${record.originIssueKey}`}>Source issue {record.originIssueKey}</Link>}
    </Inline>
    {showEvidence && evidence && <Stack space="space.100">
      <Heading size="small">Verification evidence · version {evidence.version}</Heading>
      <Text>Scope revision {evidence.revision}</Text>
      <Text>Purpose: {evidence.purpose}</Text>
      <Text>Operation: {evidence.operation} · output: {evidence.disclosure.permittedOutput}</Text>
      <Text>Authorized recipients: {evidence.recipientAccountIds.map((id) => label(record, id)).join(', ')}</Text>
      <Text>Started {displayDate(evidence.startedAt)} · completed {displayDate(evidence.completedAt)}</Text>
      {evidence.participants.map((item) => <Text key={item.accountId}>
        {label(record, item.accountId)} approved {displayDate(item.approvedAt)} · dataset version {item.contribution.version}
      </Text>)}
      <Text>{evidence.outcomeSource}</Text>
      <Inline><Button appearance="subtle" onClick={() => setShowTechnical(!showTechnical)}>
        {showTechnical ? 'Hide technical scope' : 'Technical scope'}</Button></Inline>
      {showTechnical && <Stack space="space.050">
        <Text>Request ID: {evidence.requestId}</Text>
        <Text>Protocol: {evidence.protocol.name}</Text>
        <Text>Scope digest: {evidence.scopeDigest || 'Unavailable for earlier evidence'}</Text>
        {evidence.protocolConfiguration && <Text>False positive rate: {evidence.protocolConfiguration.falsePositiveRate}
          {' · structure '}{evidence.protocolConfiguration.dataStructure}</Text>}
        <Text>{evidence.protocol.disclosure}</Text>
        {evidence.participants.map((item) => <Text key={item.accountId}>
          {label(record, item.accountId)} · field {item.contribution.comparisonField} · normalization {item.contribution.normalization}
          {' · snapshot selection '}{item.contribution.snapshotFilter?.field || 'registered rule'}
          {' · request filter '}{item.contribution.recordFilter
            ? `${item.contribution.recordFilter.field} equals ${item.contribution.recordFilter.value}` : 'none'}
          {' · commitment '}{item.contribution.commitment}
        </Text>)}
      </Stack>}
    </Stack>}
    <Stack space="space.050">
      <Heading size="small">Related policies</Heading>
      {record.policies?.map((policy) => <Link key={policy.url} href={policy.url}>
        {policy.title} · version {policy.version}</Link>)}
    </Stack>
    {(record.reviewDecisions || []).map((item) => <Text key={item.version}>
      Review {item.version} · {item.decision.replaceAll('_', ' ')} · {displayDate(item.at)}
      {item.note ? ` · ${item.note}` : ''}</Text>)}
    {(record.reviewLinks || []).map((item) => <Link key={item.issueKey} href={`/browse/${item.issueKey}`}>
      Restricted review: {item.issueKey}</Link>)}
    {record.originIssueKey && record.initiatorAccountId === actorId && <Inline><Button isDisabled={busy || record.jiraPublication?.status === 'published'}
      onClick={() => otherAction('collaborationPublishSummary')}>
      {record.jiraPublication?.status === 'published' ? 'Safe Jira summary published' : 'Publish safe summary to source issue'}
    </Button></Inline>}
    {canReview && <Surface><Stack space="space.100">
      <Heading size="small">Record a review decision</Heading>
      <Box xcss={{ width: '320px', maxWidth: '100%' }}><Select options={[{ label: 'Investigate', value: 'investigate' },
        { label: 'Need more information', value: 'needs_information' },
        { label: 'Reviewed; no further action', value: 'reviewed_no_action' }]}
      value={{ label: decision.replaceAll('_', ' '), value: decision }} onChange={(value) => setDecision(value.value)} /></Box>
      <Box xcss={{ maxWidth: '640px' }}><TextArea value={note} onChange={(event) => setNote(event.target.value)} /></Box>
      <Inline><Button isDisabled={busy} onClick={saveDecision}>Save decision</Button></Inline>
      <Text>Link an existing Jira work item with an issue security level for restricted follow-up. No finding is copied there.</Text>
      <Inline shouldWrap space="space.100" alignBlock="center">
        <Box xcss={{ width: '220px' }}><Textfield value={reviewIssueKey} onChange={(event) => setReviewIssueKey(event.target.value)}
          placeholder="Jira issue key" aria-label="Restricted review Jira issue key" /></Box>
        <Button isDisabled={busy || !reviewIssueKey} onClick={() => otherAction('collaborationLinkReviewIssue',
          { issueKey: reviewIssueKey.trim().toUpperCase() })}>Link restricted review work item</Button>
      </Inline>
      {message && <Text>{message}</Text>}
    </Stack></Surface>}
  </Stack>;
}
