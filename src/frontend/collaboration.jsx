import React, { useEffect, useState } from 'react';
import { Box, Button, DynamicTable, Frame, Heading, Inline, Link, Lozenge, ProgressBar, SectionMessage,
  Select, Spinner, Stack, Text, TextArea, Textfield, UserPicker } from '@forge/react';
import { events, invoke } from '@forge/bridge';
import { displayDate, requestModel } from './request-model.js';
import { FindingPanel } from './finding-panel.jsx';
import { useRequestDetail } from './api.js';
import { People, SectionTitle, Status, Surface } from './design.jsx';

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
      await onSuccess?.(result);
      const confirmations = result?.contributors?.filter((item) => item.confirmed).length;
      const message = name === 'collaborationContribute' && Number.isInteger(confirmations)
        ? `Participation confirmed. ${confirmations} of 2 data owners confirmed.`
        : 'Saved. The request view is up to date.';
      setState({ busy: false, message, error: false });
      return result;
    } catch (error) {
      setState({ busy: false, message: error.message || String(error), error: true });
      return null;
    }
  }
  return { ...state, run };
}

export function RequestForm({ issue = false, proposal = null, actorId, onCreated, onDatasets }) {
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
  const [myDatasets, setMyDatasets] = useState([]);
  const [selfDatasetId, setSelfDatasetId] = useState('');
  const [selfVersion, setSelfVersion] = useState(null);
  const [selfField, setSelfField] = useState('');
  const [selfFilterField, setSelfFilterField] = useState('');
  const [search, setSearch] = useState('');
  const [showSearch, setShowSearch] = useState(false);
  const [showLocalData, setShowLocalData] = useState(false);
  const [suggestions, setSuggestions] = useState({ users: [], teams: [], graphUsers: [] });
  const action = useAction(onCreated);

  useEffect(() => {
    let active = true;
    let subscription;
    const load = () => invoke('collaborationMyDatasets').then((items) => {
      if (!active) return;
      const available = items.filter((item) => item.status === 'active');
      setMyDatasets(available);
      if (!available.length) setShowLocalData(true);
    }).catch(() => {});
    load();
    events.on('private-match-dataset-changed', load).then((value) => {
      if (active) subscription = value; else value.unsubscribe();
    }).catch(() => {});
    return () => { active = false; subscription?.unsubscribe(); };
  }, []);
  const ownPosition = actorId && personId(ownerA) === actorId ? 0 : actorId && personId(ownerB) === actorId ? 1 : -1;
  const selfDataset = myDatasets.find((item) => item.id === selfDatasetId);
  const selfRegisteredVersion = selfDataset?.versions.find((item) => item.version === selfVersion);
  const requiredFilter = proposal?.templateId === 'supplier-employee-conflict-v1' && ownPosition >= 0
    ? ownPosition === 0
      ? { field: 'supplier_reference', operator: 'equals', value: proposal.subject?.reference }
      : { field: 'status', operator: 'equals', value: 'active' }
    : null;
  const selfFilter = requiredFilter && selfRegisteredVersion
    ? { ...requiredFilter, field: selfRegisteredVersion.type === 'generic_csv'
      ? ownPosition === 0 ? selfRegisteredVersion.referenceField : selfFilterField
      : requiredFilter.field } : null;
  const selfIncomplete = ownPosition >= 0 && selfDatasetId &&
    (!selfRegisteredVersion || !selfField || (requiredFilter && !selfFilter?.field));
  async function findUsers() {
    try { setSuggestions(await invoke('collaborationSuggestions', { query: search })); }
    catch { setSuggestions({ users: [], teams: [], graphUsers: [] }); }
  }
  async function create() {
    const input = { workflowVersion: 2, title, purpose, summary, operation,
      permittedOutput: operation === 'overlap' ? 'indicator' : operation === 'cardinality' ? 'count' : 'client_references',
      ownerAccountIds: [personId(ownerA), personId(ownerB)],
      reviewerAccountIds: personIds(reviewers), recipientAccountIds: personIds(recipients),
      requirements: [{ concept: conceptA }, { concept: conceptB }],
      restrictions: restrictions.trim() ? [restrictions.trim()] : [],
      ...(ownPosition >= 0 && selfRegisteredVersion && selfField && (!requiredFilter || selfFilter?.field) ? { selfSelection: {
        datasetId: selfDatasetId, version: selfVersion, comparisonField: selfField,
        normalization: selfRegisteredVersion.normalization || 'identifier-v1', recordFilter: selfFilter,
      } } : {}) };
    return action.run(issue ? 'collaborationCreateFromIssue' : 'collaborationCreate',
      { input, useRecommendation: Boolean(proposal) });
  }
  return <Stack space="space.200">
    <Heading size="small">{proposal ? 'Create from verification proposal' : issue ? 'Start confidential collaboration' : 'Create standalone request'}</Heading>
    <Text>Each data owner chooses a dataset and confirms participation once. One owner must be an authorized result recipient so computation can run in their browser.</Text>
    <Text>Title</Text><Textfield value={title} onChange={(event) => setTitle(event.target.value)} />
    <Text>Business purpose</Text><TextArea value={purpose} onChange={(event) => setPurpose(event.target.value)} />
    <Text>Collaboration summary shared with invitees (do not include restricted issue details)</Text>
    <TextArea value={summary} onChange={(event) => setSummary(event.target.value)} />
    <Text>Operation</Text><Select options={[{ label: 'Overlap: yes/no', value: 'overlap' },
      { label: 'Intersection count', value: 'cardinality' },
      { label: 'Computing owner’s matched record references', value: 'matched_references' }]}
      value={{ label: operation === 'overlap' ? 'Overlap: yes/no' : operation === 'cardinality' ? 'Intersection count' : 'Matched references', value: operation }}
      onChange={(option) => setOperation(valueOf(option))} />
    <Text>First data owner</Text><UserPicker onChange={setOwnerA} />
    <Text>First comparison requirement</Text><Textfield value={conceptA} onChange={(event) => setConceptA(event.target.value)} />
    <Text>Second data owner</Text><UserPicker onChange={setOwnerB} />
    <Text>Second comparison requirement</Text><Textfield value={conceptB} onChange={(event) => setConceptB(event.target.value)} />
    <Text>Optional reviewers</Text><UserPicker isMulti onChange={setReviewers} />
    <Text>Authorized result recipients</Text><UserPicker isMulti onChange={setRecipients} />
    <Text>Additional disclosure restriction</Text><Textfield value={restrictions} onChange={(event) => setRestrictions(event.target.value)} />
    {ownPosition >= 0 && <Stack space="space.100">
      <Heading size="small">Your participation</Heading>
      <Text>Select your dataset now to confirm participation when this request is created.</Text>
      <Select options={[{ label: 'Choose later', value: '' }, ...myDatasets.map((item) => ({ label: item.name, value: item.id }))]}
        onChange={(option) => { setSelfDatasetId(valueOf(option)); setSelfVersion(null); setSelfField(''); }} />
      {selfDataset && <Select options={selfDataset.versions.map((item) => ({ label: `Version ${item.version}`, value: item.version }))}
        onChange={(option) => { setSelfVersion(valueOf(option)); setSelfField(''); }} />}
      {selfRegisteredVersion && <Select options={options(selfRegisteredVersion.comparisonFields)}
        onChange={(option) => setSelfField(valueOf(option))} />}
      {selfRegisteredVersion?.type === 'generic_csv' && ownPosition === 1 && requiredFilter && <>
        <Text>Field marking active records</Text>
        <Select options={options(selfRegisteredVersion.availableFields)}
          onChange={(option) => setSelfFilterField(valueOf(option))} />
      </>}
      <Button onClick={() => setShowLocalData((value) => !value)}>
        {showLocalData ? 'Hide local datasets' : 'Register or restore a dataset here'}</Button>
      {showLocalData && <Frame resource="dataset-manager" />}
      <Button onClick={() => invoke('collaborationMyDatasets').then((items) =>
        setMyDatasets(items.filter((item) => item.status === 'active')))}>
        Refresh dataset choices</Button>
    </Stack>}
    <Button onClick={() => setShowSearch(!showSearch)}>{showSearch ? 'Hide people search' : 'Need help finding a participant?'}</Button>
    {showSearch && <Stack space="space.100">
      <Text>Search the directory, then select the person in the pickers above.</Text>
      <Inline space="space.100"><Textfield value={search} onChange={(event) => setSearch(event.target.value)} />
        <Button onClick={findUsers}>Search users</Button></Inline>
      {suggestions.users.map((user) => <Text key={user.accountId}>{user.displayName}</Text>)}
    </Stack>}
    <Text>The computing owner learns the exact intersection count and responding set size. For matched references, they also learn their own matching rows. The responding owner learns the computing set size. Named recipients receive only the selected output.</Text>
    {selfIncomplete && <Text>Complete your dataset selection or clear it before creating the request.</Text>}
    <Button appearance="primary" isDisabled={action.busy || selfIncomplete} onClick={create}>Create request</Button>
    {action.busy && <Spinner />}
    <Notice message={action.message} error={action.error} />
  </Stack>;
}

