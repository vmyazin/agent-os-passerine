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
