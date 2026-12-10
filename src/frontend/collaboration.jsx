import React, { useEffect, useState } from 'react';
import { Button, Heading, Inline, Link, SectionMessage, Select, Spinner, Stack, Text,
  TextArea, Textfield, UserPicker } from '@forge/react';
import { invoke } from '@forge/bridge';

const statusLabel = (status) => ({ draft: 'Draft', awaiting_contributions: 'Awaiting contributions',
  awaiting_approvals: 'Awaiting approvals', authorized: 'Authorized',
  rejected: 'Rejected', cancelled: 'Cancelled' })[status] || status;
const personId = (value) => value?.id || value?.accountId || null;
const personIds = (value) => (Array.isArray(value) ? value : value ? [value] : []).map(personId).filter(Boolean);
const valueOf = (option) => option?.value || null;
const options = (values) => values.map((value) => ({ label: value, value }));

function Notice({ message, error }) {
  return message && <SectionMessage appearance={error ? 'error' : 'information'}><Text>{message}</Text></SectionMessage>;
}

function useAction(onSuccess) {
  const [state, setState] = useState({ busy: false, message: '', error: false });
  async function run(name, payload) {
    setState({ busy: true, message: '', error: false });
    try {
      const result = await invoke(name, payload);
      setState({ busy: false, message: 'Saved. Review the current request state below.', error: false });
      onSuccess?.(result);
      return result;
    } catch (error) {
      setState({ busy: false, message: error.message || String(error), error: true });
      return null;
    }
  }
  return { ...state, run };
}

