import { expect, it, vi } from 'vitest';
import {
  InMemoryDomainRepository,
  type compileInsights,
} from '@agentos/adapters';
import {
  CLAUDE_SUBSCRIPTION,
  CODEX_SUBSCRIPTION,
  canonicalConfigHash,
  canonicalConfigJson,
  insightsKey,
  isoTimestamp,
  parseAlphaPlan,
  persistenceId,
  type InsightReply,
  type ProjectId,
} from '@agentos/core';
import { acceptedInsights } from './insight-sources';
import {
  checkInsights,
  insightsView,
  saveInsightReview,
  setLearning,
  sweepInsights,
} from './project-insights';
import { alphaChange, emptyAlpha, readAlpha } from './alpha-plans';
import { generateAlpha } from './alpha-planning';
import { buildLocalSetupConfig } from './local-setup-config';
import { saveMemory } from './supervision';
import { ControlPlaneService } from './control-plane-service';
import { runProjectionSchema } from '../http/contracts';

const at = isoTimestamp('2026-12-23T09:00:00.000Z');
const option = (
  agent: typeof CODEX_SUBSCRIPTION | typeof CLAUDE_SUBSCRIPTION,
) => ({
  ...agent,
  provider: agent.providerId,
  providerLabel: agent.label,
  available: true,
});
const models = { options: [option(CODEX_SUBSCRIPTION)] };
const agent = {
  modelId: CODEX_SUBSCRIPTION.id,
  billing: 'subscription' as const,
};
const usage = { inputTokens: 100, outputTokens: 20 };
const plan = parseAlphaPlan(
  {
    version: 'alpha-v1',
    summary: 'Invoice tracker',
    assumptions: ['One currency'],
    exclusions: ['No PDF export'],
    journeys: [
      {
        id: 'save',
        outcome: 'Save an invoice',
        sample: 'One invoice',
        steps: [{ action: 'expect', label: 'Count', value: '1' }],
        manual: null,
      },
    ],
    milestones: [{ id: 'm', title: 'Invoices', journeyIds: ['save'] }],
    tasks: [
      {
        id: 'add',
        title: 'Add',
        description: 'Add invoices',
        after: [],
        milestoneId: 'm',
        journeyIds: ['save'],
        path: 'index.html',
        contains: 'Add',
      },
    ],
  },
  3,
);

async function fixture({ learning = true } = {}) {
  const repo = new InMemoryDomainRepository();
  const id = persistenceId('project', 'invoices');
  await repo.createProject({
    id,
    name: 'Invoices',
    createdAt: at,
    updatedAt: at,
  });
  let reply: InsightReply = { insights: [], concerns: [] };
  const compile = vi.fn<typeof compileInsights>(async () => ({ reply, usage }));
  let clock = new Date('2026-12-23T12:00:00.000Z');
  const dependencies = {
    models: async () => models,
    approvedRequirements: async (): Promise<readonly string[]> => [],
    compile,
    now: () => clock,
  };
  if (learning)
    await setLearning(repo, id, agent, 'owner', dependencies.models);
  return {
    repo,
    id,
    compile,
    dependencies,
    replyWith: (value: Partial<InsightReply>) =>
      (reply = { insights: [], concerns: [], ...value }),
    setClock: (value: string) => (clock = new Date(value)),
    check: (mode: 'automatic' | 'requested' = 'automatic') =>
      checkInsights(repo, id, mode, dependencies),
    items: async () => {
      const view = await insightsView(repo, id, models);
      if (view.unreadable) throw new Error('unreadable');
      return view.items;
    },
    accept: async (text: string, edited = text) => {
      const view = await insightsView(repo, id, models);
      if (view.unreadable) throw new Error('unreadable');
      const item = view.items.find((i) => i.text === text)!;
      return saveInsightReview(
        repo,
        id,
        {
          insightId: item.id,
          seen: text,
          review: { decision: 'accept', text: edited },
        },
        'owner',
      );
    },
  };
}

async function completeRun(
  repo: InMemoryDomainRepository,
  projectId: ProjectId,
  key: string,
  description = 'Add a filter for unpaid invoices.',
) {
  const id = persistenceId('run', key);
  await repo.createRun({
    id,
    projectId,
    pipeline: 'feature',
    status: 'succeeded',
    input: { title: 'Feature ' + key, description },
    createdAt: at,
    updatedAt: at,
    completedAt: at,
  });
  return id;
}

