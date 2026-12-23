import { alphaProject, readAlpha } from '../src/application/alpha-plans';
import { readEvidence } from '../src/application/alpha-verification';
import { repositoryFromEnv } from '../src/persistence/repository-factory';
import { projectProgress } from '../src/ui/alpha-progress-model';
import { AddProjectLink } from '../src/ui/add-project-link';
import { AlphaProgress } from '../src/ui/alpha-progress';
import { AlphaReview } from '../src/ui/alpha-review';
import { controlPlaneService } from '../src/application/runtime';
import { requirePageSession } from '../src/auth/page-session';
import { EmptyState, MetricCard, RunStatusBadge } from '../src/ui/components';
import { timeOfDayGreeting } from '../src/ui/time-of-day-greeting';
import { loadUserTimeZone } from '../src/ui/user-time-zone';
import {
  DeliveryReview,
  RefreshFeed,
  ReviewExample,
} from '../src/ui/delivery-review';
import { backlogView } from '../src/ui/backlog-view-model';
import { isRunPreviewAvailable } from '../src/local-system/run-preview';
import { demoEnabled } from '../src/local-system/review-sample';

export const dynamic = 'force-dynamic';
export default async function HomePage() {
  const session = await requirePageSession();
  const service = controlPlaneService();
  const [runs, projects, timeZone, digest, waitingRunIds] = await Promise.all([
    service.listRuns(20, undefined, 'updated-desc'),
    service.listProjects(),
    loadUserTimeZone(session.login),
    service.inboxDigest(50),
    service.waitingRunIds(),
  ]);
  const names = new Map(projects.map((p) => [p.id, p.name]));
  const milestones = [];
  const alphas = [];
  const activity = [];
  for (const project of projects) {
    const id = alphaProject(project.id);
    const [queues, record] = await Promise.all([
      service.listBacklogs(project.id),
      readAlpha(repositoryFromEnv(), id),
    ]);
    if (
      record &&
      ![
        'accepted',
        'discarded',
        'ready',
        'manual',
        'failed',
        'paused',
      ].includes(record.status)
    ) {
      activity.push({
        id: project.id,
        name: project.name,
        progress: await projectProgress(service, record, queues, runs),
      });
    } else if (record?.backlogId && record.status !== 'accepted') {
      const evidence = await readEvidence(repositoryFromEnv(), id, record);
      const chain = record.finalRunId
        ? (await service.getRun(record.finalRunId)).chain
        : undefined;
      const previous = chain
        ? { runId: chain.baseRunId, sha: chain.baseCommitSha }
        : undefined;
      const queue = queues.find((q) => q.id === record.backlogId);
      const remaining = queue?.items.find(
        (item) => item.status !== 'succeeded',
      );
      const milestoneId =
        remaining && record.plan?.tasks[remaining.ordinal - 1]?.milestoneId;
      const milestone = record.plan?.milestones.find(
        (m) => m.id === milestoneId,
      )?.title;
      const next =
        remaining && milestone
          ? milestone + ' · ' + remaining.title
          : undefined;
      alphas.push({ project, record, evidence, previous, next });
    }
    for (const q of queues) {
      if (q.status === 'completed') continue;
      const view = backlogView(q, { waitingRunIds });
      milestones.push({ q, project, view });
    }
  }
  const attention = [...digest.approvals, ...digest.messages].filter(
    (item) => item.status === 'pending',
  );
  const failed = runs.filter((r) => r.status === 'failed');
  const deliveries = runs.filter(
    (r) =>
      r.status === 'succeeded' &&
      r.outcome?.publishedBranch &&
      r.outcome.publishedCommitSha,
  );
  const date = new Intl.DateTimeFormat('en', {
    timeZone,
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
  const header = (
    <section aria-labelledby="page-title" className="page-heading">
      <p className="eyebrow">Overview</p>
      <div className="section-heading">
        <h1 id="page-title">
          {timeOfDayGreeting(new Date(), timeZone)}, {session.login}.
        </h1>
        <div className="review-tools">
          {demoEnabled() && !names.has('e2e-project') && <ReviewExample />}
          <RefreshFeed active={activity.some((a) => a.progress.active)} />
        </div>
      </div>
    </section>
  );
  if (
    !projects.length &&
    !runs.length &&
    !attention.length &&
    !digest.alphaDecisions?.length
  ) {
    return (
      <div className="page-stack portfolio">
        {header}
        <section
          className="first-project"
          aria-labelledby="first-project-title"
        >
          <div>
            <h2 id="first-project-title">Add your first project</h2>
            <p>Start with a new idea or bring in an existing repository.</p>
          </div>
          <AddProjectLink />
        </section>
      </div>
    );
  }
  return (
    <div className="page-stack portfolio">
      {header}
      {!!activity.length && (
        <section className="alpha-activity" aria-label="Project activity">
          {activity
            .sort(
              (a, b) =>
                Number(b.progress.active) - Number(a.progress.active) ||
                b.progress.since.localeCompare(a.progress.since),
            )
            .map(({ id, name, progress }) => (
              <AlphaProgress
                key={id}
                project={{ id, name }}
                progress={progress}
              />
            ))}
        </section>
      )}
      <section aria-label="Workspace summary" className="metric-grid">
        <MetricCard
          label="Projects"
          href="/projects"
          value={projects.length}
          detail={milestones.length + ' open milestones'}
        />
        <MetricCard
          label="Needs a reply"
          href="/inbox"
          value={attention.length + (digest.alphaDecisions?.length ?? 0)}
          detail="Approvals and questions"
        />
        <MetricCard
          label="Ready to test"
          href="#deliveries"
          value={deliveries.length}
          detail="Recent deliveries"
        />
      </section>
      <div className="project-pulse">
        <section aria-labelledby="decisions">
          <div className="section-heading">
            <h2 id="decisions">Needs attention</h2>
            <a href="/inbox">Inbox</a>
          </div>
          <div className="pulse-list">
            {digest.alphaDecisions?.map((item) => (
              <a
                key={item.projectId}
                href={
                  '/projects/' + encodeURIComponent(item.projectId) + '#alpha'
                }
              >
                <small>{names.get(item.projectId)} · Alpha</small>
                <strong>{item.message}</strong>
              </a>
            ))}
            {!digest.alphaDecisions?.length &&
              !attention.length &&
              !failed.length && <p>No open questions or recent failures.</p>}
            {attention.map((item) => (
              <a
                key={item.id}
                href={'/inbox?runId=' + encodeURIComponent(item.runId)}
              >
                <small>
                  {item.projectName ?? 'Project'} ·{' '}
                  {'scopePreview' in item ? 'Approval' : 'Question'}
                </small>
                <strong>
                  {'scopePreview' in item
                    ? (item.summary?.title ??
                      (item.scopePreview === 'feature-spec-and-dod'
                        ? (runs.find((r) => r.id === item.runId)?.input
                            ?.title ?? 'Review acceptance tests')
                        : item.scopePreview))
                    : (runs.find((r) => r.id === item.runId)?.input?.title ??
                      'Reply to your agent')}
                </strong>
              </a>
            ))}
            {failed.map((run) => {
              const quota =
                /quota|rate.limit|usage.limit|capacity|subscription/i.test(
                  [run.error?.code, run.error?.message].join(' '),
                );
              return (
                <a
                  key={run.id}
                  href={quota ? '/settings#connections' : '/runs/' + run.id}
                >
                  <small>
                    {names.get(run.projectId)} ·{' '}
                    {quota ? 'Check agent availability' : 'Failed'}
                  </small>
                  <strong>{run.input?.title ?? run.pipeline}</strong>
                  <span>
                    {quota
                      ? 'Check your limits or choose another agent.'
                      : (run.error?.message ?? 'Review the failed check.')}
                  </span>
                </a>
              );
            })}
          </div>
        </section>
        <section aria-labelledby="milestones">
          <div className="section-heading">
            <h2 id="milestones">Milestones</h2>
            <a href="/projects">Projects</a>
          </div>
          <div className="pulse-list">
            {!milestones.length && (
              <p>Start a backlog on a project to track its tasks here.</p>
            )}
            {milestones.map(({ q, project, view }) => (
              <a key={q.id} href={'/projects/' + project.id + '#' + q.id}>
                <small>
                  {project.name} · {q.status}
                </small>
                <strong>{q.title}</strong>
                <progress
                  value={
                    q.items.filter((i) =>
                      ['succeeded', 'skipped'].includes(i.status),
                    ).length
                  }
                  max={q.items.length || 1}
                  aria-label={q.title}
                />
                <span>{view.progress}</span>
                {view.paused && <span>{view.paused.sentence}</span>}
              </a>
            ))}
          </div>
        </section>
      </div>
      {alphas.map(({ project, record, evidence, previous, next }) => (
        <article
          key={project.id}
          className="owner-panel alpha-plan"
          aria-label={project.name + ' alpha'}
        >
          <h2>{project.name}</h2>
          {next && (
            <p>
              {record.status === 'paused'
                ? 'Remaining work'
                : 'Current milestone'}{' '}
              · {next}
            </p>
          )}
          <AlphaReview
            canRunApp={isRunPreviewAvailable()}
            record={record}
            evidence={evidence}
            previous={previous}
            home
          />
        </article>
      ))}
      <section aria-labelledby="deliveries">
        <div className="section-heading">
          <h2 id="deliveries">Ready to test</h2>
          <a href="/runs">All runs</a>
        </div>
        {!deliveries.length && (
          <EmptyState title="No recent deliveries">
            Published revisions will appear here with review instructions.
          </EmptyState>
        )}
        <div className="delivery-list">
          {deliveries.map((run) => {
            const current = {
              runId: run.id,
              sha: run.outcome!.publishedCommitSha!,
            };
            const previous = run.chain
              ? { runId: run.chain.baseRunId, sha: run.chain.baseCommitSha }
              : undefined;
            const demo = demoEnabled() && run.id.startsWith('e2e-visual-');
            const verified = run.steps.some(
              (s) => s.stepKey === 'verification' && s.status === 'succeeded',
            );
            return (
              <article
                className="delivery"
                key={current.runId}
                aria-label={run.input?.title ?? run.pipeline}
              >
                <header>
                  <div>
                    <small>
                      {names.get(run.projectId)} ·{' '}
                      {date.format(new Date(run.updatedAt))}{' '}
                      {demo ? '· Sample' : ''}
                    </small>
                    <h3>{run.input?.title ?? run.pipeline}</h3>
                  </div>
                  <a href={'/runs/' + run.id}>
                    {verified ? 'Verification passed' : 'Run details'} ↗
                  </a>
                </header>
                {run.input?.description && <p>{run.input.description}</p>}
                <div className="revision-line">
                  <code>{run.outcome?.publishedBranch}</code>
                  <code>{current.sha.slice(0, 10)}</code>
                </div>
                <DeliveryReview
                  current={current}
                  previous={previous}
                  visual={
                    isRunPreviewAvailable() &&
                    // The seeded history also includes fictitious Git locations.
                    // In memory only the two sample pages have reviewable content.
                    (demoEnabled()
                      ? demo
                      : Boolean(run.outcome?.localRepositoryUrl))
                  }
                />
              </article>
            );
          })}
        </div>
      </section>
      <section aria-labelledby="recent-runs">
        <div className="section-heading">
          <h2 id="recent-runs">Recent runs</h2>
          <a href="/runs">View all</a>
        </div>
        {!runs.length ? (
          <EmptyState title="No runs yet">
            Start a feature from a project.
          </EmptyState>
        ) : (
          <ul className="run-list">
            {runs.map((r) => (
              <li key={r.id}>
                <a href={'/runs/' + r.id}>
                  <span>
                    <strong>{r.input?.title ?? r.pipeline}</strong>
                    <small>
                      {names.get(r.projectId)} ·{' '}
                      {date.format(new Date(r.updatedAt))}
                    </small>
                  </span>
                  <RunStatusBadge status={r.status} />
                </a>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