export function RequestForm({ issue = false, proposal = null, onCreated }) {
  const [title, setTitle] = useState(proposal?.verificationType || '');
  const [purpose, setPurpose] = useState(proposal?.purpose || '');
  const [summary, setSummary] = useState(proposal?.subject?.reference
    ? `Screen proposed banking details for supplier ${proposal.subject.reference}.` : '');
  const [operation, setOperation] = useState('overlap');
  const [ownerA, setOwnerA] = useState(null);
  const [ownerB, setOwnerB] = useState(null);
  const [reviewers, setReviewers] = useState([]);
  const [recipients, setRecipients] = useState([]);
  const [conceptA, setConceptA] = useState(proposal?.datasets?.[0]?.type || 'First comparison identifier');
  const [conceptB, setConceptB] = useState(proposal?.datasets?.[1]?.type || 'Second comparison identifier');
  const [restrictions, setRestrictions] = useState('');
  const [search, setSearch] = useState('');
  const [suggestions, setSuggestions] = useState({ users: [], teams: [], graphUsers: [] });
  const action = useAction(onCreated);

  useEffect(() => {
    invoke('collaborationSuggestions', { query: '' }).then(setSuggestions).catch(() => {});
  }, []);
  async function findUsers() {
    try { setSuggestions(await invoke('collaborationSuggestions', { query: search })); }
    catch { setSuggestions({ users: [], teams: [], graphUsers: [] }); }
  }
  async function create() {
    const input = { title, purpose, summary, operation,
      permittedOutput: operation === 'overlap' ? 'indicator' : 'count',
      ownerAccountIds: [personId(ownerA), personId(ownerB)],
      reviewerAccountIds: personIds(reviewers), recipientAccountIds: personIds(recipients),
      requirements: [{ concept: conceptA }, { concept: conceptB }],
      restrictions: restrictions.trim() ? [restrictions.trim()] : [] };
    return action.run(issue ? 'collaborationCreateFromIssue' : 'collaborationCreate',
      { input, useRecommendation: Boolean(proposal) });
  }
  return <Stack space="space.200">
    <Heading size="small">{proposal ? 'Create from verification proposal' : issue ? 'Start confidential collaboration' : 'Create standalone request'}</Heading>
    <Text>The two selected data owners will each choose their own dataset and approve independently.</Text>
    <Text>Title</Text><Textfield value={title} onChange={(event) => setTitle(event.target.value)} />
    <Text>Business purpose</Text><TextArea value={purpose} onChange={(event) => setPurpose(event.target.value)} />
    <Text>Collaboration summary shared with invitees (do not include restricted issue details)</Text>
    <TextArea value={summary} onChange={(event) => setSummary(event.target.value)} />
    <Text>Operation</Text><Select options={[{ label: 'Overlap: yes/no', value: 'overlap' },
      { label: 'Intersection count', value: 'cardinality' }]} value={{ label: operation === 'overlap' ? 'Overlap: yes/no' : 'Intersection count', value: operation }}
      onChange={(option) => setOperation(valueOf(option))} />
    <Text>First data owner</Text><UserPicker onChange={setOwnerA} />
    <Text>First comparison requirement</Text><Textfield value={conceptA} onChange={(event) => setConceptA(event.target.value)} />
    <Text>Second data owner</Text><UserPicker onChange={setOwnerB} />
    <Text>Second comparison requirement</Text><Textfield value={conceptB} onChange={(event) => setConceptB(event.target.value)} />
    <Text>Optional reviewers</Text><UserPicker isMulti onChange={setReviewers} />
    <Text>Authorized result recipients</Text><UserPicker isMulti onChange={setRecipients} />
    <Text>Additional disclosure restriction</Text><Textfield value={restrictions} onChange={(event) => setRestrictions(event.target.value)} />
    {suggestions.teams.length > 0 && <Text>Teamwork Graph context: {suggestions.teams.map((item) => item.displayName).join(', ')}. Membership does not grant access.</Text>}
    {suggestions.graphUsers?.length > 0 && <Text>Teamwork Graph member suggestions: {suggestions.graphUsers.map((user) => user.displayName).join(', ')}. Select actual accounts above to invite them.</Text>}
    <Text>Search Atlassian users if the picker does not show someone</Text>
    <Inline space="space.100"><Textfield value={search} onChange={(event) => setSearch(event.target.value)} />
      <Button onClick={findUsers}>Search users</Button></Inline>
    {suggestions.users.map((user) => <Text key={user.accountId}>{user.displayName} · {user.accountId}</Text>)}
    <Button appearance="primary" isDisabled={action.busy} onClick={create}>Create draft request</Button>
    {action.busy && <Spinner />}
    <Notice message={action.message} error={action.error} />
  </Stack>;
}

function labelFor(record, id) {
  return record.participantProfiles?.[id] || id;
}

function Scope({ record }) {
  return <Stack space="space.150">
    <Text>Purpose: {record.purpose}</Text>
    <Text>Shared summary: {record.summary}</Text>
    <Text>Operation: {record.operation === 'overlap' ? 'Overlap indicator' : 'Intersection count'}</Text>
    <Text>Permitted output: {record.disclosure.permittedOutput}</Text>
    {record.protocol && <Text>Protocol roles: {labelFor(record, record.protocol.clientAccountId)} computes; {labelFor(record, record.protocol.serverAccountId)} responds. {record.protocol.disclosure}</Text>}
    <Text>Recipients: {record.recipientAccountIds.length ? record.recipientAccountIds.map((id) => labelFor(record, id)).join(', ') : 'None selected yet'}</Text>
    {record.disclosure.restrictions.map((item, index) => <Text key={index}>Restriction: {item}</Text>)}
    {record.contributors.map((item, index) => <Stack key={item.accountId} space="space.050">
      <Text>Owner {index + 1}: {labelFor(record, item.accountId)} · {item.requirement.concept}</Text>
      <Text>{item.contribution ? `${item.contribution.datasetType}, version ${item.contribution.version}; field ${item.contribution.comparisonField}; ${item.contribution.normalization}; commitment ${item.contribution.commitment.slice(0, 12)}…` : 'No dataset selected'}</Text>
      {item.contribution?.snapshotFilter && <Text>Snapshot filter: {item.contribution.snapshotFilter.field} equals {item.contribution.snapshotFilter.value}</Text>}
      {item.contribution?.recordFilter && <Text>Request filter: {item.contribution.recordFilter.field} equals {item.contribution.recordFilter.value}</Text>}
      <Text>Approval: {item.approval ? `Approved revision ${item.approval.revision}` : 'Pending'}</Text>
    </Stack>)}
    {record.policies.map((policy) => <Link key={policy.url} href={policy.url}>{policy.title} · version {policy.version}</Link>)}
    <Text>Scope revision {record.revision} · digest {record.scopeDigest.slice(0, 16)}…</Text>
  </Stack>;
}

