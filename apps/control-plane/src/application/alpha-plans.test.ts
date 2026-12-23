import { expect, it } from 'vitest';
import { InMemoryDomainRepository } from '@agentos/adapters';
import { isoTimestamp, persistenceId } from '@agentos/core';
import { readAlpha, saveBrief } from './alpha-plans';

async function fixture() {
  const repo = new InMemoryDomainRepository();
  const at = isoTimestamp('2026-12-22T00:00:00.000Z');
  const id = persistenceId('project', 'alpha');
  await repo.createProject({
    id,
    name: 'Test project',
    createdAt: at,
    updatedAt: at,
  });
  return { repo, id };
}
it('keeps one authoritative draft across racing edits, restarts and key replays', async () => {
  const { repo, id } = await fixture();
  const save = (brief: string, key: string) =>
    saveBrief(repo, id, { revision: 0, key, brief });
  const results = await Promise.allSettled([
    save('Invoice', 'a'),
    save('Estimate', 'b'),
  ]);
  expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
  const current = await readAlpha(repo, id);
  expect(current?.revision).toBe(1);
  const key = current?.brief === 'Invoice' ? 'a' : 'b';
  expect(await save(current!.brief, key)).toEqual(current);
  await expect(save('Something else', key)).rejects.toMatchObject({
    status: 409,
  });
  await expect(save('Something else', 'c')).rejects.toMatchObject({
    status: 409,
  });
  expect(await readAlpha(repo, id)).toEqual(current);
});

import { generateAlpha, answerAlpha } from './alpha-planning';
import { vi } from 'vitest';
const source = {
  configId: 'x',
  configSha: 'a'.repeat(40),
  sha: 'a'.repeat(40),
  branch: 'main',
  memoryRevision: 0,
  memory: '',
  command: 'node --test' as const,
  modelId: 'codex/chatgpt' as const,
  subscription: { tasksPerDay: 10, attemptsPerTask: 2, minutesPerAttempt: 15 },
  perTaskMicrodollars: 1,
  dailyMicrodollars: 10,
  available: 3,
  parentRunId: null,
  parentBranch: null,
};
it('reserves one call, surfaces one decision and fences stale answers', async () => {
  const { repo, id } = await fixture();
  const planner = vi.fn(async () => ({
    result: {
      kind: 'question' as const,
      question: {
        question: 'Tax?',
        impact: 'Totals',
        options: [
          { title: 'Exclude tax', answer: 'Do not add tax.' },
          { title: 'Include tax', answer: 'Add tax at checkout.' },
        ],
      },
    },
    usage: { inputTokens: 10, outputTokens: 1 },
  }));
  const context = async () => ({ source, html: '', prior: null });
  await saveBrief(repo, id, { revision: 0, key: 'start', brief: 'Invoice' });
  expect(planner).not.toHaveBeenCalled();
  const generate = () =>
    generateAlpha(repo, id, { revision: 1, key: 'gen' }, context, planner);
  const question = await generate();
  await generate();
  expect(planner).toHaveBeenCalledTimes(1);
  expect(await repo.listPendingAlphaDecisions()).toEqual([
    { projectId: id, message: 'Tax?', revision: question.revision },
  ]);
  await answerAlpha(repo, id, {
    revision: question.revision,
    key: 'reply',
    answer: 'no',
  });
  await expect(
    answerAlpha(repo, id, {
      revision: question.revision,
      key: 'stale',
      answer: 'yes',
    }),
  ).rejects.toMatchObject({ status: 409 });
  expect(await repo.listPendingAlphaDecisions()).toEqual([]);
  const failed = await generateAlpha(
    repo,
    id,
    { revision: question.revision + 1, key: 'retry' },
    context,
    async () => {
      throw new Error('Codex subscription limit reached. private diagnostic');
    },
  );
  expect(failed.message).toContain('usage limit');
  expect(failed.message).not.toContain('diagnostic');
  expect(failed.status).toBe('draft');
  expect(failed.calls).toBe(2);
});

import { ControlPlaneService } from './control-plane-service';
import { approveAlpha, recoverActivation } from './alpha-activation';
import { alphaChange } from './alpha-plans';
import { alphaBacklogId, delegationKey, parseAlphaPlan } from '@agentos/core';
const demoPlan = parseAlphaPlan(
  {
    version: 'alpha-v1',
    summary: 'Task list',
    assumptions: [],
    exclusions: [],
    journeys: [
      {
        id: 'save',
        outcome: 'Save a task',
        sample: 'One task',
        steps: [{ action: 'expect', label: 'Count', value: '1' }],
        manual: null,
      },
    ],
    milestones: [{ id: 'tasks', title: 'Tasks', journeyIds: ['save'] }],
    tasks: ['Add', 'Edit'].map((title) => ({
      id: title,
      title,
      description: 'Implement ' + title,
      after: [],
      milestoneId: 'tasks',
      journeyIds: ['save'],
      path: 'index.html',
      contains: title,
    })),
  },
  3,
);

