import { randomUUID } from 'node:crypto';
import { compileInsights, planningFailure } from '@agentos/adapters';
import {
  INSIGHT_LIMITS,
  asObject,
  emptyInsights,
  insightConcern,
  insightsKey,
  mergeInsightReply,
  parseAgentOsConfig,
  persistenceId,
  projectInsightsSchema,
  redactSecrets,
  reviewInsight,
  type DomainRepository,
  type InsightReview,
  type InsightSource,
  type ProjectId,
  type ProjectInsights,
} from '@agentos/core';
import { planningProfile } from './alpha-agent';
import {
  ServiceError,
  redactText,
  type RunModelSettingsProjection,
} from './control-plane-service';
import {
  approvedPlan,
  contentDigest,
  decisionDigests,
  planEvidence,
  runEvidence,
  runSourceId,
  type InsightEvidence,
} from './insight-sources';
import { subscriptionEnvironment } from './local-subscriptions';
import { briefAgents } from './repository-brief';

const REQUEST_TIMEOUT_MS = 125_000;
/** Longer than any live request, so only an interrupted one is reclaimed. */
const ABANDONED_MS = 180_000;
const RECENT_RUNS = 20;

function insightConflict(message: string): never {
  throw new ServiceError('insight_conflict', message, 409);
}

async function readInsights(repo: DomainRepository, id: ProjectId) {
  const doc = await repo.getProjectDocument(id, insightsKey);
  if (!doc) return { revision: 0, state: emptyInsights() };
  const parsed = projectInsightsSchema.safeParse(doc.data);
  if (!parsed.success)
    insightConflict('Saved insights could not be read. Nothing was changed.');
  return { revision: doc.revision, state: parsed.data };
}

// The sweep and an owner can write at the same time. Reapply the change to the
// latest document instead of asking the owner to repeat a review.
async function updateInsights(
  repo: DomainRepository,
  id: ProjectId,
  change: (state: ProjectInsights) => ProjectInsights | null,
) {
  for (let attempt = 0; attempt < 10; attempt++) {
    const { revision, state } = await readInsights(repo, id);
    const next = change(state);
    if (!next) return null;
    if (await repo.saveProjectDocument(id, insightsKey, revision, next))
      return next;
  }
  insightConflict('Insights changed at the same time. Try again.');
}

async function requireProject(repo: DomainRepository, projectId: string) {
  const id = persistenceId('project', projectId);
  if (!(await repo.getProject(id)))
    throw new ServiceError('not_found', 'Project not found.', 404);
  return id;
}

async function insightAgents(
  repo: DomainRepository,
  id: ProjectId,
  models: RunModelSettingsProjection,
) {
  const config = await repo.getLatestConfigRevision(id);
  return briefAgents(
    models,
    planningProfile(config && parseAgentOsConfig(config.config)),
  );
}

export async function setLearning(
  repo: DomainRepository,
  projectId: string,
  agent: { modelId: string; billing: 'subscription' | 'metered' } | null,
  login: string,
  models: () => Promise<RunModelSettingsProjection>,
) {
  const id = await requireProject(repo, projectId);
  if (
    agent &&
    !(await insightAgents(repo, id, await models())).some(
      (a) => a.modelId === agent.modelId && a.billing === agent.billing,
    )
  )
    insightConflict(
      'That agent is unavailable or changed. Check Settings, then choose again.',
    );
  await updateInsights(repo, id, (state) => ({
    ...state,
    learning: agent && {
      ...agent,
      enabledBy: login,
      enabledAt: new Date().toISOString(),
    },
  }));
  return { saved: true };
}

export async function saveInsightReview(
  repo: DomainRepository,
  projectId: string,
  input: { insightId: string; seen: string; review: InsightReview },
  login: string,
) {
  const id = await requireProject(repo, projectId);
  const decisions = decisionDigests(await approvedPlan(repo, id));
  await updateInsights(repo, id, (state) => {
    const item = state.items.find(({ id: key }) => key === input.insightId);
    if (item && item.text !== input.seen)
      insightConflict('This insight was edited elsewhere. Refresh to see it.');
    const next = reviewInsight(
      state,
      input.insightId,
      input.review,
      decisions,
      {
        by: login,
        now: new Date().toISOString(),
      },
    );
    return typeof next === 'string' ? insightConflict(next) : next;
  });
  return { saved: true };
}