function Contribution({ record, actorId, onChanged }) {
  const owner = record.contributors.find((item) => item.accountId === actorId);
  const [datasets, setDatasets] = useState([]);
  const [datasetId, setDatasetId] = useState('');
  const [versionNumber, setVersionNumber] = useState(null);
  const [field, setField] = useState('');
  const [filterField, setFilterField] = useState('');
  const [filterValue, setFilterValue] = useState('');
  const action = useAction(onChanged);
  useEffect(() => {
    if (owner) invoke('collaborationMyDatasets').then((items) => setDatasets(items.filter((item) => item.status === 'active'))).catch(() => setDatasets([]));
  }, [owner?.accountId]);
  if (!owner || !['awaiting_contributions', 'awaiting_approvals', 'authorized'].includes(record.status)) return null;
  const dataset = datasets.find((item) => item.id === datasetId);
  const version = dataset?.versions.find((item) => item.version === versionNumber);
  const requiredFilter = owner.requirement.requiredFilter;
  const genericTemplate = Boolean(requiredFilter && version?.type === 'generic_csv');
  const supplierOwner = record.contributors[0].accountId === actorId;
  const templateField = genericTemplate ? (supplierOwner ? version.referenceField : filterField) : requiredFilter?.field;
  const selectedFilter = requiredFilter ? { field: templateField, operator: 'equals', value: requiredFilter.value }
    : (filterField ? { field: filterField, operator: 'equals', value: filterValue } : null);
  return <Stack space="space.150">
    <Heading size="small">Your dataset contribution</Heading>
    <Text>Requirement: {owner.requirement.concept}</Text>
    <Text>Choose one of your active datasets</Text>
    <Select options={datasets.map((item) => ({ label: `${item.name} (${item.type})`, value: item.id }))}
      onChange={(option) => { setDatasetId(valueOf(option)); setVersionNumber(null); setField(''); setFilterField(''); }} />
    {dataset && <><Text>Exact version</Text><Select options={dataset.versions.map((item) => ({ label: `Version ${item.version}`, value: item.version }))}
      onChange={(option) => { setVersionNumber(valueOf(option)); setField(''); setFilterField(''); }} /></>}
    {version && <><Text>Comparison field registered for this version</Text>
      <Select options={options(version.comparisonFields)} onChange={(option) => setField(valueOf(option))} />
      <Text>Normalization: {version.normalization || 'identifier-v1'}. Snapshot selection: {version.selectionRule}.</Text>
      {requiredFilter && !genericTemplate ? <Text>Required request filter: {requiredFilter.field} equals {requiredFilter.value}</Text>
        : genericTemplate ? <>
          <Text>Required request filter value: {requiredFilter.value}</Text>
          {supplierOwner ? <Text>Generic supplier reference field: {version.referenceField || 'missing; register a reference field first'}</Text>
            : <><Text>Select the generic field that marks active employees</Text>
              <Select options={options(version.availableFields)} onChange={(option) => setFilterField(valueOf(option))} /></>}
        </>
        : <><Text>Optional request filter field</Text><Select options={[{ label: 'None', value: '' }, ...options(version.availableFields)]}
          onChange={(option) => setFilterField(valueOf(option) || '')} />
          {filterField && <><Text>Filter value</Text><Textfield value={filterValue} onChange={(event) => setFilterValue(event.target.value)} /></>}</>}
      <Button appearance="primary" isDisabled={action.busy || !field || (genericTemplate && !templateField)} onClick={() => action.run('collaborationContribute', {
        id: record.id, expectedChangeNumber: record.changeNumber,
        selection: { datasetId, version: versionNumber, comparisonField: field,
          normalization: version.normalization || 'identifier-v1', recordFilter: selectedFilter },
      })}>Confirm this contribution</Button></>}
    <Text>No CSV or recovery file is selected in this phase.</Text>
    <Notice message={action.message} error={action.error} />
  </Stack>;
}

