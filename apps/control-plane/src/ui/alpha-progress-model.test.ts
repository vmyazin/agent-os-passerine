import { it, expect } from 'vitest';
import { alphaProgress } from './alpha-progress-model';
const updatedAt = '2026-12-22T19:35:00.000Z';
const record = {
  status: 'running' as const,
  updatedAt,
  message: null,
  brief: 'Book',
  plannerModelId: 'codex/chatgpt',
};
const item = {
  ordinal: 1,
  title: 'Build the recipe book',
  status: 'running' as const,
  runId: 'one',
};
const queue = { status: 'active' as const, items: [item] };
it('distinguishes approval, dispatch, work and waiting for checks', () => {
  expect(alphaProgress(record)).toMatchObject({
    title: 'Starting the first task',
    active: true,
  });
  expect(
    alphaProgress(record, queue, { status: 'pending', steps: [] }),
  ).toMatchObject({ title: 'Preparing the workspace', runId: 'one' });
  const working = alphaProgress(record, queue, {
    status: 'running',
    steps: [
      {
        stepKey: 'implementation',
        status: 'running',
        progress: [{ message: 'Waiting on response' }],
      },
    ],
  });
  expect(working).toMatchObject({
    title: 'Codex is building',
    active: true,
    runId: 'one',
  });
  expect(working.detail).toContain(item.title);
  expect(working.detail).toContain('Waiting on response');
  expect(
    alphaProgress(record, queue, { status: 'succeeded', steps: [] }),
  ).toMatchObject({ title: 'Waiting for final checks' });
  expect(alphaProgress({ ...record, status: 'verifying' })).toMatchObject({
    stage: 3,
    active: true,
  });
});
it('never masks a request for input or failed execution as active work', () => {
  for (const status of ['failed', 'cancelled', 'waiting'] as const)
    expect(alphaProgress(record, queue, { status, steps: [] })).toMatchObject({
      active: false,
      attention: true,
    });
  for (const status of [
    'question',
    'proposal',
    'failed',
    'manual',
    'paused',
    'ready',
  ] as const)
    expect(alphaProgress({ ...record, status })).toMatchObject({
      active: false,
      attention: true,
    });
});
it('shows a saved brief before a queue exists and never retries planning itself', () => {
  expect(alphaProgress({ ...record, status: 'draft' })).toMatchObject({
    title: 'Brief saved',
    active: false,
  });
  expect(
    alphaProgress(
      { ...record, status: 'planning' },
      undefined,
      undefined,
      Date.parse(updatedAt) + 500,
    ),
  ).toMatchObject({ active: true });
  expect(
    alphaProgress(
      { ...record, status: 'planning' },
      undefined,
      undefined,
      Date.parse(updatedAt) + 151000,
    ),
  ).toMatchObject({ attention: true, active: false });
});

it('reports a repository draft as working, interrupted or refused', () => {
  const drafting = {
    ...record,
    status: 'drafting' as const,
    brief: '',
    source: null,
    plannerModelId: 'claude-code/subscription',
  };
  const at = (elapsed: number, message: string | null = null) =>
    alphaProgress(
      { ...drafting, message },
      undefined,
      undefined,
      Date.parse(updatedAt) + elapsed,
    );
  expect(at(500)).toMatchObject({
    title: 'Claude Code is drafting your brief',
    active: true,
  });
  expect(at(151000)).toMatchObject({
    title: 'Drafting was interrupted',
    active: false,
    attention: true,
  });
  expect(at(500, 'Usage limit reached.')).toMatchObject({
    title: 'No brief yet',
    detail: 'Usage limit reached.',
    active: false,
  });
});

it('keeps the original planning agent and describes brief-only requests accurately', () => {
  const brief = {
    ...record,
    source: null,
    plannerModelId: 'claude-code/subscription',
  };
  expect(alphaProgress({ ...brief, status: 'question' }).title).toBe(
    'Claude Code has a question',
  );
  expect(
    alphaProgress(
      { ...brief, status: 'planning' },
      undefined,
      undefined,
      Date.parse(updatedAt),
    ),
  ).toMatchObject({
    title: 'Claude Code is preparing a proposal',
    detail: 'Reviewing the brief and project decisions.',
  });
  expect(alphaProgress({ ...brief, status: 'proposal' }).detail).not.toContain(
    'approve',
  );
});

it('confirms the conversation is saved while giving the specific reason planning stopped', () => {
  const message = 'Codex did not finish in time.';
  expect(alphaProgress({ ...record, status: 'draft', message })).toMatchObject({
    title: 'No proposal yet. Your conversation is saved.',
    detail: message,
    attention: true,
    active: false,
  });
});

it('shows the failed first task on the project and preserves discovery review', () => {
  const failure = { ...record, status: 'paused' as const };
  const stopped = {
    status: 'paused' as const,
    pausedReason: 'item_run_failed',
    items: [{ ...item, status: 'failed' as const }],
  };
  const run = {
    status: 'failed' as const,
    steps: [],
    error: { message: 'Codex could not read workspace instructions.' },
  };
  expect(alphaProgress(failure, stopped, run)).toMatchObject({
    retryRunId: 'one',
    detail: run.error.message,
    active: false,
  });
  expect(
    alphaProgress(
      {
        ...failure,
        discovery: { reason: 'New scope', suggestion: 'Change scope' },
      },
      stopped,
      run,
    ).retryRunId,
  ).toBeUndefined();
});
