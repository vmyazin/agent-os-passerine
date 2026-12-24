import {
  persistenceId,
  type AlphaRecord,
  type DomainRepository,
  type ProjectId,
  type RunListFilter,
} from '@agentos/core';
import {
  ServiceError,
  publishedFeature,
  type ControlPlaneService,
} from './control-plane-service';
import { alphaRevision, readAlpha } from './alpha-plans';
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

// The current record describes the latest decision, not the latest working app.
// A scope change that is pending, declined, building or failed must not hide
// the delivery it set out to replace, so walk back to the newest verified one.
export async function lastVerified(
  repo: DomainRepository,
  id: ProjectId,
  current: AlphaRecord | null,
) {
  const withdrawn = new Set<string>();
  try {
    for (let record = current; record;) {
      const { evidenceId, finalRunId, finalSha, status } = record;
      // The verifier found this delivery unavailable after it had passed.
      if (status === 'failed' && evidenceId) withdrawn.add(evidenceId);
      if (
        (status === 'ready' || status === 'accepted') &&
        finalRunId &&
        finalSha &&
        evidenceId &&
        !withdrawn.has(evidenceId) &&
        (await readEvidence(repo, id, record))
      )
        return { id: finalRunId, sha: finalSha };
      // Before approval only a scope change has earlier work to return to. The
      // walk ends at a fresh brief because the owner closed the previous plan.
      const earlier = record.approvedId ? record.previousId : record.replaces;
      record = earlier ? await alphaRevision(repo, id, earlier) : null;
    }
  } catch (error) {
    // Unreadable history cannot vouch for a revision, but the project page
    // still has to open.
    if (!(error instanceof ServiceError)) throw error;
  }
  return undefined;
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
  const base = workingRevision(revisions, await lastVerified(repo, id, alpha));
  if (base) {
    const blocker = await service.followUpBlocker(projectId, base.id, config);
    if (blocker) base.blocker = blocker;
  }
  return { revisions, base };
}