function Revise({ record, onChanged }) {
  const [title, setTitle] = useState(record.title);
  const [purpose, setPurpose] = useState(record.purpose);
  const [summary, setSummary] = useState(record.summary);
  const [operation, setOperation] = useState(record.operation);
  const [ownerA, setOwnerA] = useState(null);
  const [ownerB, setOwnerB] = useState(null);
  const [conceptA, setConceptA] = useState(record.contributors[0].requirement.concept);
  const [conceptB, setConceptB] = useState(record.contributors[1].requirement.concept);
  const [restrictions, setRestrictions] = useState(record.disclosure.restrictions.join('; '));
  const [reviewers, setReviewers] = useState(null);
  const [recipients, setRecipients] = useState(null);
  const action = useAction(onChanged);
  return <Stack space="space.150">
    <Heading size="small">Revise scope</Heading>
    <Text>Title</Text><Textfield value={title} onChange={(event) => setTitle(event.target.value)} />
    <Text>Purpose</Text><TextArea value={purpose} onChange={(event) => setPurpose(event.target.value)} />
    <Text>Shared summary</Text><TextArea value={summary} onChange={(event) => setSummary(event.target.value)} />
    <Text>Operation</Text><Select options={[{ label: 'Overlap', value: 'overlap' }, { label: 'Intersection count', value: 'cardinality' }]}
      onChange={(option) => setOperation(valueOf(option))} />
    {record.status === 'draft' && <>
      <Text>First owner (currently {labelFor(record, record.contributors[0].accountId)})</Text>
      <UserPicker defaultValue={record.contributors[0].accountId} onChange={setOwnerA} />
      <Text>Second owner (currently {labelFor(record, record.contributors[1].accountId)})</Text>
      <UserPicker defaultValue={record.contributors[1].accountId} onChange={setOwnerB} />
    </>}
    <Text>First comparison requirement</Text><Textfield value={conceptA} onChange={(event) => setConceptA(event.target.value)} />
    <Text>Second comparison requirement</Text><Textfield value={conceptB} onChange={(event) => setConceptB(event.target.value)} />
    <Text>Reviewers (currently {record.reviewerAccountIds.map((id) => labelFor(record, id)).join(', ') || 'none'})</Text>
    <UserPicker isMulti defaultValue={record.reviewerAccountIds} onChange={setReviewers} />
    <Text>Recipients (currently {record.recipientAccountIds.map((id) => labelFor(record, id)).join(', ') || 'none'})</Text>
    <UserPicker isMulti defaultValue={record.recipientAccountIds} onChange={setRecipients} />
    <Text>Disclosure restrictions (separate multiple restrictions with semicolons)</Text>
    <TextArea value={restrictions} onChange={(event) => setRestrictions(event.target.value)} />
    <Button isDisabled={action.busy} onClick={() => action.run('collaborationRevise', {
      id: record.id, expectedChangeNumber: record.changeNumber,
      input: { title, purpose, summary, operation, permittedOutput: operation === 'overlap' ? 'indicator' : 'count',
        requirements: [{ concept: conceptA }, { concept: conceptB }],
        restrictions: restrictions.split(';').map((item) => item.trim()).filter(Boolean),
        ...(record.status === 'draft' && (ownerA || ownerB) ? { ownerAccountIds: [personId(ownerA) || record.contributors[0].accountId,
          personId(ownerB) || record.contributors[1].accountId] } : {}),
        ...(reviewers !== null ? { reviewerAccountIds: personIds(reviewers) } : {}),
        ...(recipients !== null ? { recipientAccountIds: personIds(recipients) } : {}) },
    })}>Save new revision and reset approvals</Button>
    <Notice message={action.message} error={action.error} />
  </Stack>;
}