async function proposal(
  plan = demoPlan,
  dailyMicrodollars = 10,
  tasksPerDay = 10,
  answers: { question: string; answer: string }[] = [],
) {
  const subscription = { ...source.subscription, tasksPerDay };
  const { repo, id } = await fixture();
  const service = new ControlPlaneService(
    repo,
    () => isoTimestamp(new Date().toISOString()),
    (kind, key) => persistenceId(kind, kind + '-' + key),
  );
  await saveBrief(repo, id, { key: 'save', revision: 0, brief: 'Task list' });
  const { record } = await alphaChange(
    repo,
    id,
    'propose',
    { revision: 1, key: 'propose' },
    (draft, nextId) => ({
      ...draft!,
      answers,
      status: 'proposal',
      proposalId: nextId,
      plan,
      source: { ...source, dailyMicrodollars, subscription },
      expiresAt: new Date(Date.now() + 100000).toISOString(),
      totalMicrodollars: Math.min(dailyMicrodollars, plan.tasks.length),
    }),
  );
  const input = { key: 'approve', revision: 2, proposalId: record.id };
  const approve = () =>
    approveAlpha(repo, service, id, input, async () => ({
      ...source,
      subscription,
      dailyMicrodollars,
    }));
  return { repo, id, service, approve, record };
}
it.each(['binding', 'queue', 'item', 'grant', 'activation'] as const)(
  'recovers once after a crash at %s',
  async (point) => {
    const { repo, id, service, approve, record } = await proposal();
    const queue = alphaBacklogId(record.id);
    const save = repo.saveProjectDocument.bind(repo);
    if (point === 'binding' || point === 'grant')
      vi.spyOn(repo, 'saveProjectDocument').mockImplementation(
        async (...args) => {
          if (
            args[1] ===
            (point === 'grant' ? delegationKey(queue) : 'alpha:queue:' + queue)
          )
            throw new Error('interrupted');
          return save(...args);
        },
      );
    if (point === 'queue')
      vi.spyOn(repo, 'createBacklog').mockRejectedValueOnce(
        new Error('interrupted'),
      );
    if (point === 'item')
      vi.spyOn(repo, 'createBacklogItemIdempotently').mockRejectedValueOnce(
        new Error('interrupted'),
      );
    if (point === 'activation')
      vi.spyOn(repo, 'commitBacklog').mockRejectedValueOnce(
        new Error('interrupted'),
      );
    await expect(approve()).rejects.toThrow('interrupted');
    vi.restoreAllMocks();
    await expect(
      service.setBacklogStatus(queue, 'active'),
    ).rejects.toMatchObject({ status: 409 });
    await expect(service.deleteBacklog(queue)).rejects.toMatchObject({
      status: 409,
    });
    await recoverActivation(repo, service, id);
    await approve();
    const rows = await service.listBacklogs(id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ status: 'active', id: queue });
    expect(rows[0]?.items).toHaveLength(2);
    expect(
      (await repo.getProjectDocument(id, delegationKey(queue)))?.revision,
    ).toBe(1);
    expect((await readAlpha(repo, id))?.status).toBe('running');
  },
);
it('returns a scoped start only for the first approval', async () => {
  const { approve, record } = await proposal();
  expect(await approve()).toBe(alphaBacklogId(record.id));
  expect(await approve()).toBeNull();
});
it('rejects a double approval from a stale tab', async () => {
  const { repo, id, service, record, approve } = await proposal();
  const results = await Promise.allSettled([
    approve(),
    approveAlpha(
      repo,
      service,
      id,
      { revision: 2, key: 'second', proposalId: record.id },
      async () => source,
    ),
  ]);
  expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
  expect(await service.listBacklogs(id)).toHaveLength(1);
});

