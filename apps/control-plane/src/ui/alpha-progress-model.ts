import {
  alphaRequestExpired,
  findSelectableModel,
  type AlphaRecord,
} from '@agentos/core';
import type {
  BacklogProjection,
  RunProjection,
  ControlPlaneService,
} from '../application/control-plane-service';

type Queue = {
  status: BacklogProjection['status'];
  pausedReason?: string;
  items: readonly Pick<
    BacklogProjection['items'][number],
    'status' | 'runId' | 'title' | 'ordinal'
  >[];
};
type Run = {
  status: RunProjection['status'];
  error?: RunProjection['error'];
  steps: readonly {
    status: string;
    stepKey: string;
    progress: readonly { message: string }[];
  }[];
};
export type AlphaProgressState = {
  retryRunId?: string;
  milestone?: string;
  journeys?: number;
  stage: number;
  title: string;
  detail: string;
  active: boolean;
  attention: boolean;
  since: string;
  runId: string | undefined;
};

export function alphaProgress(
  record: Pick<AlphaRecord, 'status' | 'brief' | 'message' | 'updatedAt'> &
    Partial<
      Pick<
        AlphaRecord,
        | 'plan'
        | 'source'
        | 'plannerModelId'
        | 'answers'
        | 'replaces'
        | 'discovery'
      >
    >,
  queue?: Queue,
  run?: Run,
  now = Date.now(),
): AlphaProgressState {
  const agent =
    findSelectableModel(
      record.source?.modelId ?? record.plannerModelId ?? '',
    )?.label.split(' · ')[0] ?? 'Your agent';
  const item = queue?.items.find((t) => t.status !== 'succeeded');
  const runId = item?.runId ?? queue?.items.at(-1)?.runId;
  const milestoneId = item && record.plan?.tasks[item.ordinal - 1]?.milestoneId;
  const milestone = record.plan?.milestones.find((m) => m.id === milestoneId);
  const state = (
    stage: number,
    title: string,
    detail: string,
    mode: 'working' | 'attention' | 'idle' = 'working',
  ): AlphaProgressState => ({
    stage,
    title,
    detail,
    ...(milestone && record.plan && record.status === 'running'
      ? { milestone: milestone.title, journeys: record.plan.journeys.length }
      : {}),
    active: mode === 'working',
    attention: mode === 'attention',
    since: record.updatedAt,
    runId,
  });
  switch (record.status) {
    case 'drafting':
      return record.message
        ? state(0, 'No brief yet', record.message, 'attention')
        : alphaRequestExpired(record.updatedAt, now)
          ? state(
              0,
              'Drafting was interrupted',
              'Write the brief yourself, or draft again to send another request.',
              'attention',
            )
          : state(
              0,
              agent + ' is drafting your brief',
              'Reading committed documentation and code. You can leave this page and return.',
            );
    case 'discarded':
    case 'draft':
      return record.message
        ? state(
            0,
            'No proposal yet. Your conversation is saved.',
            record.message,
            'attention',
          )
        : state(
            0,
            record.replaces && !record.plannerModelId
              ? 'Change saved'
              : record.answers?.length
                ? 'Answer saved'
                : 'Brief saved',
            record.answers?.length
              ? 'Continue planning when you’re ready.'
              : 'Generate a proposal when you’re ready.',
            'idle',
          );
    case 'planning':
      return alphaRequestExpired(record.updatedAt, now)
        ? state(
            0,
            'Planning was interrupted',
            'Your conversation is saved. Retry only if you want to send another request.',
            'attention',
          )
        : state(
            0,
            agent +
              (record.plan
                ? ' is revising the proposal'
                : ' is preparing a proposal'),
            record.source === null
              ? 'Reviewing the brief and project decisions.'
              : 'Reviewing the brief and project files.',
          );
    case 'question':
      return state(
        0,
        agent + ' has a question',
        'Answer it to continue planning.',
        'attention',
      );
    case 'proposal':
      return state(
        record.source === null ? 0 : 1,
        'Proposal ready',
        record.source === null
          ? 'Review the proposed scope and tasks.'
          : 'Review the scope and approve it to start work.',
        'attention',
      );
    case 'activating':
    case 'authorized':
      return state(1, 'Plan approved', 'Preparing the task queue.');
    case 'paused':
      if (
        queue?.status === 'paused' &&
        queue.pausedReason === 'item_run_failed' &&
        item?.ordinal === 1 &&
        item.status === 'failed' &&
        item.runId &&
        run?.status === 'failed' &&
        !record.discovery &&
        queue.items.every(
          (t) => t.ordinal === 1 || (t.status === 'pending' && !t.runId),
        )
      )
        return {
          ...state(
            2,
            'Build stopped on the first task',
            run.error?.message ??
              'The first task failed before anything was delivered.',
            'attention',
          ),
          retryRunId: item.runId,
        };
      return state(
        2,
        'Delivery paused',
        record.message ?? 'Review the remaining tasks.',
        'attention',
      );
    case 'verifying':
      return state(
        3,
        'Checking the finished build',
        'Running the baseline and checking the planned journeys.',
      );
    case 'failed':
      return state(
        3,
        'Checks need attention',
        record.message ?? 'Review the results before retrying.',
        'attention',
      );
    case 'manual':
      return state(
        3,
        'Your test is needed',
        'Try the remaining journeys and record the results.',
        'attention',
      );
    case 'ready':
      return state(
        4,
        'Ready for review',
        'Check the result and accept it or request changes.',
        'attention',
      );
    case 'accepted':
      return state(4, 'Alpha accepted', 'Review complete.', 'idle');
    case 'running':
      break;
  }
  if (
    queue?.status === 'paused' ||
    item?.status === 'failed' ||
    run?.status === 'failed' ||
    run?.status === 'cancelled'
  )
    return state(
      2,
      'Work stopped',
      'Review the task before continuing.',
      'attention',
    );
  if (!queue)
    return state(
      2,
      'Starting the first task',
      'Waiting for the approved queue.',
    );
  if (
    !item ||
    queue.status === 'completed' ||
    (run?.status === 'succeeded' && item.ordinal === queue.items.length)
  )
    return state(
      3,
      'Waiting for final checks',
      'All tasks finished. The next check will verify the build.',
    );
  const task = `Task ${item.ordinal} of ${queue.items.length} · ${item.title}`;
  if (run?.status === 'succeeded')
    return state(2, 'Waiting for the next task', task + ' · Completed');
  if (run?.status === 'waiting')
    return state(2, 'Run needs a response', task, 'attention');
  if (!run) return state(2, 'Starting task ' + item.ordinal, task);
  const step =
    run.steps.find((s) => s.status === 'running') ?? run.steps.at(-1);
  if (run.status === 'pending' || !step)
    return state(2, 'Preparing the workspace', task);
  const note = step.progress.at(-1)?.message;
  const detail = note ? task + ' · ' + note : task;
  if (step.status === 'succeeded')
    return state(2, 'Finishing the task', detail);
  if (step.stepKey.startsWith('verification'))
    return state(2, 'Running task checks', detail);
  if (step.stepKey.startsWith('review'))
    return state(2, 'Reviewing changes', detail);
  return state(2, agent + ' is building', detail);
}

// A busy project can have a run outside the page's recent window. Resolve the
// exact queue item rather than substituting a newer unrelated run.
export async function projectProgress(
  service: ControlPlaneService,
  record: AlphaRecord,
  queues: readonly BacklogProjection[],
  runs: readonly RunProjection[],
) {
  const queue = queues.find(
    (q) => q.id === record.backlogId && q.projectId === record.projectId,
  );
  const id = queue?.items.find((t) => t.status !== 'succeeded')?.runId;
  const run =
    (record.status === 'running' || record.status === 'paused') && id
      ? (runs.find((r) => r.id === id) ?? (await service.getRun(id)))
      : undefined;
  return alphaProgress(record, queue, run);
}