export function RequestDetails({ record, actorId, onChanged, onExecute }) {
  const [showRevise, setShowRevise] = useState(false);
  const eligibleClients = record.contributors.filter((item) => record.recipientAccountIds.includes(item.accountId));
  const [clientId, setClientId] = useState(record.protocol?.clientAccountId || eligibleClients[0]?.accountId || '');
  const action = useAction(onChanged);
  const isInitiator = record.initiatorAccountId === actorId;
  const owner = record.contributors.find((item) => item.accountId === actorId);
  return <Stack space="space.200">
    <Heading size="small">{record.title}</Heading>
    <Text>{statusLabel(record.status)} · request {record.id}</Text>
    {record.status === 'authorized' && <Text>{record.readyForComputation ? 'Ready for private computation in the Datasets tab.' : 'Finalize protocol roles or restore an active dataset version before computation.'}</Text>}
    {record.execution && <Text>Computation: {record.execution.status} · attempt {record.execution.attempt} of 2</Text>}
    {record.execution?.result && <Text>Approved finding: {record.operation === 'overlap'
      ? (record.execution.result.overlap ? 'Overlap detected' : 'No overlap detected')
      : `${record.execution.result.count} matching identifiers`}</Text>}
    {record.readyForComputation && owner && onExecute && <Button appearance="primary" onClick={onExecute}>
      {record.execution ? 'Participate in private computation' : 'Execute private computation'}
    </Button>}
    {record.originIssueKey && <Text>Origin: {record.originIssueKey}</Text>}
    <Scope record={record} />
    {isInitiator && record.contributors.every((item) => item.contribution) && eligibleClients.length > 0 &&
      !['rejected', 'cancelled'].includes(record.status) && (!record.execution || ['failed', 'expired'].includes(record.execution.status)) &&
      <Stack space="space.100">
        <Heading size="small">Finalize private computation roles</Heading>
        <Text>The computing owner must be an authorized result recipient. That owner learns the exact intersection count, even when the shared result is only yes or no. The responding owner learns the computing set size. Saving roles creates a new scope revision and clears both approvals.</Text>
        <Select options={eligibleClients.map((item) => ({ label: labelFor(record, item.accountId), value: item.accountId }))}
          value={eligibleClients.find((item) => item.accountId === clientId) ? { label: labelFor(record, clientId), value: clientId } : null}
          onChange={(option) => setClientId(valueOf(option))} />
        <Button isDisabled={action.busy || !clientId} onClick={() => action.run('collaborationSetProtocol',
          { id: record.id, expectedChangeNumber: record.changeNumber, clientAccountId: clientId })}>Save roles and require fresh approvals</Button>
      </Stack>}
    {record.status === 'draft' && isInitiator && <Button appearance="primary" isDisabled={action.busy}
      onClick={() => action.run('collaborationInvite', { id: record.id, expectedChangeNumber: record.changeNumber })}>Invite selected participants</Button>}
    {isInitiator && !['rejected', 'cancelled'].includes(record.status) && <>
      <Button onClick={() => setShowRevise((shown) => !shown)}>{showRevise ? 'Hide scope editor' : 'Revise request'}</Button>
      {showRevise && <Revise key={`${record.id}-${record.revision}`} record={record} onChanged={onChanged} />}
      <Button appearance="danger" isDisabled={action.busy}
        onClick={() => action.run('collaborationCancel', { id: record.id, expectedChangeNumber: record.changeNumber })}>Cancel request</Button>
    </>}
    <Contribution key={`${record.id}-${record.revision}`} record={record} actorId={actorId} onChanged={onChanged} />
    {owner && record.status === 'awaiting_approvals' && !owner.approval && <Stack space="space.100">
      <Text>Review the complete scope above. Approval applies only to revision {record.revision} and its digest.</Text>
      <Button appearance="primary" isDisabled={action.busy} onClick={() => action.run('collaborationApprove', {
        id: record.id, expectedChangeNumber: record.changeNumber, expectedRevision: record.revision,
        expectedDigest: record.scopeDigest,
      })}>Approve this exact scope</Button>
    </Stack>}
    {owner && ['awaiting_contributions', 'awaiting_approvals'].includes(record.status) && <Button appearance="danger" isDisabled={action.busy}
      onClick={() => action.run('collaborationReject', { id: record.id, expectedChangeNumber: record.changeNumber })}>Decline participation</Button>}
    <Heading size="small">Activity</Heading>
    {record.activity.map((item, index) => <Text key={index}>{item.at}: {labelFor(record, item.actorAccountId)} {item.type} (revision {item.revision})</Text>)}
    <Notice message={action.message} error={action.error} />
  </Stack>;
}