import { reviseAlpha, declineAlpha, freshAlpha } from './alpha-revisions';
import { pauseAlpha } from './alpha-activation';
it('requires explicit withdrawal and never reauthorizes a declined change', async () => {
  const { repo, id, approve } = await proposal();
  await approve();
  const original = (await readAlpha(repo, id))!;
  const reason = 'Change tax';
  await expect(
    reviseAlpha(repo, id, {
      key: 'invalid',
      revision: original.revision,
      reason,
    }),
  ).rejects.toMatchObject({ status: 409 });
  await pauseAlpha(repo, id, { key: 'stop', revision: original.revision });
  const paused = (await readAlpha(repo, id))!;
  const next = await reviseAlpha(repo, id, {
    key: 'revise',
    revision: paused.revision,
    reason,
  });
  expect(next.record.replaces).toBe(paused.id);
  expect(next.record.approvedId).toBeNull();
  await declineAlpha(repo, id, {
    key: 'decline',
    revision: next.record.revision,
  });
  const restored = await readAlpha(repo, id);
  expect(restored).toMatchObject({
    status: 'paused',
    plan: original.plan,
    backlogId: original.backlogId,
  });
  expect(
    (await repo.getBacklog(persistenceId('backlog', original.backlogId!)))
      ?.status,
  ).toBe('paused');
});

import {
  delegatedTask,
  fixedSpecification,
  type WorkflowRun,
} from '@agentos/core';
import { buildLocalSetupConfig } from './local-setup-config';

it('rechecks the alpha grant at use time and passes only linked examples to the worker', async () => {
  const { repo, id, approve, record } = await proposal(demoPlan, 10, 10, [
    ...Array.from({ length: 55 }, (_, i) => ({
      question: 'Earlier question ' + i,
      answer: 'Earlier answer ' + i,
    })),
    { question: 'How should counting work?', answer: 'Count by two.' },
  ]);
  await approve();
  const backlogId = persistenceId('backlog', alphaBacklogId(record.id));
  const queue = (await repo.getBacklog(backlogId))!;
  const [item, second] = await repo.listBacklogItems(backlogId);
  const configRevisionId = persistenceId('configRevision', source.configId);
  const now = isoTimestamp(new Date().toISOString());
  const config = buildLocalSetupConfig({
    name: 'tasks',
    localPath: '/tmp/tasks',
    defaultBranch: 'main',
    modelId: source.modelId,
    command: source.command,
    workflowMicrodollars: 1000000,
    dailyMicrodollars: 10000000,
  });
  const revision = {
    id: configRevisionId,
    projectId: id,
    repositorySha: source.sha,
    config: JSON.parse(JSON.stringify(config)),
    createdAt: now,
    revision: 1,
    configDigest: 'config',
    modelDigest: 'model',
    promptDigest: 'prompt',
    environmentDigest: 'environment',
    policyDigest: 'policy',
  };
  vi.spyOn(repo, 'getLatestConfigRevision').mockResolvedValue(revision);
  const run: WorkflowRun = {
    id: persistenceId('run', 'first'),
    projectId: id,
    pipeline: 'feature',
    status: 'running',
    configRevisionId,
    createdAt: now,
    updatedAt: now,
    input: {
      title: item!.title,
      description: item!.description,
      modelOverride: source.modelId,
      delegation: { backlogId, revision: 1, itemId: item!.id },
    },
  };
  const running = {
    ...item!,
    status: 'running' as const,
    runId: run.id,
    attempts: [run.id],
  };
  await repo.commitBacklog({
    id: backlogId,
    revision: queue.revision!,
    updatedAt: now,
    status: 'active',
    changes: [running],
  });
  const check = () => delegatedTask(repo, run, now);
  const first = await check();
  expect(fixedSpecification(first!.task).specification.requirements).toContain(
    'expect Count = 1',
  );
  expect(
    fixedSpecification(first!.task).specification.requirements.join(' '),
  ).toContain('blocks form submission');
  const requirements = fixedSpecification(first!.task).specification
    .requirements;
  expect(requirements).toContain('Approved plan: Task list');
  expect(requirements.length).toBeLessThanOrEqual(100);
  expect(requirements).not.toContain('Decision: Earlier answer 0');
  expect(requirements.slice(-2)).toEqual([
    'Question: How should counting work?',
    'Decision: Count by two.',
  ]);
  expect(requirements.join(' ')).toContain('aria-label');
  expect(requirements.join(' ')).toContain('exact visible text');
  await expect(delegatedTask(repo, run, record.expiresAt!)).rejects.toThrow(
    /expired/,
  );
  vi.spyOn(repo, 'getAppSettings').mockResolvedValueOnce({
    updatedAt: now,
    runModelId: 'other',
  });
  await expect(check()).rejects.toThrow(/changed/);
  vi.spyOn(repo, 'getLatestConfigRevision').mockResolvedValueOnce({
    ...revision,
    repositorySha: 'b'.repeat(40),
  });
  await expect(check()).rejects.toThrow(/changed/);
  vi.spyOn(repo, 'listBacklogItems').mockResolvedValueOnce([
    { ...running, attempts: ['old', run.id] },
    second!,
  ]);
  await expect(check()).rejects.toThrow(/changed/);
  expect(await check()).toBeDefined();
  const active = (await readAlpha(repo, id))!;
  await pauseAlpha(repo, id, { key: 'revoke', revision: active.revision });
  await expect(check()).rejects.toThrow(/changed/);
});