async function pendingEvidence(
  repo: DomainRepository,
  id: ProjectId,
  state: ProjectInsights,
  approvedRequirements: (runId: string) => Promise<readonly string[]>,
) {
  const [memory, plan, runs] = await Promise.all([
    repo.getProjectDocument(id, 'memory'),
    approvedPlan(repo, id),
    repo.listRuns({
      projectId: id,
      status: 'succeeded',
      order: 'updated-desc',
      limit: RECENT_RUNS,
    }),
  ]);
  const text = asObject(memory?.data)?.text;
  const decisions = typeof text === 'string' ? text : '';
  const decisionsDigest = contentDigest(decisions);
  // A finished run does not change. Load details only for unread ones.
  const unread = runs
    .filter(
      (run) => run.projectId === id && !(runSourceId(run) in state.processed),
    )
    .reverse();
  const sources = [
    ...planEvidence(plan).filter((s) => state.processed[s.id] !== s.digest),
    ...(await Promise.all(
      unread
        .slice(0, INSIGHT_LIMITS.sourcesPerRequest)
        .map((run) => runEvidence(repo, run, approvedRequirements)),
    )),
  ].slice(0, INSIGHT_LIMITS.sourcesPerRequest);
  // Changed decisions matter only when there is something to check them against.
  const recheck =
    (state.processed.decisions ?? contentDigest('')) !== decisionsDigest &&
    state.items.some((item) => item.status !== 'dismissed');
  return {
    sources,
    decisions,
    decisionsDigest,
    pending: sources.length > 0 || recheck,
    input: contentDigest(
      [decisionsDigest, ...sources.map((s) => s.id + s.digest)].join('\n'),
    ),
  };
}

const outbound = (value: string) => redactText(redactSecrets(value));

// Evidence text goes to the model only. The saved source is a reference.
const reference = (evidence: InsightEvidence): InsightSource => ({
  id: evidence.id,
  type: evidence.type,
  label: outbound(evidence.label).slice(0, 200),
  ref: evidence.ref,
  digest: evidence.digest,
});

export type InsightDependencies = {
  models: () => Promise<RunModelSettingsProjection>;
  approvedRequirements: (runId: string) => Promise<readonly string[]>;
  compile?: typeof compileInsights;
  now?: () => Date;
};

export type InsightCheck = {
  readonly status:
    'off' | 'current' | 'waiting' | 'running' | 'updated' | 'failed';
};

/**
 * Reads new approved work and records suggestions. `automatic` requests obey
 * the daily limit and never repeat a failure for the same material. An owner's
 * explicit request does neither, but it still needs the saved consent.
 */
export async function checkInsights(
  repo: DomainRepository,
  projectId: string,
  mode: 'automatic' | 'requested',
  {
    models,
    approvedRequirements,
    compile = compileInsights,
    now = () => new Date(),
  }: InsightDependencies,
): Promise<InsightCheck> {
  const id = await requireProject(repo, projectId);
  const { state } = await readInsights(repo, id);
  const { learning } = state;
  if (!learning) return { status: 'off' };
  const evidence = await pendingEvidence(repo, id, state, approvedRequirements);
  if (!evidence.pending) return { status: 'current' };
  const date = now().toISOString().slice(0, 10);
  const blocked = (latest: ProjectInsights): InsightCheck | null => {
    const { request, day } = latest;
    if (
      request?.status === 'running' &&
      now().getTime() - Date.parse(request.startedAt) < ABANDONED_MS
    )
      return { status: 'running' };
    if (
      latest.items.filter((item) => item.status === 'suggested').length >=
      INSIGHT_LIMITS.suggested
    )
      return { status: 'waiting' };
    if (
      mode === 'automatic' &&
      ((day.date === date && day.requests >= INSIGHT_LIMITS.requestsPerDay) ||
        // Anything other than a finished request for this exact material has
        // already been paid for once.
        (request &&
          request.status !== 'done' &&
          request.input === evidence.input))
    )
      return { status: 'waiting' };
    return null;
  };
  const early = blocked(state);
  if (early) return early;
  const agent = (await insightAgents(repo, id, await models())).find(
    (a) => a.modelId === learning.modelId && a.billing === learning.billing,
  );
  if (!agent) {
    if (mode === 'automatic') return { status: 'waiting' };
    insightConflict(
      'The agent for insights is unavailable or changed. Check Settings, then choose again.',
    );
  }
  const token = randomUUID();
  let stopped: InsightCheck | null = null;
  const claimed = await updateInsights(repo, id, (latest) => {
    stopped =
      latest.learning?.modelId === learning.modelId &&
      latest.learning.billing === learning.billing
        ? blocked(latest)
        : { status: 'off' };
    // Another check may have finished with this material since we read it.
    if (!stopped && latest.request?.token !== state.request?.token)
      stopped = { status: 'running' };
    if (stopped) return null;
    return {
      ...latest,
      request: {
        token,
        status: 'running',
        startedAt: now().toISOString(),
        modelId: agent.modelId,
        input: evidence.input,
        message: null,
        usage: null,
      },
      day: {
        date,
        requests:
          (latest.day.date === date ? latest.day.requests : 0) +
          (mode === 'automatic' ? 1 : 0),
      },
    };
  });
  if (!claimed) return stopped ?? { status: 'running' };
  const finish = (
    change: (latest: ProjectInsights) => Partial<ProjectInsights>,
    result: Partial<NonNullable<ProjectInsights['request']>>,
  ) =>
    updateInsights(repo, id, (latest) =>
      latest.request?.token === token
        ? {
            ...latest,
            ...change(latest),
            request: { ...latest.request, ...result },
          }
        : null,
    );
  let outcome: Awaited<ReturnType<typeof compileInsights>>;
  try {
    outcome = await compile(
      {
        modelId: agent.modelId,
        environment: subscriptionEnvironment(process.env),
        repository: repo,
      },
      {
        decisions: outbound(evidence.decisions),
        existing: claimed.items.flatMap(({ id: key, text, status }) =>
          status === 'dismissed' ? [] : [{ id: key, text, status }],
        ),
        dismissed: claimed.items
          .filter((item) => item.status === 'dismissed')
          .map((item) => item.text),
        sources: evidence.sources.map(({ id: key, type, label, text }) => ({
          id: key,
          type,
          title: outbound(label),
          text: outbound(text).slice(0, INSIGHT_LIMITS.sourceText),
        })),
      },
      AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    );
  } catch (error) {
    await finish(() => ({}), {
      status: 'failed',
      message: planningFailure(error, agent.label.split(' · ')[0]!),
    });
    return { status: 'failed' };
  }
  await finish(
    (latest) =>
      mergeInsightReply(
        latest,
        outcome.reply,
        {
          sources: evidence.sources.map(reference),
          decisions: evidence.decisions,
          decisionsDigest: evidence.decisionsDigest,
        },
        { modelId: agent.modelId, now: now().toISOString(), id: randomUUID },
      ),
    { status: 'done', usage: outcome.usage },
  );
  return { status: 'updated' };
}

