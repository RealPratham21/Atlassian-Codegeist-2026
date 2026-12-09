import React from 'react';
import { Button, EmptyState, SectionMessage, Spinner, Stack, Text } from '@forge/react';

export function LoadingView() {
  return <Stack space="space.100"><Spinner /><Text>Loading your workspace…</Text></Stack>;
}

export function ErrorView({ message, onRetry }) {
  return <Stack space="space.200">
    <SectionMessage appearance="error" title="Unable to load this view"><Text>{message}</Text></SectionMessage>
    <Button onClick={onRetry}>Try again</Button>
  </Stack>;
}

export function FutureSection({ title, description }) {
  return <EmptyState header={title} description={description} headingLevel={3} />;
}
