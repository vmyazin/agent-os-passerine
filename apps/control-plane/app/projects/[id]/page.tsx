import { readEvidence } from '../../../src/application/alpha-verification';
import { alphaRevision } from '../../../src/application/alpha-plans';
import { isAlphaBacklog, remainingSubscriptionTasks } from '@agentos/core';
import { projectProgress } from '../../../src/ui/alpha-progress-model';
import { isRunPreviewAvailable } from '../../../src/local-system/run-preview';
import { AlphaPanel } from '../../../src/ui/alpha-plan';
import { readAlpha, alphaProject } from '../../../src/application/alpha-plans';
import { localExecutionReadiness } from '../../../src/application/setup-readiness';
// app/projects/[id]/page.tsx
import { projectBrief } from '../../../src/application/supervision';
import { repositoryFromEnv } from '../../../src/persistence/repository-factory';
import { Decisions, MilestoneScope } from '../../../src/ui/milestone';
import { notFound } from 'next/navigation';

import { controlPlaneService } from '../../../src/application/runtime';
import { ServiceError } from '../../../src/application/control-plane-service';
import { requirePageSession } from '../../../src/auth/page-session';
import { isLocalDirectoryPickerAvailable } from '../../../src/local-system/directory-picker';
import { RunStatusBadge } from '../../../src/ui/components';
import { formatDisplayDate } from '../../../src/ui/format-timestamp';
import { PageToolbar } from '../../../src/ui/page-toolbar';
import {
  BacklogStatusAction,
  BacklogItemActions,
  CreateBacklogForm,
  DeleteBacklogAction,
} from '../../../src/ui/backlog-forms';
import { backlogView } from '../../../src/ui/backlog-view-model';
import { CopyLogButton } from '../../../src/ui/copy-log-button';
import { CommitHistory } from '../../../src/ui/commit-feed';
import { ImportProjectDialog } from '../../../src/ui/import-project-dialog';
import { loadUserTimeZone } from '../../../src/ui/user-time-zone';

export const dynamic = 'force-dynamic';

function formatBudgetMicrodollars(value: number | undefined): string {
  if (value === undefined) return '—';
  return `$${(value / 1_000_000).toFixed(2)}`;
}