async function approvePlan(
  repo: InMemoryDomainRepository,
  id: ProjectId,
  answer: string,
) {
  const revision = (await readAlpha(repo, id))?.revision ?? 0;
  const answers = [{ question: 'Which currency?', answer }];
  const { record } = await alphaChange(
    repo,
    id,
    'propose',
    { revision, key: 'propose-' + revision },
    (_, proposalId) => ({
      ...emptyAlpha('Track invoices'),
      status: 'proposal',
      proposalId,
      plan,
      answers,
    }),
  );
  return () =>
    alphaChange(
      repo,
      id,
      'approve',
      { revision: record.revision, key: 'approve-' + revision },
      (current) => ({ ...current!, status: 'running', approvedId: record.id }),
    );
}

const cite = (text: string, ...sources: string[]) => ({
  text,
  sources,
  replaces: null,
  conflict: null,
});

it('makes no request without consent and does not learn from an unapproved plan', async () => {
  const off = await fixture({ learning: false });
  await completeRun(off.repo, off.id, 'one');
  expect(await off.check()).toEqual({ status: 'off' });
  expect(await off.check('requested')).toEqual({ status: 'off' });
  expect(off.compile).not.toHaveBeenCalled();

  const f = await fixture();
  const approve = await approvePlan(f.repo, f.id, 'EUR');
  expect(await f.check()).toEqual({ status: 'current' });
  await approve();
  expect(await f.check()).toEqual({ status: 'updated' });
  const input = f.compile.mock.calls[0]![1];
  expect(input.sources.map((s) => s.type)).toEqual(['plan', 'decision']);
  expect(input.sources[0]!.text).toContain('Out of scope: No PDF export');
  expect(input.sources[1]!.text).toContain('Owner decision: EUR');
});

it('turns a completed run into a traceable suggestion once, leaving decisions alone', async () => {
  const f = await fixture();
  await saveMemory(f.repo, f.id, 0, 'Local data only.');
  const run = await completeRun(f.repo, f.id, 'one');
  const message = persistenceId('inboxMessage', 'q');
  await f.repo.createInboxMessage({
    id: message,
    runId: run,
    status: 'pending',
    body: { question: 'Include drafts?' },
    createdAt: at,
  });
  await f.repo.replyInboxMessage({
    messageId: message,
    reply: { answer: 'Never show drafts.' },
    repliedAt: at,
  });
  f.dependencies.approvedRequirements = async () => ['Filter keeps its state'];
  f.replyWith({ insights: [cite('Drafts stay hidden.', 'run:one')] });
  expect(await f.check()).toEqual({ status: 'updated' });
  expect(await f.check()).toEqual({ status: 'current' });
  expect(f.compile).toHaveBeenCalledTimes(1);
  const sent = f.compile.mock.calls[0]![1];
  expect(sent.decisions).toBe('Local data only.');
  expect(sent.sources[0]!.text).toContain('Owner decision: Never show drafts.');
  expect(sent.sources[0]!.text).toContain('Filter keeps its state');
  expect((await f.items())[0]).toMatchObject({
    text: 'Drafts stay hidden.',
    status: 'suggested',
    sources: [{ type: 'run', title: 'Feature one', href: '/runs/one' }],
  });
  expect(await f.repo.getProjectDocument(f.id, 'memory')).toEqual({
    revision: 1,
    data: { text: 'Local data only.' },
  });
});

it('does not pay twice for a failure, resumes with new work, and allows an explicit retry', async () => {
  const f = await fixture();
  await completeRun(f.repo, f.id, 'one');
  f.compile.mockRejectedValue(
    new Error('Codex subscription limit reached. private diagnostic'),
  );
  expect(await f.check()).toEqual({ status: 'failed' });
  expect(await f.check()).toEqual({ status: 'waiting' });
  expect(f.compile).toHaveBeenCalledTimes(1);
  const saved = JSON.stringify(
    await f.repo.getProjectDocument(f.id, insightsKey),
  );
  expect(saved).toContain('usage limit');
  expect(saved).not.toContain('private diagnostic');
  await f.check('requested');
  expect(f.compile).toHaveBeenCalledTimes(2);
  await completeRun(f.repo, f.id, 'two');
  f.compile.mockResolvedValue({ reply: { insights: [], concerns: [] }, usage });
  expect(await f.check()).toEqual({ status: 'updated' });
  // The run from the failed request is still included.
  expect(f.compile.mock.lastCall![1].sources.map((s) => s.id)).toEqual(
    expect.arrayContaining(['run:one', 'run:two']),
  );
});

