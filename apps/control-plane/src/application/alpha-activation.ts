import {
  alphaBacklogId,
  alphaGrantSchema,
  alphaQueueKey,
  canonicalJsonValue,
  delegationKey,
  isoTimestamp,
  parseAlphaPlan,
  remainingSubscriptionTasks,
  releaseSubscriptionHolds,
  persistenceId,
  type AlphaRecord,
  type AlphaSource,
  type DomainRepository,
  type JsonValue,
  type ProjectId,
} from '@agentos/core';
import type { ControlPlaneService } from './control-plane-service';
import { alphaChange, alphaConflict, readAlpha } from './alpha-plans';
import { alphaContext } from './alpha-source';

export async function approveAlpha(
  repo: DomainRepository,
  service: ControlPlaneService,
  id: ProjectId,
  input: { key: string; revision: number; proposalId: string },
  load: (record: AlphaRecord) => Promise<AlphaSource | null> = async (record) =>
    (await alphaContext(repo, service, id, record)).source,
) {
  const { changed } = await alphaChange(
    repo,
    id,
    'approve',
    input,
    async (current) => {
      if (
        current?.status !== 'proposal' ||
        current.id !== input.proposalId ||
        current.proposalId !== current.id ||
        !current.source ||
        !current.plan ||
        !current.expiresAt ||
        Date.parse(current.expiresAt) <= Date.now() ||
        current.totalMicrodollars === null
      )
        alphaConflict('Review the latest proposal before approving.');
      const source = await load(current);
      if (
        !source ||
        canonicalJsonValue(source) !== canonicalJsonValue(current.source)
      )
        alphaConflict(
          'Source, worker or decisions changed. Generate an updated proposal.',
        );
      parseAlphaPlan(current.plan, source.available);
      const remaining = await remainingSubscriptionTasks(
        repo,
        id,
        source.subscription,
      );
      if (current.plan.tasks.length > remaining)
        alphaConflict(
          `This plan needs ${current.plan.tasks.length} tasks with ${remaining} remaining today. Narrow the draft or refresh after midnight UTC before approval expires.`,
        );
      return {
        ...current,
        status: 'activating',
        approvedId: current.id,
        backlogId: alphaBacklogId(current.id),
      };
    },
  );
  await recoverActivation(repo, service, id);
  // A replay may repair activation, but cannot advance a later task.
  return changed ? alphaBacklogId(input.proposalId) : null;
}

async function bind(
  repo: DomainRepository,
  id: ProjectId,
  key: string,
  data: JsonValue,
) {
  if (await repo.saveProjectDocument(id, key, 0, data)) return;
  const previous = await repo.getProjectDocument(id, key);
  if (
    previous?.revision !== 1 ||
    canonicalJsonValue(previous.data) !== canonicalJsonValue(data)
  )
    alphaConflict('The approved queue binding has changed.');
}

// A paused queue can be populated one item at a time. Ordinary Resume
// cannot reach it. Dispatch additionally requires the running record.
export async function recoverActivation(
  repo: DomainRepository,
  service: ControlPlaneService,
  id: ProjectId,
) {
  const record = await readAlpha(repo, id);
  if (!record || !['activating', 'authorized'].includes(record.status)) return;
  const { approvedId, backlogId, source, expiresAt, totalMicrodollars } =
    record;
  if (
    !record.plan ||
    !approvedId ||
    backlogId !== alphaBacklogId(approvedId) ||
    !source ||
    !expiresAt ||
    totalMicrodollars === null
  )
    alphaConflict('Incomplete approval.');
  const plan = parseAlphaPlan(record.plan, source.available);
  const key = persistenceId('backlog', backlogId);
  if (record.status === 'activating') {
    await bind(repo, id, alphaQueueKey(key), { proposalId: approvedId });
    await service.createBacklog(
      approvedId,
      {
        projectId: id,
        paused: true,
        title: plan.summary.slice(0, 200),
        items: plan.tasks,
      },
      undefined,
      approvedId,
    );
    const items = await repo.listBacklogItems(key, { limit: 100 });
    if (
      items.length !== plan.tasks.length ||
      items.some(
        (item, i) =>
          item.status !== 'pending' ||
          item.ordinal !== i + 1 ||
          item.title !== plan.tasks[i]?.title ||
          item.description !== plan.tasks[i]?.description,
      )
    )
      alphaConflict('The queue differs from the reviewed plan.');
    const grant = alphaGrantSchema.parse({
      version: 'alpha-delegation-v1',
      proposalId: approvedId,
      projectId: id,
      backlogId,
      revisionId: source.configId,
      repositorySha: source.configSha,
      memoryRevision: source.memoryRevision,
      modelId: source.modelId,
      command: source.command,
      expiresAt,
      totalMicrodollars,
      perTaskMicrodollars: source.perTaskMicrodollars,
      parent: source.parentRunId
        ? {
            runId: source.parentRunId,
            branch: source.parentBranch,
            sha: source.sha,
          }
        : null,
      tasks: items.map(({ id: itemId, title, description }, i) => ({
        itemId,
        title,
        description,
        path: plan.tasks[i]!.path,
        contains: plan.tasks[i]!.contains,
        priorAttempts: 0,
      })),
    });
    await bind(repo, id, delegationKey(key), grant);
    await alphaChange(
      repo,
      id,
      'authorize',
      { key: 'authorize:' + record.id, revision: record.revision },
      () => ({ ...record, status: 'authorized' }),
    );
    return recoverActivation(repo, service, id);
  }
  const queue = await repo.getBacklog(key);
  if (!queue || queue.projectId !== id)
    alphaConflict('Approved backlog missing.');
  if (queue.status === 'paused' && !queue.pausedReason) {
    if (
      !(await repo.commitBacklog({
        id: key,
        revision: queue.revision ?? 0,
        status: 'active',
        changes: [],
        updatedAt: isoTimestamp(new Date().toISOString()),
      }))
    )
      return;
  } else if (queue.status !== 'active') return;
  await alphaChange(
    repo,
    id,
    'activated',
    { key: 'activate:' + record.id, revision: record.revision },
    () => ({ ...record, status: 'running' }),
  );
}

export async function pauseAlpha(
  repo: DomainRepository,
  id: ProjectId,
  input: { key: string; revision: number },
  message = 'Work paused. Review remaining scope before continuing.',
) {
  const { record } = await alphaChange(repo, id, 'pause', input, (current) => {
    if (
      !current ||
      !['running', 'activating', 'authorized'].includes(current.status)
    )
      alphaConflict('The plan is no longer running.');
    return { ...current, status: 'paused', message };
  });
  await settlePause(repo, id, record);
}

export async function settlePause(
  repo: DomainRepository,
  id: ProjectId,
  record: AlphaRecord,
) {
  if (!record.backlogId) return;
  const key = persistenceId('backlog', record.backlogId);
  const queue = await repo.getBacklog(key);
  if (queue?.status === 'active' && queue.projectId === id)
    await repo.commitBacklog({
      id: key,
      revision: queue.revision ?? 0,
      changes: [],
      status: 'paused',
      pausedReason: 'owner_paused',
      updatedAt: isoTimestamp(new Date().toISOString()),
    });

  if (queue?.projectId === id) {
    const tasks = await repo.listBacklogItems(key, { limit: 100 });
    await releaseSubscriptionHolds(
      repo,
      id,
      tasks.map((t) => 'item:' + t.id),
      new Date().toISOString(),
    );
  }
}