it('refuses to promote a stranded planning reservation after its source changes', async () => {
  const { repo, id } = await fixture();
  await saveBrief(repo, id, { key: 'd', brief: 'Quotes', revision: 0 });
  const save = repo.saveProjectDocument.bind(repo);
  const spy = vi
    .spyOn(repo, 'saveProjectDocument')
    .mockImplementation(async (...args) => {
      if (args[1] === 'alpha:current') throw new Error('interrupted');
      return save(...args);
    });
  const planner = vi.fn(async () => {
    throw new Error('Unexpected call');
  });
  const generate = (sha: string) =>
    generateAlpha(
      repo,
      id,
      { key: 'g', revision: 1 },
      async () => ({ source: { ...source, sha }, html: '', prior: null }),
      planner,
    );
  await expect(generate(source.sha)).rejects.toThrow('interrupted');
  spy.mockRestore();
  await expect(generate('b'.repeat(40))).rejects.toMatchObject({ status: 409 });
  expect(planner).not.toHaveBeenCalled();
  expect((await readAlpha(repo, id))?.status).toBe('draft');
});

it('accepts three subscription tasks even when legacy dollar policy fits only two', async () => {
  const plan = {
    ...demoPlan,
    tasks: [
      ...demoPlan.tasks,
      { ...demoPlan.tasks[0]!, id: 'Third', title: 'Third' },
    ],
  };
  const { approve, repo, id } = await proposal(plan, 2);
  await approve();
  expect((await readAlpha(repo, id))?.status).toBe('running');
});

it('starts a separate brief only after withdrawal, without inheriting scope or consent', async () => {
  const { repo, id, approve } = await proposal();
  await approve();
  const active = (await readAlpha(repo, id))!;
  await expect(
    freshAlpha(repo, id, {
      key: 'bad',
      revision: active.revision,
      brief: 'New',
    }),
  ).rejects.toMatchObject({ status: 409 });
  await pauseAlpha(repo, id, { key: 'withdraw', revision: active.revision });
  const previous = (await readAlpha(repo, id))!;
  const { record: draft } = await reviseAlpha(repo, id, {
    key: 'change',
    revision: previous.revision,
    reason: 'Change the heading',
  });
  const { record } = await freshAlpha(repo, id, {
    key: 'fresh',
    revision: draft.revision,
    brief: 'New',
  });
  expect(record).toMatchObject({
    brief: 'New',
    status: 'draft',
    previousId: draft.id,
    approvedId: null,
    source: null,
    replaces: null,
    calls: 0,
    answers: [],
    backlogId: null,
  });
  expect(
    await repo.getBacklog(
      persistenceId('backlog', alphaBacklogId(previous.approvedId!)),
    ),
  ).toMatchObject({ status: 'paused' });
});

import {
  claimSubscriptionTask,
  remainingSubscriptionTasks,
  reserveSubscriptionTasks,
} from '@agentos/core';
it.each([1, 2])(
  'refuses two tasks with only one slot left of %i',
  async (tasksPerDay) => {
    const { repo, id, approve } = await proposal(demoPlan, 10, tasksPerDay);
    if (tasksPerDay === 2)
      await claimSubscriptionTask(repo, id, {
        taskId: 'other',
        attempt: 'other',
        now: new Date().toISOString(),
        limits: { ...source.subscription, tasksPerDay },
      });
    await expect(approve()).rejects.toMatchObject({
      status: 409,
      message: expect.stringContaining('1 remaining'),
    });
    expect((await readAlpha(repo, id))?.status).toBe('proposal');
    expect(await repo.listBacklogs(id, { limit: 10 })).toHaveLength(0);
  },
);
it('holds remaining tasks atomically and releases only unstarted slots after withdrawal', async () => {
  const { repo, id, approve } = await proposal(demoPlan, 10, 2);
  await approve();
  const active = (await readAlpha(repo, id))!;
  const tasks = (
    await repo.listBacklogItems(
      persistenceId('backlog', alphaBacklogId(active.approvedId!)),
      { limit: 10 },
    )
  ).map((t) => 'item:' + t.id);
  const now = new Date().toISOString(),
    limits = { ...source.subscription, tasksPerDay: 2 };
  expect(await reserveSubscriptionTasks(repo, id, tasks, limits, now)).toBe(
    true,
  );
  const claim = (taskId: string) =>
    claimSubscriptionTask(repo, id, { taskId, attempt: taskId, now, limits });
  expect(await claim('other')).toBe('daily_limit');
  expect(await claim(tasks[0]!)).toBe('admitted');
  await pauseAlpha(repo, id, { revision: active.revision, key: 'pause' });
  expect(await remainingSubscriptionTasks(repo, id, limits, now)).toBe(1);
  expect(await claim('other')).toBe('admitted');
  expect(await claim(tasks[1]!)).toBe('daily_limit');
});

