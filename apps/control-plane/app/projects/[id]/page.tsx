import { readEvidence } from '../../../src/application/alpha-verification';
import { alphaRevision } from '../../../src/application/alpha-plans';
import { isAlphaBacklog, remainingSubscriptionTasks } from '@agentos/core';
import { projectProgress } from '../../../src/ui/alpha-progress-model';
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
import {
  EmptyState,
  MetricCard,
  RunStatusBadge,
} from '../../../src/ui/components';
import { formatDisplayDate } from '../../../src/ui/format-timestamp';
import { PageToolbar } from '../../../src/ui/page-toolbar';
import {
  BacklogStatusAction,
  BacklogItemActions,
  CreateBacklogForm,
  DeleteBacklogAction,
} from '../../../src/ui/backlog-forms';
import { backlogView } from '../../../src/ui/backlog-view-model';
import { StartRunForm } from '../../../src/ui/start-run-form';
import { CommitFeed } from '../../../src/ui/commit-feed';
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
  const setup = '/setup?projectId=' + encodeURIComponent(project.id);
  const runCountLabel =
    project.runCount === 1 ? '1 run' : `${project.runCount} runs`;

  return (
    <div className="page-stack">
      <PageToolbar
        action={
          <a
            className="secondary-link"
            href={`/configuration?projectId=${encodeURIComponent(project.id)}`}
          >
            View configuration
          </a>
        }
        description={project.binding}
        title={project.name}
        titleId="project-detail-title"
      />
      <AlphaPanel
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
      <Decisions
        projectId={project.id}
        revision={brief.memoryRevision}
        text={brief.text}
      />
      <section aria-labelledby="project-start">
        <div className="section-heading">
          <h2 id="project-start">Start work</h2>
          {!project.latestRevision && (
            <a className="secondary-link" href={setup}>
              Configure local execution
            </a>
          )}
        </div>
        <StartRunForm
          label={progress?.active ? 'Start a separate run' : 'Start a run'}
          configured={project.latestRevision !== undefined}
          projectId={project.id}
          {...(project.drifted === true &&
          project.appliedSha !== undefined &&
          project.headSha !== undefined
            ? {
                drift: {
                  appliedSha: project.appliedSha,
                  headSha: project.headSha,
                },
              }
            : {})}
          {...(subscription || project.workflowBudgetMicrodollars === undefined
            ? {}
            : {
                workflowBudgetMicrodollars: project.workflowBudgetMicrodollars,
              })}
          {...(subscription || project.dailyBudgetMicrodollars === undefined
            ? {}
            : { dailyBudgetMicrodollars: project.dailyBudgetMicrodollars })}
        />
      </section>
      <section aria-label="Project summary" className="metric-grid">
        <MetricCard
          detail={runCountLabel}
          label="Runs"
          value={project.runCount}
        />
        <MetricCard
          detail={
            project.configDigest === undefined
              ? 'No configuration applied'
              : `Digest ${project.configDigest.slice(0, 12)}…`
          }
          label="Latest revision"
          value={
            project.latestRevision === undefined
              ? '—'
              : `r${project.latestRevision}`
          }
        />
        {subscription ? (
          <MetricCard
            label="Subscription"
            value={subscription.tasksPerDay + ' tasks/day'}
            detail={
              subscription.attemptsPerTask +
              ' attempts per task · ' +
              subscription.minutesPerAttempt +
              ' min each'
            }
          />
        ) : (
          <MetricCard
            detail={
              project.dailyBudgetMicrodollars === undefined
                ? 'Not configured'
                : `${formatBudgetMicrodollars(project.dailyBudgetMicrodollars)} daily cap`
            }
            label="Budget"
            value={
              project.workflowBudgetMicrodollars === undefined
                ? '—'
                : formatBudgetMicrodollars(project.workflowBudgetMicrodollars)
            }
          />
        )}
      </section>
      <section aria-labelledby="project-provenance">
        <div className="section-heading">
          <h2 id="project-provenance">Provenance</h2>
        </div>
        <dl className="project-provenance-list">
          <div>
            <dt>Project id</dt>
            <dd>
              <code>{project.id}</code>
            </dd>
          </div>
          <div>
            <dt>Binding</dt>
            <dd>{project.binding}</dd>
          </div>
          {project.source === undefined ? null : (
            <div>
              <dt>Source</dt>
              <dd>{project.source.location}</dd>
            </div>
          )}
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
      </section>
      <section aria-labelledby="project-commits">
        <div className="section-heading">
          <h2 id="project-commits">Commit history</h2>
        </div>
        {project.source === undefined ? (
          <div className="source-less-project">
            <p>
              This project has no imported repository source, so live commit
              history is not available yet.
            </p>
            <ImportProjectDialog
              localPickerAvailable={isLocalDirectoryPickerAvailable()}
              triggerLabel="Import source"
            />
          </div>
        ) : (
          <CommitFeed
            defaultBranch={project.source.defaultBranch}
            projectId={project.id}
            timeZone={timeZone}
          />
        )}
      </section>
      <section aria-labelledby="project-backlogs">
        <div className="section-heading">
          <h2 id="project-backlogs">Backlogs</h2>
          {project.latestRevision === undefined ? null : (
            <CreateBacklogForm projectId={project.id} />
          )}
        </div>
        {backlogs.length === 0 ? (
          <EmptyState title="No backlogs yet">
            A backlog runs an ordered list of features one at a time, each
            building on the last.
          </EmptyState>
        ) : (
          backlogs.map((backlog) => {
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
          })
        )}
      </section>
      <section aria-labelledby="project-runs">
        <div className="section-heading">
          <h2 id="project-runs">Recent runs</h2>
          <a href={`/runs?projectId=${encodeURIComponent(project.id)}`}>
            View all
          </a>
        </div>
        {project.recentRuns.length === 0 ? (
          <EmptyState title="No runs yet">
            {project.latestRevision ? (
              'Start a feature above to see activity here.'
            ) : (
              <a href={setup}>
                Configure local execution to start your first feature.
              </a>
            )}
          </EmptyState>
        ) : (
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
        )}
      </section>
    </div>
  );
}