it('stops automatic requests at the daily limit without blocking the owner', async () => {
  const f = await fixture();
  for (let i = 0; i < 6; i++) {
    await completeRun(f.repo, f.id, 'run-' + i);
    expect(await f.check()).toEqual({ status: 'updated' });
  }
  await completeRun(f.repo, f.id, 'late');
  expect(await f.check()).toEqual({ status: 'waiting' });
  expect(await f.check('requested')).toEqual({ status: 'updated' });
  await completeRun(f.repo, f.id, 'tomorrow');
  expect(await f.check()).toEqual({ status: 'waiting' });
  f.setClock('2026-12-24T00:01:00.000Z');
  expect(await f.check()).toEqual({ status: 'updated' });
});

it('sends one request when checks race, and keeps a review made while it runs', async () => {
  const f = await fixture();
  await completeRun(f.repo, f.id, 'one');
  f.replyWith({ insights: [cite('Use tabs.', 'run:one')] });
  await f.check();
  await completeRun(f.repo, f.id, 'two');
  f.compile.mockImplementationOnce(async () => {
    await f.accept('Use tabs.', 'Use spaces.');
    return {
      reply: { insights: [cite('Wrap at 80.', 'run:two')], concerns: [] },
      usage,
    };
  });
  const results = await Promise.all([f.check(), f.check('requested')]);
  expect(f.compile).toHaveBeenCalledTimes(2);
  expect(results.map((r) => r.status).sort()).toEqual(['running', 'updated']);
  expect((await f.items()).map((i) => [i.text, i.status])).toEqual([
    ['Use spaces.', 'active'],
    ['Wrap at 80.', 'suggested'],
  ]);
});

it('treats an interrupted request as failed instead of blocking or repeating it', async () => {
  const f = await fixture();
  await completeRun(f.repo, f.id, 'one');
  f.compile.mockReturnValueOnce(new Promise(() => {}));
  void f.check();
  await vi.waitFor(() => expect(f.compile).toHaveBeenCalledTimes(1));
  expect(await f.check('requested')).toEqual({ status: 'running' });
  f.setClock('2026-12-23T12:04:00.000Z');
  expect(await f.check()).toEqual({ status: 'waiting' });
  expect(await f.check('requested')).toEqual({ status: 'updated' });
});

it('never switches to another agent or billing method', async () => {
  const f = await fixture();
  await completeRun(f.repo, f.id, 'one');
  f.dependencies.models = async () =>
    ({ options: [option(CLAUDE_SUBSCRIPTION)] }) as unknown as typeof models;
  expect(await f.check()).toEqual({ status: 'waiting' });
  await expect(f.check('requested')).rejects.toMatchObject({ status: 409 });
  expect(f.compile).not.toHaveBeenCalled();
  await expect(
    setLearning(
      f.repo,
      f.id,
      { ...agent, billing: 'metered' },
      'owner',
      async () => models,
    ),
  ).rejects.toMatchObject({ status: 409 });
});

it('rechecks accepted insights when the owner changes a decision', async () => {
  const f = await fixture();
  await completeRun(f.repo, f.id, 'one');
  f.replyWith({ insights: [cite('Data stays local.', 'run:one')] });
  await f.check();
  await f.accept('Data stays local.');
  expect(await acceptedInsights(f.repo, f.id)).toHaveLength(1);
  expect(await f.check()).toEqual({ status: 'current' });
  await saveMemory(f.repo, f.id, 0, 'Sync to the cloud.');
  const [item] = await f.items();
  f.replyWith({
    concerns: [
      {
        insightId: item!.id,
        source: 'decisions',
        reason: 'You now sync to the cloud.',
      },
    ],
  });
  expect(await f.check()).toEqual({ status: 'updated' });
  expect(await f.check()).toEqual({ status: 'current' });
  expect(await acceptedInsights(f.repo, f.id)).toEqual([]);
  expect((await f.items())[0]!.concern).toBe('You now sync to the cloud.');
});

