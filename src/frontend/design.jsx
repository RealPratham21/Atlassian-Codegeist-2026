import React from 'react';
import { Box, Heading, Inline, Lozenge, Stack, Text, User, UserGroup } from '@forge/react';

// UI Kit design tokens adapt to Jira's light and dark themes. These small
// primitives keep the dashboard, inbox and detail surfaces visually aligned
// without introducing custom HTML or a second styling system.
const cardStyle = {
  backgroundColor: 'elevation.surface.raised', borderColor: 'color.border',
  borderStyle: 'solid', borderWidth: 'border.width', borderRadius: 'radius.medium',
};

export function Surface({ children }) {
  // Fill the containing column so short empty states and findings do not
  // collapse into narrow cards beside unused workspace space.
  return <Box padding="space.200" xcss={{ ...cardStyle, width: '100%' }}>{children}</Box>;
}

export function StatTile({ label, value, detail }) {
  return <Box padding="space.200" xcss={{ ...cardStyle, minWidth: '170px', flexGrow: 1 }}>
    <Stack space="space.050">
      <Text>{label}</Text>
      <Heading size="large">{value}</Heading>
      {detail && <Text>{detail}</Text>}
    </Stack>
  </Box>;
}

export function SectionTitle({ title, action }) {
  return <Inline grow="fill" spread="space-between" alignBlock="center" shouldWrap space="space.100">
    <Heading size="small">{title}</Heading>{action}
  </Inline>;
}

export function Status({ record, model }) {
  const appearance = model.completed ? 'success'
    : model.closed ? 'default'
      : model.pending ? 'warning'
        : record.status === 'authorized' ? 'inprogress' : 'new';
  return <Lozenge appearance={appearance}>{model.status}</Lozenge>;
}

export function People({ record }) {
  const ids = record.contributors.map((item) => item.accountId).filter(Boolean);
  return ids.length ? <UserGroup>{ids.map((id) => <User key={id} accountId={id} />)}</UserGroup>
    : <Text>No owners selected</Text>;
}