function labelFor(record, id) {
  return record.participantProfiles?.[id] || id;
}

function Contribution({ record, actorId, onChanged }) {
  const owner = record.contributors.find((item) => item.accountId === actorId);
  const [showPicker, setShowPicker] = useState(false);
  const [datasets, setDatasets] = useState([]);
  const [datasetId, setDatasetId] = useState('');
  const [versionNumber, setVersionNumber] = useState(null);
  const [field, setField] = useState('');
  const [filterField, setFilterField] = useState('');
  const [filterValue, setFilterValue] = useState('');
  const [showLocalData, setShowLocalData] = useState(false);
  const action = useAction(onChanged);
  useEffect(() => {
    if (!owner) return undefined;
    let active = true;
    let subscription;
    const load = () => invoke('collaborationMyDatasets').then((items) => {
      if (!active) return;
      const available = items.filter((item) => item.status === 'active');
      setDatasets(available);
      if (!available.length) setShowLocalData(true);
    }).catch(() => { if (active) setDatasets([]); });
    load();
    events.on('private-match-dataset-changed', load).then((value) => {
      if (active) subscription = value; else value.unsubscribe();
    }).catch(() => {});
    return () => { active = false; subscription?.unsubscribe(); };
  }, [owner?.accountId]);
  if (!owner || (owner.confirmed ?? Boolean(owner.approval)) ||
      !['awaiting_contributions', 'awaiting_approvals'].includes(record.status)) return null;
  if (record.workflowVersion === 2 && owner.contribution && !showPicker) {
    const prior = owner.contribution;
    return <Stack space="space.100">
      <Heading size="small">Confirm revised scope</Heading>
      <Text>Your selected dataset version {prior.version} and comparison field {prior.comparisonField} are still linked.</Text>
      <Button appearance="primary" isDisabled={action.busy} onClick={() => action.run('collaborationContribute', {
        id: record.id, expectedChangeNumber: record.changeNumber,
        selection: { datasetId: prior.datasetId, version: prior.version,
          comparisonField: prior.comparisonField, normalization: prior.normalization,
          recordFilter: prior.recordFilter },
      })}>Confirm & Participate</Button>
      <Button onClick={() => setShowPicker(true)}>Choose a different dataset</Button>
      <Notice message={action.message} error={action.error} />
    </Stack>;
  }
  const dataset = datasets.find((item) => item.id === datasetId);
  const version = dataset?.versions.find((item) => item.version === versionNumber);
  const requiredFilter = owner.requirement.requiredFilter;
  const genericTemplate = Boolean(requiredFilter && version?.type === 'generic_csv');
  const supplierOwner = record.contributors[0].accountId === actorId;
  const templateField = genericTemplate ? (supplierOwner ? version.referenceField : filterField) : requiredFilter?.field;
  const selectedFilter = requiredFilter ? { field: templateField, operator: 'equals', value: requiredFilter.value }
    : (filterField ? { field: filterField, operator: 'equals', value: filterValue } : null);
  return <Stack space="space.150">
    <Heading size="small">Confirm your participation</Heading>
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
      })}>{record.workflowVersion === 2 ? 'Confirm & Participate' : 'Confirm contribution'}</Button></>}
    <Button onClick={() => setShowLocalData((value) => !value)}>
      {showLocalData ? 'Hide local datasets' : 'Register or restore a dataset here'}</Button>
    {showLocalData && <Frame resource="dataset-manager" />}
    <Button onClick={() => invoke('collaborationMyDatasets').then((items) =>
      setDatasets(items.filter((item) => item.status === 'active')))}>
      Refresh dataset choices</Button>
    <Text>This confirms your exact dataset version, comparison field, request scope and protocol disclosure. The browser verifies your local snapshot before computation.</Text>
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
    <Text>Operation</Text><Select options={[{ label: 'Overlap', value: 'overlap' }, { label: 'Intersection count', value: 'cardinality' },
      { label: 'Computing owner’s matched record references', value: 'matched_references' }]}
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
      input: { title, purpose, summary, operation, permittedOutput: operation === 'overlap' ? 'indicator' : operation === 'cardinality' ? 'count' : 'client_references',
        requirements: [{ concept: conceptA }, { concept: conceptB }],
        restrictions: restrictions.split(';').map((item) => item.trim()).filter(Boolean),
        ...(record.status === 'draft' && (ownerA || ownerB) ? { ownerAccountIds: [personId(ownerA) || record.contributors[0].accountId,
          personId(ownerB) || record.contributors[1].accountId] } : {}),
        ...(reviewers !== null ? { reviewerAccountIds: personIds(reviewers) } : {}),
        ...(recipients !== null ? { recipientAccountIds: personIds(recipients) } : {}) },
    })}>Save changes</Button>
    <Notice message={action.message} error={action.error} />
  </Stack>;
}