it('holds back an insight as soon as a new approved plan changes its answer', async () => {
  const f = await fixture();
  await (
    await approvePlan(f.repo, f.id, 'EUR')
  )();
  f.compile.mockImplementationOnce(async (_, { sources }) => ({
    reply: {
      insights: [cite('Prices use EUR.', sources[1]!.id)],
      concerns: [],
    },
    usage,
  }));
  await f.check();
  await f.accept('Prices use EUR.');
  const approve = await approvePlan(f.repo, f.id, 'USD');
  await approve();
  // No model call is needed to notice this.
  expect(f.compile).toHaveBeenCalledTimes(1);
  expect(await acceptedInsights(f.repo, f.id)).toEqual([]);
  expect((await f.items())[0]!.concern).toMatch(/changed the answer/);
});

it('keeps credentials out of requests, saved insights and owner memory', async () => {
  const f = await fixture();
  const secret = ['ghp', '_', 'a1'.repeat(18)].join('');
  await f.repo.saveProjectDocument(f.id, 'memory', 0, {
    text: 'Use ' + secret,
  });
  await completeRun(f.repo, f.id, 'one', 'Deploy using ' + secret);
  f.replyWith({ insights: [cite('Deploy using ' + secret, 'run:one')] });
  await f.check();
  expect(JSON.stringify(f.compile.mock.calls[0]![1])).not.toContain(secret);
  expect(
    JSON.stringify(await f.repo.getProjectDocument(f.id, insightsKey)),
  ).not.toContain(secret);
  expect(await f.items()).toEqual([]);
  await expect(saveMemory(f.repo, f.id, 1, secret)).rejects.toMatchObject({
    code: 'secret_in_memory',
  });
});

it('rejects a review of text the owner has not seen', async () => {
  const f = await fixture();
  await completeRun(f.repo, f.id, 'one');
  f.replyWith({ insights: [cite('Use tabs.', 'run:one')] });
  await f.check();
  const [item] = await f.items();
  await f.accept('Use tabs.', 'Use spaces.');
  await expect(
    saveInsightReview(
      f.repo,
      f.id,
      {
        insightId: item!.id,
        seen: 'Use tabs.',
        review: { decision: 'dismiss' },
      },
      'other',
    ),
  ).rejects.toMatchObject({ status: 409 });
});

it('keeps decisions and runs working when saved insights are damaged', async () => {
  const f = await fixture({ learning: false });
  await f.repo.saveProjectDocument(f.id, insightsKey, 0, { broken: true });
  expect(await acceptedInsights(f.repo, f.id)).toEqual([]);
  expect(await insightsView(f.repo, f.id, models)).toEqual({
    unreadable: true,
  });
  await expect(
    setLearning(f.repo, f.id, agent, 'owner', async () => models),
  ).rejects.toMatchObject({ status: 409 });
  expect(await f.repo.getProjectDocument(f.id, insightsKey)).toEqual({
    revision: 1,
    data: { broken: true },
  });
});

it('sweeps one request at a time and passes over projects that cannot be read', async () => {
  const f = await fixture();
  await completeRun(f.repo, f.id, 'one');
  const broken = persistenceId('project', 'broken');
  await f.repo.createProject({
    id: broken,
    name: 'Broken',
    createdAt: isoTimestamp('2026-12-01T00:00:00.000Z'),
    updatedAt: at,
  });
  await f.repo.saveProjectDocument(broken, insightsKey, 0, 'nonsense');
  expect(await sweepInsights(f.repo, f.dependencies)).toEqual({
    requested: 1,
    failed: 1,
  });
  expect(await sweepInsights(f.repo, f.dependencies)).toEqual({
    requested: 0,
    failed: 1,
  });
});

it('gives accepted insights to the planner separately from pinned decisions', async () => {
  const f = await fixture();
  await completeRun(f.repo, f.id, 'one');
  f.replyWith({ insights: [cite('Use tabs.', 'run:one')] });
  await f.check();
  const planner = vi.fn(async () => ({
    result: { kind: 'blocked' as const, reason: 'Stop' },
    usage,
  }));
  const generate = (revision: number) =>
    generateAlpha(
      f.repo,
      f.id,
      {
        revision,
        key: 'plan-' + revision,
        ...(revision
          ? {}
          : { turn: { kind: 'brief' as const, text: 'Quotes' } }),
      },
      async () => ({
        source: null,
        modelId: agent.modelId,
        memory: 'Local only',
        prior: null,
      }),
      planner,
    );
  const first = await generate(0);
  expect(planner.mock.lastCall).toMatchObject([
    {},
    { memory: 'Local only' },
    {},
  ]);
  expect((planner.mock.lastCall as unknown[])[1]).not.toHaveProperty(
    'insights',
  );
  await f.accept('Use tabs.');
  await generate(first.revision);
  expect((planner.mock.lastCall as unknown[])[1]).toMatchObject({
    memory: 'Local only',
    insights: [{ text: 'Use tabs.' }],
  });
});