it('leaves every attempt untouched when another run wins capacity at dispatch', async () => {
  const { repo, id, service, approve } = await proposal(demoPlan, 10, 2);
  const queue = (await approve())!;
  await claimSubscriptionTask(repo, id, {
    taskId: 'other',
    attempt: 'other',
    now: new Date().toISOString(),
    limits: { ...source.subscription, tasksPerDay: 2 },
  });
  await service.advanceBacklogs(id, queue);
  const key = persistenceId('backlog', queue);
  expect(await repo.getBacklog(key)).toMatchObject({
    status: 'paused',
    pausedReason: 'subscription_capacity',
  });
  for (const item of await repo.listBacklogItems(key, { limit: 10 })) {
    expect(item.status).toBe('pending');
    expect(item.attempts ?? []).toEqual([]);
  }
});

import { alphaProgress } from '../ui/alpha-progress-model';
it('names the affected milestone without counting an interim task as a verified journey', () => {
  const state = alphaProgress(
    {
      status: 'running',
      brief: 'Test',
      message: null,
      updatedAt: new Date().toISOString(),
      plan: demoPlan,
    },
    {
      status: 'active',
      items: [{ ordinal: 1, title: 'Add', status: 'running', runId: 'one' }],
    },
  );
  expect(state).toMatchObject({ milestone: 'Tasks', journeys: 1 });
});

it('does not start an expired plan when the daily ledger resets', async () => {
  vi.useFakeTimers();
  try {
    vi.setSystemTime(new Date('2026-12-22T23:59:30.000Z'));
    const { repo, id, service, approve } = await proposal(demoPlan, 10, 2);
    const queue = (await approve())!;
    vi.setSystemTime(new Date('2026-12-23T00:02:00.000Z'));
    await service.advanceBacklogs(id, queue);
    const key = persistenceId('backlog', queue);
    expect(await repo.getBacklog(key)).toMatchObject({
      status: 'paused',
      pausedReason: 'delegation_changed',
    });
    expect(
      await remainingSubscriptionTasks(repo, id, {
        ...source.subscription,
        tasksPerDay: 2,
      }),
    ).toBe(2);
    for (const item of await repo.listBacklogItems(key, { limit: 10 }))
      expect(item.attempts ?? []).toEqual([]);
  } finally {
    vi.useRealTimers();
  }
});

it('admits either the entire scope or a competing task when racing for the final slots', async () => {
  const { repo, id } = await fixture();
  const limits = { ...source.subscription, tasksPerDay: 2 };
  const now = '2026-12-22T03:00:00.000Z';
  const [reserved, other] = await Promise.all([
    reserveSubscriptionTasks(repo, id, ['item:a', 'item:b'], limits, now),
    claimSubscriptionTask(repo, id, {
      taskId: 'other',
      attempt: 'c',
      now,
      limits,
    }),
  ]);
  expect(other).toBe(reserved ? 'daily_limit' : 'admitted');
  expect(await remainingSubscriptionTasks(repo, id, limits, now)).toBe(
    reserved ? 0 : 1,
  );
});

import {
  checkPlanningRequest,
  planningOptions,
  planningProfile,
} from './alpha-agent';
import { alphaContext } from './alpha-source';
import {
  CLAUDE_SUBSCRIPTION,
  CODEX_SUBSCRIPTION,
  SELECTABLE_MODELS,
} from '@agentos/core';

