import {
  persistenceId,
  type DomainRepository,
  type ProjectId,
} from '@agentos/core';
import {
  alphaChange,
  alphaConflict,
  alphaRevision,
  emptyAlpha,
} from './alpha-plans';

export function reviseAlpha(
  repo: DomainRepository,
  id: ProjectId,
  input: { key: string; revision: number; reason: string },
) {
  return alphaChange(repo, id, 'revise', input, async (current) => {
    if (
      !current ||
      !['failed', 'ready', 'accepted', 'manual', 'paused'].includes(
        current.status,
      ) ||
      !current.approvedId ||
      !current.backlogId
    )
      alphaConflict('Pause and withdraw approval before proposing a change.');
    const key = persistenceId('backlog', current.backlogId);
    const items = await repo.listBacklogItems(key, { limit: 100 });
    if (items.some((i) => i.status === 'running'))
      alphaConflict(
        'Wait for the active attempt to settle before revising the plan.',
      );
    return {
      ...emptyAlpha(current.brief),
      briefOrigin: current.briefOrigin,
      replaces: current.id,
      reason: input.reason,
      answers: current.answers,
      calls: current.calls,
    };
  });
}

export function declineAlpha(
  repo: DomainRepository,
  id: ProjectId,
  input: { key: string; revision: number },
) {
  return alphaChange(repo, id, 'decline', input, async (current) => {
    if (
      !current?.replaces ||
      !['proposal', 'draft', 'question'].includes(current.status)
    )
      alphaConflict('No change is awaiting your decision.');
    const original = await alphaRevision(repo, id, current.replaces);
    return {
      ...original,
      calls: current.calls,
      usage: current.usage,
      status: 'paused',
      message:
        'Scope change declined. Completed work and the original plan are preserved. No further work is authorized.',
    };
  });
}

export function freshAlpha(
  repo: DomainRepository,
  id: ProjectId,
  input: { key: string; revision: number; brief: string },
) {
  return alphaChange(repo, id, 'fresh', input, async (current) => {
    if (
      !current ||
      !(
        ['paused', 'failed', 'accepted', 'ready', 'manual'].includes(
          current.status,
        ) ||
        (current.replaces &&
          ['draft', 'question', 'proposal'].includes(current.status))
      )
    )
      alphaConflict('Stop the current delivery before starting a fresh brief.');
    const prior = current.backlogId
      ? current
      : current.replaces
        ? await alphaRevision(repo, id, current.replaces)
        : null;
    if (prior?.backlogId) {
      const key = persistenceId('backlog', prior.backlogId);
      const queue = await repo.getBacklog(key);
      if (
        queue?.status === 'active' ||
        (await repo.listBacklogItems(key, { limit: 100 })).some(
          (item) => item.status === 'running',
        )
      )
        alphaConflict('Wait for the previous delivery to stop.');
    }
    return emptyAlpha(input.brief.trim());
  });
}

// A failed first task has no delivery to carry forward. Preserve its history
// and spent attempt, but never reuse the old approval or execution source.
export function reopenAlpha(
  repo: DomainRepository,
  id: ProjectId,
  input: { key: string; revision: number; runId: string },
) {
  return alphaChange(repo, id, 'reopen', input, async (current, nextId) => {
    if (
      current?.status !== 'paused' ||
      current.discovery ||
      !current.plan ||
      !current.approvedId ||
      !current.backlogId ||
      !current.source
    )
      alphaConflict('Review the stopped delivery before trying again.');
    const key = persistenceId('backlog', current.backlogId);
    const [queue, items, run] = await Promise.all([
      repo.getBacklog(key),
      repo.listBacklogItems(key, { limit: 100 }),
      repo.getRun(persistenceId('run', input.runId)),
    ]);
    if (
      queue?.projectId !== id ||
      queue.status !== 'paused' ||
      queue.pausedReason !== 'item_run_failed' ||
      run?.projectId !== id ||
      run.status !== 'failed' ||
      items.length !== current.plan.tasks.length ||
      !items.every((item) =>
        item.ordinal === 1
          ? item.status === 'failed' && item.runId === input.runId
          : item.status === 'pending' && !item.runId,
      ) ||
      !items.some((item) => item.ordinal === 1)
    )
      alphaConflict(
        'Only a failed first task can reopen the entire plan. Request a scope change for remaining work.',
      );
    return {
      ...emptyAlpha(current.brief),
      briefOrigin: current.briefOrigin,
      answers: current.answers,
      plan: current.plan,
      plannerModelId: current.plannerModelId,
      calls: current.calls,
      usage: current.usage,
      replaces: current.replaces,
      reason: current.reason,
      status: 'proposal',
      proposalId: nextId,
    };
  });
}