export function RequestsView({ records, actorId, onChanged, onExecute }) {
  const [creating, setCreating] = useState(false);
  const [selectedId, setSelectedId] = useState(null);
  const selected = records.find((item) => item.id === selectedId);
  return <Stack space="space.250">
    <Heading size="medium">Verification Requests</Heading>
    <Button onClick={() => setCreating((shown) => !shown)}>{creating ? 'Hide request form' : 'Create standalone request'}</Button>
    {creating && <RequestForm onCreated={() => { setCreating(false); onChanged(); }} />}
    {records.length === 0 && <Text>No requests are available to your account.</Text>}
    {records.map((record) => <Button key={record.id} onClick={() => setSelectedId(record.id)}>
      {record.title} · {statusLabel(record.status)} · {record.initiatorAccountId === actorId ? 'created by you' : 'received'}
    </Button>)}
    {selected && <RequestDetails key={`${selected.id}-${selected.changeNumber}`} record={selected} actorId={actorId} onChanged={onChanged} onExecute={onExecute} />}
  </Stack>;
}

export function ApprovalsView({ records, actorId, onChanged, onExecute }) {
  const incoming = records.filter((record) => record.contributors.some((item) => item.accountId === actorId) &&
    ['awaiting_contributions', 'awaiting_approvals', 'authorized'].includes(record.status));
  return <Stack space="space.250">
    <Heading size="medium">Approvals and invitations</Heading>
    {incoming.length === 0 && <Text>No contribution or approval actions are assigned to you.</Text>}
    {incoming.map((record) => <RequestDetails key={`${record.id}-${record.changeNumber}`} record={record} actorId={actorId} onChanged={onChanged} onExecute={onExecute} />)}
  </Stack>;
}

export function RequestOverview({ records, actorId }) {
  const pending = records.filter((record) => record.contributors.some((item) => item.accountId === actorId &&
    ((record.status === 'awaiting_contributions' && !item.contribution) ||
      (record.status === 'awaiting_approvals' && !item.approval))));
  return <Stack space="space.150">
    <Heading size="small">Collaboration activity</Heading>
    <Text>{records.length} requests visible · {pending.length} actions waiting for you · {records.filter((item) => item.status === 'authorized').length} authorized</Text>
    {pending.map((record) => <Text key={record.id}>Action needed: {record.title} · {statusLabel(record.status)}</Text>)}
    {records.length === 0 && <Text>No collaboration requests yet.</Text>}
  </Stack>;
}