const options = [
  CLAUDE_SUBSCRIPTION,
  CODEX_SUBSCRIPTION,
  ...SELECTABLE_MODELS,
].map((m) => ({
  ...m,
  provider: m.providerId,
  providerLabel: m.providerId,
  available: true,
}));
it('pins the chosen agent, cost type, inputs and context to the click even across tabs', () => {
  const selectedId = CLAUDE_SUBSCRIPTION.id;
  const profile = {
    local: true,
    selected: {
      provider: CODEX_SUBSCRIPTION.providerId,
      model: CODEX_SUBSCRIPTION.model,
    },
  };
  const project = planningOptions({ options }, profile, 2, {});
  expect(project.agents[0]?.request.modelId).toBe(CODEX_SUBSCRIPTION.id);
  const active = planningOptions({ options, selectedId }, profile, 2, {
    AGENTOS_REPOSITORY: 'memory',
  });
  const request = active.agents[0]!.request;
  expect(request).toEqual({
    mode: 'brief',
    modelId: selectedId,
    billing: 'subscription',
    memoryRevision: 2,
  });
  expect(() => checkPlanningRequest(project, request)).toThrow();
  for (const change of [
    { mode: 'project' as const },
    { billing: 'metered' as const },
    { memoryRevision: 3 },
    { modelId: SELECTABLE_MODELS[0]!.id },
  ]) {
    expect(() =>
      checkPlanningRequest(active, { ...request, ...change }),
    ).toThrow();
  }
  const unavailable = planningOptions(
    {
      options: options.map((m) => ({ ...m, available: m.id !== selectedId })),
      selectedId,
    },
    profile,
    2,
    {},
  );
  expect(unavailable.agents).toHaveLength(1);
  expect(() => checkPlanningRequest(unavailable, request)).toThrow();
  const picker = planningOptions({ options }, planningProfile(), 2, {});
  expect(picker.choose).toBe(true);
  expect(() => checkPlanningRequest(picker)).toThrow();
  const api = picker.agents.find((a) => a.request.billing === 'metered')!;
  expect(checkPlanningRequest(picker, api.request)).toEqual(api.request);
  expect(() =>
    checkPlanningRequest(picker, { ...api.request, billing: 'subscription' }),
  ).toThrow();
});

it.each([
  CLAUDE_SUBSCRIPTION.id,
  CODEX_SUBSCRIPTION.id,
  SELECTABLE_MODELS[0]!.id,
])(
  'plans with %s without a checkout and cannot authorize execution',
  async (modelId) => {
    const { repo, id } = await fixture();
    const service = new ControlPlaneService(
      repo,
      () => isoTimestamp(new Date().toISOString()),
      (kind, key) => persistenceId(kind, kind + '-' + key),
    );
    vi.spyOn(service, 'getRunModelSettings').mockResolvedValue({
      options,
      selectedId: modelId,
    });
    await repo.saveProjectDocument(id, 'memory', 0, {
      text: 'One list per page',
    });
    const request = planningOptions(
      { options, selectedId: modelId },
      planningProfile(),
      1,
      {},
    ).agents[0]!.request;
    await saveBrief(repo, id, {
      revision: 0,
      key: 'draft',
      brief: 'Task list',
    });
    const planner = vi.fn(async () => ({
      result: { kind: 'proposal' as const, plan: demoPlan },
      usage: { inputTokens: 2, outputTokens: 3 },
    }));
    const generate = () =>
      generateAlpha(
        repo,
        id,
        { revision: 1, key: 'generate' },
        (current) => alphaContext(repo, service, id, current, request),
        planner,
      );
    const record = await generate();
    await generate();
    expect(planner).toHaveBeenCalledTimes(1);
    expect(planner).toHaveBeenCalledWith(
      expect.objectContaining({ modelId }),
      {
        brief: 'Task list',
        memory: 'One list per page',
        available: 3,
        answers: [],
        prior: null,
        reason: null,
      },
      expect.any(AbortSignal),
    );
    expect(record).toMatchObject({
      source: null,
      plannerModelId: modelId,
      expiresAt: null,
      totalMicrodollars: null,
      status: 'proposal',
      plan: demoPlan,
    });
    await expect(
      approveAlpha(repo, service, id, {
        revision: record.revision,
        key: 'approve',
        proposalId: record.id,
      }),
    ).rejects.toMatchObject({ status: 409 });
    expect(await readAlpha(repo, id)).toEqual(record);
  },
);