export default async function ProjectDetailPage({
  params,
}: {
  readonly params: Promise<{ id: string }>;
}) {
  const session = await requirePageSession();
  const { id } = await params;
  let project;
  try {
    project = await controlPlaneService().getProjectDetail(id);
  } catch (error) {
    if (error instanceof ServiceError && error.code === 'project_not_found')
      notFound();
    throw error;
  }
  const [backlogs, timeZone] = await Promise.all([
    controlPlaneService().listBacklogs(project.id),
    loadUserTimeZone(session.login),
  ]);
  const [brief, models, waitingRunIds, alpha] = await Promise.all([
    projectBrief(repositoryFromEnv(), project.id, backlogs),
    controlPlaneService().getRunModelSettings(),
    controlPlaneService().waitingRunIds(project.id),
    readAlpha(repositoryFromEnv(), alphaProject(project.id)),
  ]);
  const subscription = (
    models.selectedId
      ? models.options.find((m) => m.id === models.selectedId)
          ?.subscriptionStatus !== undefined
      : brief.config?.subscriptionModel
  )
    ? brief.config?.subscription
    : undefined;
  const evidence = alpha
    ? await readEvidence(repositoryFromEnv(), alphaProject(project.id), alpha)
    : null;
  const prior = alpha?.replaces
    ? await alphaRevision(
        repositoryFromEnv(),
        alphaProject(project.id),
        alpha.replaces,
      )
    : null;
  const chain = alpha?.finalRunId
    ? (await controlPlaneService().getRun(alpha.finalRunId)).chain
    : undefined;
  const progress = alpha
    ? await projectProgress(
        controlPlaneService(),
        alpha,
        backlogs,
        project.recentRuns,
      )
    : null;
  const location =
    project.source?.location ??
    (project.binding !== project.name ? project.binding : undefined);
  const repository = location
    ?.split('/')
    .filter(Boolean)
    .at(-1)
    ?.replace(/\.git$/, '');
  const sourceLabel =
    project.source?.kind === 'github'
      ? 'GitHub'
      : project.source
        ? 'Local repository'
        : undefined;
  const description = [
    repository && repository !== project.name ? repository : sourceLabel,
    project.source?.defaultBranch,
  ]
    .filter(Boolean)
    .join(' · ');
  const configured = project.latestRevision !== undefined;
  const orderedBacklogs = [...backlogs].sort(
    (a, b) =>
      Number(a.status === 'completed') - Number(b.status === 'completed'),
  );
  const runCountLabel =
    project.runCount === 1 ? '1 run' : `${project.runCount} runs`;

  return (
    <div className="page-stack project-page">
      <PageToolbar
        action={
          configured && (
            <a
              className="secondary-link"
              href={`/configuration?projectId=${encodeURIComponent(project.id)}`}
            >
              View configuration
            </a>
          )
        }
        description={description}
        title={project.name}
        titleId="project-detail-title"
      />
      <AlphaPanel
        canRunApp={isRunPreviewAvailable()}
        feature={{
          configured,
          ...(project.drifted && project.appliedSha && project.headSha
            ? {
                drift: {
                  appliedSha: project.appliedSha,
                  headSha: project.headSha,
                },
              }
            : {}),
          ...(!subscription && project.workflowBudgetMicrodollars !== undefined
            ? { workflowBudgetMicrodollars: project.workflowBudgetMicrodollars }
            : {}),
          ...(!subscription && project.dailyBudgetMicrodollars !== undefined
            ? { dailyBudgetMicrodollars: project.dailyBudgetMicrodollars }
            : {}),
        }}
        preserved={
          backlogs
            .find((b) => b.id === prior?.backlogId)
            ?.items.filter((t) => t.status === 'succeeded')
            .map((t) => t.title) ?? []
        }
        remaining={
          alpha?.status === 'proposal' && alpha.source
            ? await remainingSubscriptionTasks(
                repositoryFromEnv(),
                alphaProject(project.id),
                alpha.source.subscription,
              )
            : null
        }
        progress={progress}
        timeZone={timeZone}
        projectId={project.id}
        record={alpha}
        evidence={evidence}
        prior={prior}
        previous={
          chain
            ? { runId: chain.baseRunId, sha: chain.baseCommitSha }
            : undefined
        }
        available={
          !!brief.config &&
          !localExecutionReadiness(process.env).preview &&
          models.options.some((m) => m.id === 'codex/chatgpt' && m.available) &&
          (models.selectedId
            ? models.selectedId === 'codex/chatgpt'
            : brief.config.codex)
        }
      />
      {alpha?.status !== 'proposal' &&
        (subscription ? (
          <p className="project-limits">
            <strong>{subscription.tasksPerDay} tasks/day</strong> ·{' '}
            <span>
              {subscription.attemptsPerTask} attempts per task ·{' '}
              {subscription.minutesPerAttempt} min each
            </span>
          </p>
        ) : (
          (project.workflowBudgetMicrodollars !== undefined ||
            project.dailyBudgetMicrodollars !== undefined) && (
            <p className="project-limits">
              {project.workflowBudgetMicrodollars !== undefined && (
                <span>
                  {formatBudgetMicrodollars(project.workflowBudgetMicrodollars)}{' '}
                  per run
                </span>
              )}{' '}
              {project.dailyBudgetMicrodollars !== undefined && (
                <span>
                  {formatBudgetMicrodollars(project.dailyBudgetMicrodollars)}{' '}
                  daily cap
                </span>
              )}
            </p>
          )
        ))}
      <Decisions
        projectId={project.id}
        revision={brief.memoryRevision}
        text={brief.text}
      />
      {backlogs.length === 0 ? (
        configured && (
          <div className="project-actions">
            <CreateBacklogForm projectId={project.id} />
          </div>
        )
      ) : (
        <section aria-labelledby="project-backlogs">
          <div className="section-heading">
            <h2 id="project-backlogs">Backlogs</h2>
            {project.latestRevision === undefined ? null : (
              <CreateBacklogForm projectId={project.id} />
            )}
          </div>
          {orderedBacklogs.map((backlog) => {
            const planned = isAlphaBacklog(backlog.id);
            const view = backlogView(backlog, { waitingRunIds });
            return (
              <article className="backlog" key={backlog.id} id={backlog.id}>
                <div className="backlog-header">
                  <strong>{backlog.title}</strong>
                  <span className="backlog-header-controls">
                    <span
                      className={`backlog-status backlog-status-${backlog.status}`}
                    >
                      {backlog.status}
                    </span>
                    {planned ? (
                      <a href="#alpha">Alpha plan</a>
                    ) : (
                      <>
                        {!backlog.items.some(
                          (item) => item.status === 'failed',
                        ) && (
                          <BacklogStatusAction
                            backlogId={backlog.id}
                            status={backlog.status}
                          />
                        )}
                        <DeleteBacklogAction
                          backlogId={backlog.id}
                          deletable={backlog.items.every(
                            (item) =>
                              item.runId === undefined &&
                              !item.attempts.length &&
                              item.status !== 'running',
                          )}
                        />
                      </>
                    )}{' '}
                  </span>
                </div>
                <p className="backlog-progress">{view.progress}</p>
                {view.paused === undefined ? null : (
                  <p className="backlog-paused">
                    {view.paused.sentence}{' '}
                    {planned
                      ? 'Use the alpha plan to review completed work and request changes.'
                      : (view.paused.action ??
                        'Nothing else starts until you resume it, and the work already published stays where it is.')}
                  </p>
                )}
                {!planned && (
                  <MilestoneScope
                    queue={backlog}
                    brief={brief}
                    agents={models.options}
                  />
                )}
                <ol className="backlog-items">
                  {view.items.map((item, index) => (
                    <li key={item.id}>
                      <span className="backlog-item-ordinal">
                        {item.ordinal}
                      </span>
                      <span className="backlog-item-title">
                        {item.runId === undefined ? (
                          item.title
                        ) : (
                          <a href={`/runs/${item.runId}`}>{item.title}</a>
                        )}
                      </span>
                      <span
                        className={`backlog-item-status backlog-item-status-${item.emphasis}`}
                      >
                        {item.emphasis === 'active' ? (
                          <span aria-hidden="true" className="status-spinner" />
                        ) : null}
                        {item.state}
                      </span>
                      {!planned && (
                        <BacklogItemActions
                          backlogId={backlog.id}
                          revision={backlog.revision}
                          item={backlog.items[index]!}
                          up={backlog.items[index - 1]?.status === 'pending'}
                          down={backlog.items[index + 1]?.status === 'pending'}
                          canRecover={backlog.status === 'paused'}
                        />
                      )}
                    </li>
                  ))}
                </ol>
              </article>
            );
          })}
        </section>
      )}
      <details className="project-disclosure">
        <summary>Project details</summary>
        <dl className="project-provenance-list">
          {location && (
            <div>
              <dt>Repository</dt>
              <dd>
                <code>{location}</code>{' '}
                <CopyLogButton
                  text={location}
                  label="Copy repository location"
                />
              </dd>
            </div>
          )}
          {project.source &&
            project.binding !== location &&
            project.binding !== project.name && (
              <div>
                <dt>Configuration binding</dt>
                <dd>{project.binding}</dd>
              </div>
            )}
          <div>
            <dt>Project ID</dt>
            <dd>
              <code>{project.id}</code>
            </dd>
          </div>
          {configured && (
            <div>
              <dt>Configuration</dt>
              <dd>
                r{project.latestRevision}{' '}
                {project.configDigest && <code>{project.configDigest}</code>}
              </dd>
            </div>
          )}
          <div>
            <dt>Activity</dt>
            <dd>{runCountLabel}</dd>
          </div>
          <div>
            <dt>Updated</dt>
            <dd>{formatDisplayDate(project.updatedAt, timeZone)}</dd>
          </div>
          <div>
            <dt>Last run</dt>
            <dd>
              {project.lastRunStatus === undefined ? (
                'No runs yet'
              ) : (
                <>
                  <RunStatusBadge status={project.lastRunStatus} />
                  {project.lastRunAt === undefined
                    ? null
                    : ` · ${formatDisplayDate(project.lastRunAt, timeZone)}`}
                </>
              )}
            </dd>
          </div>
        </dl>
        {!project.source && (
          <ImportProjectDialog
            localPickerAvailable={isLocalDirectoryPickerAvailable()}
            triggerLabel="Import source"
          />
        )}
      </details>
      {project.source && (
        <CommitHistory
          defaultBranch={project.source.defaultBranch}
          projectId={project.id}
          timeZone={timeZone}
        />
      )}
      {project.recentRuns.length > 0 && (
        <section aria-labelledby="project-runs">
          <div className="section-heading">
            <h2 id="project-runs">Recent runs</h2>
            <a href={`/runs?projectId=${encodeURIComponent(project.id)}`}>
              View all
            </a>
          </div>
          <ul className="run-list">
            {project.recentRuns.map((run) => (
              <li key={run.id}>
                <a href={`/runs/${run.id}`}>
                  <span>
                    <strong>
                      {String(
                        (run.input as { title?: unknown } | undefined)?.title ??
                          run.pipeline,
                      )}
                    </strong>
                    <small>
                      {run.id} · updated{' '}
                      {formatDisplayDate(run.updatedAt, timeZone)}
                    </small>
                  </span>
                  <RunStatusBadge status={run.status} />
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