// The same compact detail view is used wherever a request is opened. Expanded
// scope and activity are available on demand, rather than repeated in lists.
export function RequestDetails({ record, actorId, onChanged, onDatasets, compact = false }) {
  const [local, setLocal] = useState({});
  const model = requestModel(record, actorId, local);
  const [showScope, setShowScope] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [showControls, setShowControls] = useState(false);
  const [showRevise, setShowRevise] = useState(false);
  const [showLocalData, setShowLocalData] = useState(record.status === 'authorized' &&
    record.contributors.some((item) => item.accountId === actorId));
  useEffect(() => {
    let active = true;
    let subscription;
    events.on('private-match-local-state', (value) => {
      if (active && value?.id === record.id) setLocal({ vaultUnlocked: value.vaultUnlocked,
        snapshotAvailable: value.snapshotAvailable });
    }).then((value) => { if (active) subscription = value; else value.unsubscribe(); }).catch(() => {});
    return () => { active = false; subscription?.unsubscribe(); };
  }, [record.id]);
  useEffect(() => {
    if (record.status === 'authorized' && record.contributors.some((item) => item.accountId === actorId))
      setShowLocalData(true);
  }, [record.status, record.id, actorId]);
  const action = useAction(onChanged);
  const owner = record.contributors.find((item) => item.accountId === actorId);
  const isInitiator = record.initiatorAccountId === actorId;
  const confirmedCount = record.contributors.filter((item) => item.confirmed ?? Boolean(item.approval)).length;
  const stage = model.completed ? 4 : record.status === 'authorized' ? 3
    : record.status === 'draft' ? 1 : 2;
  const stageLabel = ['Request created', 'Owners choose and confirm datasets',
    'Private verification runs in each browser', 'Authorized finding and review'][stage - 1];
  return <Stack space="space.200">
    <Surface><Stack space="space.150">
      <Inline shouldWrap alignBlock="center" space="space.100">
        <Heading size="small">{record.title}</Heading><Status record={record} model={model} />
      </Inline>
      <Text>{record.summary}</Text>
      <Inline shouldWrap alignBlock="center" space="space.100"><People record={record} />
        {model.origin && <Text>Linked work item: {model.origin}</Text>}</Inline>
      {!model.closed && <Text>Stage {stage} of 4 · {stageLabel}</Text>}
      {!model.closed && !model.completed && <Stack space="space.050">
        <Text>{confirmedCount} of {record.contributors.length} data owners confirmed</Text>
        <ProgressBar value={confirmedCount / Math.max(1, record.contributors.length)}
          ariaLabel={`${confirmedCount} of ${record.contributors.length} data owners confirmed`} />
      </Stack>}
      {model.next.pending && <SectionMessage appearance="information" title="Your next step">
        <Text>{model.next.label}</Text></SectionMessage>}
    </Stack></Surface>
    {model.next.kind === 'wait' && !model.closed && !model.completed &&
      <SectionMessage appearance="information"><Text>{model.next.label}.
        {record.status === 'authorized' && owner
          ? ' Keep this request open with your local vault unlocked so your browser can respond when needed.'
          : ' No action is needed from you now.'}</Text></SectionMessage>}
    {['awaiting_contributions', 'awaiting_approvals'].includes(record.status) && <Surface><Stack space="space.100">
      <Heading size="small">Participation</Heading>
      {record.contributors.map((item) => <Inline key={item.accountId} shouldWrap alignBlock="center" space="space.100">
        <Text>{labelFor(record, item.accountId)}</Text>
        <Lozenge appearance={(item.confirmed ?? Boolean(item.approval)) ? 'success' : 'warning'}>
          {(item.confirmed ?? Boolean(item.approval)) ? 'Confirmed' : 'Waiting'}</Lozenge>
      </Inline>)}
    </Stack></Surface>}
    {model.completed && <FindingPanel record={record} actorId={actorId} onChanged={onChanged} />}
    {!model.completed && !model.closed && record.status === 'authorized' &&
      <Text>Each owner’s browser continues its private step when the local vault is unlocked.</Text>}
    <Inline><Button appearance="subtle" onClick={() => setShowScope(!showScope)}>
      {showScope ? 'Hide scope and policies' : 'Review scope and policies'}</Button></Inline>
    {showScope && <Stack space="space.100">
      <Text>Purpose: {record.purpose}</Text>
      <Text>Result: {record.operation === 'overlap' ? 'Overlap indicator' : record.operation === 'cardinality'
        ? 'Intersection count' : 'Computing owner’s matched record references'}</Text>
      <Text>Recipients: {record.recipientAccountIds.map((id) => labelFor(record, id)).join(', ')}</Text>
      {record.contributors.map((item) => <Text key={item.accountId}>{labelFor(record, item.accountId)}: {item.requirement.concept}
        {item.contribution ? ` · version ${item.contribution.version} · ${item.contribution.comparisonField}` : ' · dataset pending'}</Text>)}
      {record.protocol && <Text>Protocol disclosure: {record.protocol.disclosure}</Text>}
      {record.disclosure.restrictions.map((item, index) => <Text key={index}>{item}</Text>)}
      {record.policies.map((policy) => <Link key={policy.url} href={policy.url}>{policy.title}</Link>)}
    </Stack>}
    {record.status === 'draft' && isInitiator && <Button appearance="primary" isDisabled={action.busy}
      onClick={() => action.run('collaborationInvite', { id: record.id, expectedChangeNumber: record.changeNumber })}>Share request</Button>}
    {owner && !model.completed && !model.closed && record.status !== 'draft' &&
      !(owner.confirmed ?? Boolean(owner.approval)) &&
      (record.workflowVersion === 2 || !owner.contribution) &&
      <Contribution key={`${record.id}-${record.revision}`} record={record} actorId={actorId}
        onChanged={onChanged} />}
    {owner && !model.completed && !model.closed && record.status === 'authorized' && <>
      <Button appearance={model.next.kind === 'compute' ? 'primary' : 'default'}
        onClick={() => setShowLocalData((value) => !value)}>
        {showLocalData ? 'Hide local data' : 'Open local data and continue verification'}</Button>
      {showLocalData && <Frame resource="dataset-manager" />}
    </>}
    {record.workflowVersion !== 2 && owner && record.status === 'awaiting_approvals' &&
      !(owner.confirmed ?? Boolean(owner.approval)) &&
      <Button appearance="primary" isDisabled={action.busy} onClick={() => action.run('collaborationApprove', {
        id: record.id, expectedChangeNumber: record.changeNumber, expectedRevision: record.revision,
        expectedDigest: record.scopeDigest })}>Approve this scope</Button>}
    {owner && !model.completed && !model.closed && !(owner.confirmed ?? Boolean(owner.approval)) && record.status !== 'draft' &&
      <Button appearance="danger" isDisabled={action.busy} onClick={() => action.run('collaborationReject',
        { id: record.id, expectedChangeNumber: record.changeNumber })}>Decline participation</Button>}
    {isInitiator && !model.completed && !model.closed && <>
      <Button onClick={() => setShowControls(!showControls)}>{showControls ? 'Hide controls' : 'Request controls'}</Button>
      {showControls && <Stack space="space.100">
        <Text>Changing the scope requires fresh consent from both owners.</Text>
        <Button onClick={() => setShowRevise(!showRevise)}>{showRevise ? 'Hide scope editor' : 'Revise request'}</Button>
        {showRevise && <Revise key={`${record.id}-${record.revision}`} record={record} onChanged={onChanged} />}
        <Button appearance="danger" isDisabled={action.busy} onClick={() => action.run('collaborationCancel',
          { id: record.id, expectedChangeNumber: record.changeNumber })}>Cancel request</Button>
      </Stack>}
    </>}
    <Inline><Button appearance="subtle" onClick={() => setShowHistory(!showHistory)}>
      {showHistory ? 'Hide activity' : 'Show activity'}</Button></Inline>
    {showHistory && record.activity.map((item, index) => <Text key={index}>
      {displayDate(item.at)} · {labelFor(record, item.actorAccountId)} · {item.type.replaceAll('_', ' ')}</Text>)}
    <Notice message={action.message} error={action.error} />
  </Stack>;
}