it('continues one conversation through a failure, replay, retry and revision without granting execution', async () => {
  const { repo, id } = await fixture();
  const modelId = 'claude-code/subscription';
  const context = async () => ({
    source: null,
    modelId,
    memory: '',
    prior: null,
  });
  const usage = { inputTokens: 2, outputTokens: 3 };
  const question = await generateAlpha(
    repo,
    id,
    { key: 'initial', revision: 0, turn: { kind: 'brief', text: 'Task list' } },
    context,
    async () => ({
      result: {
        kind: 'question' as const,
        question: {
          question: 'Sort by?',
          impact: 'Changes the list order.',
          options: [
            { title: 'Date', answer: 'Use date.' },
            { title: 'Name', answer: 'Use name.' },
          ],
        },
      },
      usage,
    }),
  );
  expect(question.status).toBe('question');
  const input = {
    key: 'answer',
    revision: question.revision,
    turn: { kind: 'answer' as const, text: 'Use name.' },
  };
  await expect(
    generateAlpha(repo, id, { ...input, key: 'stale criteria' }, async () => {
      throw new Error('Agent changed');
    }),
  ).rejects.toThrow('Agent changed');
  expect(await readAlpha(repo, id)).toEqual(question);
  const failed = vi.fn(async () => {
    const pending = await readAlpha(repo, id);
    expect(pending).toMatchObject({
      status: 'planning',
      plannerModelId: modelId,
      answers: [{ question: 'Sort by?', answer: 'Use name.' }],
      question: null,
    });
    throw new Error('Claude Code timed out');
  });
  await Promise.allSettled([
    generateAlpha(repo, id, input, context, failed),
    generateAlpha(repo, id, { ...input, key: 'competing' }, context, failed),
  ]);
  const saved = await readAlpha(repo, id);
  expect(saved?.message).toMatch(
    /did not finish in time.*another subscription request/,
  );
  expect(saved?.answers).toHaveLength(1);
  expect(failed).toHaveBeenCalledTimes(1);
  const success = vi.fn(async () => ({
    result: { kind: 'proposal' as const, plan: demoPlan },
    usage,
  }));
  const proposal = await generateAlpha(
    repo,
    id,
    { key: 'retry', revision: saved!.revision },
    context,
    success,
  );
  expect(proposal).toMatchObject({
    status: 'proposal',
    source: null,
    calls: 3,
    approvedId: null,
  });
  const change = {
    key: 'revise',
    revision: proposal.revision,
    turn: { kind: 'revision' as const, text: 'Use a shorter title.' },
  };
  const revision = await generateAlpha(repo, id, change, context, success);
  await generateAlpha(repo, id, change, context, success);
  expect(success).toHaveBeenCalledTimes(2);
  expect(success).toHaveBeenLastCalledWith(
    expect.objectContaining({ modelId }),
    expect.objectContaining({
      previousProposal: demoPlan,
      answers: [
        { question: 'Sort by?', answer: 'Use name.' },
        {
          question: 'What should change in the proposal?',
          answer: 'Use a shorter title.',
        },
      ],
    }),
    expect.any(AbortSignal),
  );
  expect(revision.proposalId).not.toEqual(proposal.proposalId);
  const edited = await generateAlpha(
    repo,
    id,
    {
      key: 'edit',
      revision: revision.revision,
      turn: { kind: 'revision', decision: 0, text: 'Use date.' },
    },
    context,
    success,
  );
  expect(edited.answers).toEqual([
    { question: 'Sort by?', answer: 'Use date.' },
    revision.answers[1],
  ]);
  expect(edited.approvedId).toBeNull();
  expect(await repo.listBacklogs(id)).toEqual([]);
});

import { prepareAlpha } from './alpha-planning';

it('binds a brief to a checked subscription without a second request or a build grant', async () => {
  const { repo, id } = await fixture();
  const modelId = 'claude-code/subscription';
  const planner = vi.fn(async () => ({
    result: { kind: 'proposal' as const, plan: demoPlan },
    usage: { inputTokens: 5, outputTokens: 4 },
  }));
  const proposal = await generateAlpha(
    repo,
    id,
    { revision: 0, key: 'brief', turn: { kind: 'brief', text: 'Local app' } },
    async () => ({ source: null, modelId, memory: '', prior: null }),
    planner,
  );
  const input = {
    revision: proposal.revision,
    proposalId: proposal.id,
    key: 'prepare',
    modelId: source.modelId,
  };
  const context = vi.fn(async () => ({ source, html: '', prior: null }));
  await expect(
    prepareAlpha(
      repo,
      id,
      { ...input, key: 'wrong', proposalId: 'invalid' },
      context,
    ),
  ).rejects.toMatchObject({ status: 409 });
  expect(context).not.toHaveBeenCalled();
  await expect(
    prepareAlpha(repo, id, { ...input, key: 'stale', modelId }, context),
  ).rejects.toMatchObject({ status: 409 });
  await expect(
    prepareAlpha(repo, id, { ...input, key: 'empty' }, async () => ({
      source: null,
      modelId,
      memory: '',
      prior: null,
    })),
  ).rejects.toMatchObject({ status: 409 });
  expect(await readAlpha(repo, id)).toEqual(proposal);
  const { record } = await prepareAlpha(repo, id, input, context);
  expect(record).toMatchObject({
    status: 'proposal',
    plan: proposal.plan,
    brief: proposal.brief,
    answers: proposal.answers,
    calls: 1,
    plannerModelId: modelId,
    approvedId: null,
    source,
    proposalId: record.id,
  });
  expect(record.id).not.toBe(proposal.id);
  expect((await prepareAlpha(repo, id, input, context)).changed).toBe(false);
  expect(planner).toHaveBeenCalledTimes(1);
  expect(await repo.listBacklogs(id)).toHaveLength(0);
});

