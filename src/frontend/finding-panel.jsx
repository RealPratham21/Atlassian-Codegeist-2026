import React, { useState } from 'react';
import { Button, Heading, Inline, Link, Lozenge, SectionMessage, Select, Stack, Text, TextArea, Textfield } from '@forge/react';
import { invoke } from '@forge/bridge';
import { findingModel } from './finding-model.js';
import { displayDate } from './request-model.js';
import { Surface } from './design.jsx';

const label = (record, id) => record.participantProfiles?.[id] || 'Data owner';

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
    {record.operation === 'matched_references' && <Surface><Stack space="space.050">
      <Heading size="small">Computing owner’s matched references</Heading>
      {(record.execution.result.references || []).length
        ? record.execution.result.references.map((reference) => <Text key={reference}>{reference}</Text>)
        : <Text>No matching references.</Text>}
      <Text>These references identify rows in the computing owner’s dataset only. They do not identify the responding owner’s rows.</Text>
    </Stack></Surface>}
    {record.policies?.map((policy) => <Link key={policy.url} href={policy.url}>
      {policy.title} · version {policy.version}</Link>)}
    {record.originIssueKey && <Link href={`/browse/${record.originIssueKey}`}>Origin: {record.originIssueKey}</Link>}
    <Button onClick={() => setShowEvidence(!showEvidence)}>{showEvidence ? 'Hide evidence' : 'View evidence'}</Button>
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
      <Button onClick={() => setShowTechnical(!showTechnical)}>{showTechnical ? 'Hide technical scope' : 'Technical scope'}</Button>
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
    {(record.reviewDecisions || []).map((item) => <Text key={item.version}>
      Review {item.version} · {item.decision.replaceAll('_', ' ')} · {displayDate(item.at)}
      {item.note ? ` · ${item.note}` : ''}</Text>)}
    {(record.reviewLinks || []).map((item) => <Link key={item.issueKey} href={`/browse/${item.issueKey}`}>
      Restricted review: {item.issueKey}</Link>)}
    {record.originIssueKey && record.initiatorAccountId === actorId && <Button isDisabled={busy || record.jiraPublication?.status === 'published'}
      onClick={() => otherAction('collaborationPublishSummary')}>
      {record.jiraPublication?.status === 'published' ? 'Safe Jira summary published' : 'Publish safe summary to source issue'}
    </Button>}
    {canReview && <Stack space="space.100">
      <Heading size="small">Record a review decision</Heading>
      <Select options={[{ label: 'Investigate', value: 'investigate' },
        { label: 'Need more information', value: 'needs_information' },
        { label: 'Reviewed; no further action', value: 'reviewed_no_action' }]}
      value={{ label: decision.replaceAll('_', ' '), value: decision }} onChange={(value) => setDecision(value.value)} />
      <TextArea value={note} onChange={(event) => setNote(event.target.value)} />
      <Button isDisabled={busy} onClick={saveDecision}>Save decision</Button>
      <Text>Link an existing Jira work item with an issue security level for restricted follow-up. No finding is copied there.</Text>
      <Textfield value={reviewIssueKey} onChange={(event) => setReviewIssueKey(event.target.value)} />
      <Button isDisabled={busy || !reviewIssueKey} onClick={() => otherAction('collaborationLinkReviewIssue',
        { issueKey: reviewIssueKey.trim().toUpperCase() })}>Link restricted review work item</Button>
      {message && <Text>{message}</Text>}
    </Stack>}
  </Stack>;
}