export function RequestsView({ records, actorId, onChanged, onDatasets, focusId, focusToken = 0,
  createSignal = 0, onPrepare }) {
  const [creating, setCreating] = useState(false);
  const [selectedId, setSelectedId] = useState(null);
  const [filter, setFilter] = useState('all');
  const [search, setSearch] = useState('');
  const filterOptions = [{ label: 'All requests', value: 'all' }, { label: 'Active', value: 'active' },
    { label: 'Completed', value: 'completed' }, { label: 'Created by me', value: 'created' },
    { label: 'Shared with me', value: 'received' }];
  useEffect(() => {
    if (focusId) { setCreating(false); setSelectedId(focusId); }
  }, [focusId, focusToken]);
  useEffect(() => {
    if (createSignal) { setSelectedId(null); setCreating(true); }
  }, [createSignal]);
  const visible = records.filter((record) => (filter === 'all' ||
    (filter === 'created' && record.initiatorAccountId === actorId) ||
    (filter === 'received' && record.initiatorAccountId !== actorId) ||
    (filter === 'completed' && requestModel(record, actorId).completed) ||
    (filter === 'active' && !requestModel(record, actorId).completed && !requestModel(record, actorId).closed)) &&
    `${record.title} ${record.summary} ${record.originIssueKey || ''} ${record.contributors.map((item) =>
      record.participantProfiles?.[item.accountId] || '').join(' ')}`.toLowerCase().includes(search.trim().toLowerCase()));
  const selected = useRequestDetail(selectedId);
  useEffect(() => {
    const summary = records.find((item) => item.id === selectedId);
    if (summary && selected.data && summary.changeNumber > selected.data.changeNumber) selected.reload();
  }, [records, selectedId, selected.data?.changeNumber, selected.reload]);
  async function changed(record) { await Promise.all([selected.reload(record), onChanged?.()]); }
  return <Stack space="space.200">
    <SectionTitle title={selectedId ? 'Request details' : 'Verification requests'} action={selectedId
      ? <Button onClick={() => setSelectedId(null)}>All requests</Button>
      : <Inline shouldWrap space="space.100">
        <Button appearance="subtle" onClick={onPrepare}>Help prepare</Button>
        <Button appearance="primary" onClick={() => setCreating(!creating)}>
          {creating ? 'Close form' : 'Create verification'}</Button>
      </Inline>} />
    {creating && <RequestForm actorId={actorId} onDatasets={onDatasets}
      onCreated={(record) => { setCreating(false); setSelectedId(record.id); onChanged(); }} />}
    {!selectedId && <>
    <Inline shouldWrap space="space.150" alignBlock="center">
      <Box xcss={{ width: '320px', maxWidth: '100%' }}><Textfield value={search} onChange={(event) => setSearch(event.target.value)}
        placeholder="Search requests or participants" aria-label="Search verification requests" /></Box>
      <Box xcss={{ width: '220px', maxWidth: '100%' }}><Select options={filterOptions}
        value={filterOptions.find((option) => option.value === filter)}
        onChange={(option) => setFilter(valueOf(option))} /></Box>
      <Text>{visible.length} shown</Text>
    </Inline>
    {visible.length === 0 && <Surface><Text>{records.length
      ? 'No requests match this search and filter.' : 'No requests yet. Create one to begin a confidential verification.'}</Text></Surface>}
    {visible.length > 0 && <DynamicTable rowsPerPage={10} head={{ cells: [{ key: 'title', content: 'Request', isSortable: true },
      { key: 'status', content: 'Status' }, { key: 'owners', content: 'Data owners' },
      { key: 'updated', content: 'Updated', isSortable: true }] }}
      rows={visible.map((record) => { const model = requestModel(record, actorId);
        return { key: record.id, cells: [
          { key: record.title, content: <Stack space="space.050"><Button onClick={() => {
            setCreating(false); setSelectedId(record.id);
          }}>
            {record.title}</Button>{record.originIssueKey && <Text>{record.originIssueKey}</Text>}</Stack> },
          { key: model.status, content: <Status record={record} model={model} /> },
          { key: model.names.join(', '), content: <People record={record} /> },
          { key: model.updatedAt, content: displayDate(model.updatedAt) },
        ] }; })} />}
    </>}
    {selectedId && <Stack space="space.150">
      {selected.loading && <Spinner />}
      {selected.error && <SectionMessage appearance="error"><Text>{selected.error}</Text>
        <Button onClick={() => selected.reload()}>Retry</Button></SectionMessage>}
      {selected.data && <RequestDetails key={selected.data.id}
        record={selected.data} actorId={actorId} onChanged={changed} onDatasets={onDatasets} />}
    </Stack>}
  </Stack>;
}

export function ApprovalsView({ records, actorId, onOpen }) {
  const pending = records.map((record) => ({ record, model: requestModel(record, actorId) }))
    .filter(({ model }) => model.decisionPending);
  return <Stack space="space.200">
    <Heading size="medium">Participation inbox</Heading>
    <Text>Review the scope, choose your dataset and confirm only when it is correct.</Text>
    {pending.length === 0 && <Surface><Text>You are up to date. No participation decisions are waiting for you.</Text></Surface>}
    {pending.map(({ record, model }) => <Surface key={record.id}><Stack space="space.100">
      <Inline shouldWrap alignBlock="center" space="space.100"><Heading size="small">{record.title}</Heading>
        <Lozenge appearance="warning">Action needed</Lozenge></Inline>
      <Text>{record.summary}</Text>
      <Inline shouldWrap alignBlock="center" space="space.100"><People record={record} />
        <Text>{model.action}</Text></Inline>
      <Button appearance="primary" onClick={() => onOpen(record.id)}>Review and participate</Button>
    </Stack></Surface>)}
  </Stack>;
}
