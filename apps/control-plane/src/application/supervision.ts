import {
  asObject,
  delegationKey,
  delegationSchema,
  parseAgentOsConfig,
  persistenceId,
  type DomainRepository,
} from '@agentos/core';
import {
  ServiceError,
  type ControlPlaneService,
  type RunProjection,
  type BacklogProjection,
} from './control-plane-service';

export async function projectBrief(
  repo: DomainRepository,
  projectId: string,
  queues: readonly BacklogProjection[],
) {
  const id = persistenceId('project', projectId);
  const [memory, config, links] = await Promise.all([
    repo.getProjectDocument(id, 'memory'),
    repo.getLatestConfigRevision(id),
    Promise.all(
      queues.map(async (queue) => {
        const [grant, origin] = await Promise.all([
          repo.getProjectDocument(id, delegationKey(queue.id)),
          repo.getProjectDocument(id, 'origin:' + queue.id),
        ]);
        const parsed = delegationSchema.safeParse(grant?.data);
        const runId = asObject(origin?.data)?.runId;
        return {
          id: queue.id,
          grant: parsed.success ? parsed.data : null,
          origin: typeof runId === 'string' ? runId : null,
        };
      }),
    ),
  ]);
  const text = asObject(memory?.data)?.text;
  const cfg = config ? parseAgentOsConfig(config.config) : null;
  return {
    text: typeof text === 'string' ? text : '',
    memoryRevision: memory?.revision ?? 0,
    config:
      config && cfg?.project.localPath
        ? {
            id: config.id,
            path: cfg.project.localPath,
            sha: config.repositorySha,
            commands: cfg.verification?.trustedTestCommands ?? [],
            limit: cfg.budgets.workflowMicrodollars,
          }
        : null,
    links,
  };
}

export async function saveMemory(
  repo: DomainRepository,
  projectId: string,
  revision: number,
  text: string,
) {
  const id = persistenceId('project', projectId);
  if (!(await repo.getProject(id)))
    throw new ServiceError('not_found', 'Project not found.', 404);
  if (!(await repo.saveProjectDocument(id, 'memory', revision, { text })))
    throw new ServiceError(
      'stale_memory',
      'Project decisions changed. Refresh before saving.',
      409,
    );
  return { saved: true };
}

export async function requestChange(
  service: ControlPlaneService,
  repo: DomainRepository,
  run: RunProjection,
  sha: string,
  text: string,
  key: string,
) {
  if (
    run.status !== 'succeeded' ||
    run.outcome?.publishedCommitSha !== sha ||
    !run.outcome.publishedBranch
  )
    throw new ServiceError(
      'delivery_changed',
      'This delivery is unavailable. Refresh the feed.',
      409,
    );
  const projectId = persistenceId('project', run.projectId);
  const title = ('Revise ' + (run.input?.title ?? 'delivery')).slice(0, 200);
  const queue = await service.createBacklog('feedback:' + run.id + ':' + key, {
    projectId,
    title,
    paused: true,
    items: [{ title, description: text }],
  });
  const docKey = 'origin:' + queue.id;
  if (
    !(await repo.saveProjectDocument(projectId, docKey, 0, {
      runId: run.id,
      sha,
      text,
    }))
  ) {
    const previous = asObject(
      (await repo.getProjectDocument(projectId, docKey))?.data,
    );
    if (
      previous?.runId !== run.id ||
      previous.sha !== sha ||
      previous.text !== text
    )
      throw new ServiceError(
        'feedback_conflict',
        'Feedback has already changed.',
        409,
      );
  }
  return { queueId: queue.id, projectId };
}