it('pins insights to a new run and never adds them to an approved delegated task', async () => {
  const repo = new InMemoryDomainRepository();
  const service = new ControlPlaneService(
    repo,
    () => isoTimestamp(new Date().toISOString()),
    (kind, key) =>
      persistenceId(kind, kind + '-' + key.replace(/[^a-z0-9-]/gi, '-')),
    { requestStart: vi.fn(), requestApprovalResume: vi.fn() },
    { resolve: async () => 'a'.repeat(40) },
  );
  vi.spyOn(service, 'getRunModelSettings').mockResolvedValue(models);
  const config = buildLocalSetupConfig({
    name: 'invoices',
    localPath: '/tmp/invoices',
    defaultBranch: 'main',
    modelId: CODEX_SUBSCRIPTION.id,
    command: 'node --test',
    workflowMicrodollars: 1000000,
    dailyMicrodollars: 10000000,
  });
  const applied = await service.applyConfiguration('setup', {
    canonicalConfig: canonicalConfigJson(config),
    digest: canonicalConfigHash(config),
    expectedRevision: null,
    expectedDigest: null,
  });
  const id = persistenceId('project', applied.projectId);
  const queue = await service.createBacklog('scope', {
    projectId: id,
    paused: true,
    title: 'Approved scope',
    items: [{ title: 'Rename', description: 'Rename the page.' }],
  });
  const revision = (await repo.getLatestConfigRevision(id))!;
  await service.grantMilestone(queue.id, queue.revision, {
    modelId: CODEX_SUBSCRIPTION.id,
    command: 'node --test',
    configId: revision.id,
    memoryRevision: 0,
    perTaskMicrodollars: 0,
    expiresAt: new Date(Date.now() + 3600000).toISOString(),
    checks: [
      { itemId: queue.items[0]!.id, path: 'index.html', contains: 'Invoices' },
    ],
  });

  // An insight accepted after the grant was approved.
  await setLearning(repo, id, agent, 'owner', async () => models);
  await completeRun(repo, id, 'one');
  await checkInsights(repo, id, 'automatic', {
    models: async () => models,
    approvedRequirements: async () => [],
    compile: async () => ({
      reply: { insights: [cite('Use tabs.', 'run:one')], concerns: [] },
      usage,
    }),
  });
  const view = await insightsView(repo, id, models);
  if (view.unreadable) throw new Error('unreadable');
  const insightId = view.items[0]!.id;
  const review = (seen: string, text: string) =>
    saveInsightReview(
      repo,
      id,
      { insightId, seen, review: { decision: 'accept', text } },
      'owner',
    );
  await review('Use tabs.', 'Use tabs.');

  await service.setBacklogStatus(queue.id, 'active');
  await service.advanceBacklogs(id);
  const [task] = (await service.listBacklogs(id))[0]!.items;
  const delegated = await repo.getRun(persistenceId('run', task!.runId!));
  expect(delegated?.input).toHaveProperty('delegation');
  expect(delegated?.input).not.toHaveProperty('projectInsights');

  const feature = {
    projectId: id,
    title: 'Add search',
    description: 'Search invoices.',
    repositorySha: revision.repositorySha,
    configDigest: revision.configDigest,
    modelDigest: revision.modelDigest,
    promptDigest: revision.promptDigest,
    environmentDigest: revision.environmentDigest,
    policyDigest: revision.policyDigest,
  };
  const run = await service.createFeatureRun('search', feature);
  // Every run endpoint validates its response against this strict contract.
  expect(runProjectionSchema.parse(run).insights).toEqual(['Use tabs.']);
  await review('Use tabs.', 'Use spaces.');
  expect((await service.createFeatureRun('search', feature)).insights).toEqual([
    'Use tabs.',
  ]);
  expect(
    (await repo.getRun(persistenceId('run', run.id)))?.input,
  ).toMatchObject({ projectInsights: [{ id: insightId, text: 'Use tabs.' }] });
});