import { reopenAlpha } from './alpha-revisions';

it('reopens only a stopped first task and requires fresh preparation and approval', async () => {
  const { repo, id, approve, record, service } = await proposal();
  await approve();
  const running = (await readAlpha(repo, id))!;
  const key = persistenceId('backlog', running.backlogId!);
  const queue = (await repo.getBacklog(key))!;
  const [first, second] = await repo.listBacklogItems(key);
  const runId = persistenceId('run', 'failed-first');
  const now = isoTimestamp(new Date().toISOString());
  const retry = { revision: running.revision, key: 'retry', runId };
  await expect(reopenAlpha(repo, id, retry)).rejects.toMatchObject({
    status: 409,
  });
  vi.spyOn(repo, 'getRun').mockResolvedValue({
    id: runId,
    projectId: id,
    status: 'failed',
    pipeline: 'feature',
    configRevisionId: persistenceId('configRevision', source.configId),
    createdAt: now,
    updatedAt: now,
  });
  const failed = {
    ...first!,
    status: 'failed' as const,
    runId,
    attempts: [runId],
  };
  await repo.commitBacklog({
    id: key,
    revision: queue.revision!,
    updatedAt: now,
    status: 'paused',
    pausedReason: 'item_run_failed',
    changes: [failed],
  });
  const { record: paused } = await alphaChange(
    repo,
    id,
    'held',
    { revision: running.revision, key: 'held' },
    () => ({ ...running, status: 'paused' }),
  );
  const request = { ...retry, key: 'new-review', revision: paused.revision };
  await expect(
    reopenAlpha(repo, id, { ...request, key: 'wrong', runId: 'another' }),
  ).rejects.toMatchObject({ status: 409 });
  vi.spyOn(repo, 'listBacklogItems').mockResolvedValueOnce([
    failed,
    { ...second!, status: 'succeeded' },
  ]);
  await expect(
    reopenAlpha(repo, id, { ...request, key: 'partial' }),
  ).rejects.toMatchObject({ status: 409 });
  const { record: next } = await reopenAlpha(repo, id, request);
  expect(next).toMatchObject({
    status: 'proposal',
    previousId: paused.id,
    proposalId: next.id,
    approvedId: null,
    source: null,
    backlogId: null,
    expiresAt: null,
    plan: record.plan,
    answers: record.answers,
    calls: record.calls,
  });
  expect((await reopenAlpha(repo, id, request)).changed).toBe(false);
  await expect(
    approveAlpha(repo, service, id, {
      revision: next.revision,
      key: 'skip',
      proposalId: next.id,
    }),
  ).rejects.toMatchObject({ status: 409 });
  expect((await repo.getBacklog(key))?.status).toBe('paused');
  expect(await repo.listBacklogs(id)).toHaveLength(1);
  const { record: verified } = await prepareAlpha(
    repo,
    id,
    {
      revision: next.revision,
      key: 'verify-again',
      proposalId: next.id,
      modelId: source.modelId,
    },
    async () => ({ source, html: '', prior: null }),
  );
  await approveAlpha(
    repo,
    service,
    id,
    {
      revision: verified.revision,
      key: 'approve-again',
      proposalId: verified.id,
    },
    async () => source,
  );
  const restarted = await readAlpha(repo, id);
  expect(restarted?.status).toBe('running');
  expect(restarted?.backlogId).not.toBe(running.backlogId);
  expect((await repo.getBacklog(key))?.status).toBe('paused');
  expect(await repo.listBacklogs(id)).toHaveLength(2);
});