/** One model request per sweep keeps a backlog of projects from piling up. */
export async function sweepInsights(
  repo: DomainRepository,
  dependencies: InsightDependencies,
) {
  let failed = 0;
  for (const { id } of await repo.listProjects({ limit: 1_000 })) {
    try {
      const { status } = await checkInsights(
        repo,
        id,
        'automatic',
        dependencies,
      );
      if (status === 'updated' || status === 'failed')
        return { requested: 1, failed: failed + Number(status === 'failed') };
    } catch {
      // One unreadable project must not stop learning in the others.
      failed++;
    }
  }
  return { requested: 0, failed };
}

export async function insightsView(
  repo: DomainRepository,
  projectId: string,
  models: RunModelSettingsProjection,
) {
  const id = persistenceId('project', projectId);
  const agents = await insightAgents(repo, id, models);
  const label = (modelId: string) =>
    models.options.find((m) => m.id === modelId)?.label.split(' · ')[0] ??
    modelId;
  let state: ProjectInsights;
  try {
    ({ state } = await readInsights(repo, id));
  } catch {
    // Keep the owner's decisions editable when this document is damaged.
    return { unreadable: true as const };
  }
  const decisions = decisionDigests(await approvedPlan(repo, id));
  const { learning, request } = state;
  return {
    unreadable: false as const,
    agents,
    learning: learning && {
      modelId: learning.modelId,
      name: label(learning.modelId),
      billing: learning.billing,
      available: agents.some(
        (a) => a.modelId === learning.modelId && a.billing === learning.billing,
      ),
    },
    request: request && {
      status:
        request.status === 'running' &&
        Date.now() - Date.parse(request.startedAt) >= ABANDONED_MS
          ? ('failed' as const)
          : request.status,
      at: request.startedAt,
      message:
        request.message ??
        (request.status === 'running'
          ? 'The last check was interrupted.'
          : null),
    },
    items: state.items.map((item) => ({
      id: item.id,
      text: item.text,
      status: item.status,
      edited: item.text !== item.original,
      original: item.original,
      agent: label(item.modelId),
      createdAt: item.createdAt,
      reviewedBy: item.reviewedBy,
      concern: insightConcern(item, state.items, decisions)?.reason ?? null,
      replaces:
        state.items.find((other) => other.id === item.replaces)?.text ?? null,
      sources: item.sources.map(({ id: key, type, label: title, ref }) => ({
        id: key,
        type,
        title,
        href: type === 'run' ? '/runs/' + encodeURIComponent(ref) : '#alpha',
      })),
    })),
  };
}
export type InsightsView = Awaited<ReturnType<typeof insightsView>>;

/** Accepted insights with an open question need a decision too. */
export function insightsToReview(view: InsightsView) {
  return view.unreadable
    ? 0
    : view.items.filter(
        (item) =>
          item.status === 'suggested' ||
          (item.status === 'active' && item.concern),
      ).length;
}
