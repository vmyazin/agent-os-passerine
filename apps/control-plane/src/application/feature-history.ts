import {
  persistenceId,
  type DomainRepository,
  type RunListFilter,
} from '@agentos/core';
import {
  publishedFeature,
  type ControlPlaneService,
} from './control-plane-service';
import { readAlpha } from './alpha-plans';
import { readEvidence } from './alpha-verification';

export type FeatureRevision = NonNullable<
  ReturnType<typeof publishedFeature>
> & { currentConfig: boolean; blocker?: string };

// A separate successful experiment must not displace the app the owner
// reviewed. Follow only exact parent links from that app, newest first.
export function workingRevision(
  revisions: readonly FeatureRevision[],
  verified?: { id: string; sha: string },
) {
  const eligible = revisions.filter((r) => r.currentConfig);
  const anchor =
    verified &&
    eligible.find((r) => r.id === verified.id && r.sha === verified.sha);
  if (!anchor) return eligible.find((r) => !r.alpha);
  const linked = new Map([[anchor.id, anchor.sha]]);
  for (const item of [...eligible].reverse()) {
    if (
      !item.alpha &&
      item.parentId &&
      item.parentSha &&
      linked.get(item.parentId) === item.parentSha
    )
      linked.set(item.id, item.sha);
  }
  return eligible.find((r) => linked.has(r.id));
}

export async function featureHistory(
  repo: DomainRepository,
  projectId: string,
  service: Pick<ControlPlaneService, 'followUpBlocker'>,
) {
  const id = persistenceId('project', projectId);
  const [config, alpha] = await Promise.all([
    repo.getLatestConfigRevision(id),
    readAlpha(repo, id),
  ]);
  const revisions: FeatureRevision[] = [];
  let after: RunListFilter['after'];
  for (;;) {
    const page = await repo.listRuns({
      projectId: id,
      status: 'succeeded',
      limit: 100,
      ...(after ? { after } : {}),
    });
    for (const run of page) {
      const feature = publishedFeature(run);
      if (feature && run.projectId === id)
        revisions.push({
          ...feature,
          currentConfig: !!config && run.configRevisionId === config.id,
        });
    }
    const last = page.at(-1);
    if (page.length < 100 || !last || last.id === after?.id) break;
    after = { at: last.createdAt, id: last.id };
  }
  revisions.reverse().sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const verified =
    alpha &&
    ['ready', 'accepted'].includes(alpha.status) &&
    alpha.finalRunId &&
    alpha.finalSha &&
    (await readEvidence(repo, id, alpha))
      ? { id: alpha.finalRunId, sha: alpha.finalSha }
      : undefined;
  const base = workingRevision(revisions, verified);
  if (base) {
    const blocker = await service.followUpBlocker(projectId, base.id, config);
    if (blocker) base.blocker = blocker;
  }
  return { revisions, base };
}
