import { describe, expect, it } from 'vitest';
import {
  scopeCheck,
  withinAllowance,
  validChanges,
  delegatedTask,
  fixedSpecification,
} from './delegation.js';
import type { DomainRepository, WorkflowRun } from './persistence.js';

const task = {
  itemId: 'first',
  title: 'Add a button',
  description: 'Display Save',
  path: 'index.html',
  contains: 'Save',
  priorAttempts: 0,
};
const doc = {
  revision: 1,
  data: {
    version: 'delegation-v1',
    projectId: 'project',
    backlogId: 'queue',
    revisionId: 'revision',
    repositorySha: 'a'.repeat(40),
    modelId: 'codex/chatgpt',
    command: 'node --test',
    perTaskMicrodollars: 1000000,
    expiresAt: '2026-12-21T12:00:00.000Z',
    memoryRevision: 0,
    tasks: [task],
  },
};
function fixture() {
  const grant = structuredClone(doc);
  const run = {
    id: 'run',
    projectId: 'project',
    configRevisionId: 'revision',
    input: {
      title: task.title,
      description: task.description,
      modelOverride: grant.data.modelId,
      delegation: { revision: 1, backlogId: 'queue', itemId: 'first' },
    },
  };
  const item = {
    id: 'first',
    title: task.title,
    description: task.description,
    status: 'running',
    attempts: [] as string[],
  };
  const config = {
    version: 1,
    project: { name: 'demo', localPath: '/work/demo', defaultBranch: 'main' },
    models: { standard: { provider: 'local', model: 'test-model' } },
    agents: { implementer: { model: 'standard' } },
    environments: { default: { runtime: 'process' } },
    pipelines: {
      feature: { steps: [{ id: 'implement', agent: 'implementer' }] },
    },
    policies: {},
    budgets: {
      workflowMicrodollars: 1000000,
      dailyMicrodollars: 10000000,
      concurrency: 2,
    },
    goals: { maxSteps: 3, maxRetries: 2, timeoutMs: 3600000 },
    runtime: { provider: 'local', routing: {} },
    verification: { trustedTestCommands: ['node --test'], registryHosts: [] },
  };
  const repo = {
    getProjectDocument: async (_: unknown, key: string) =>
      key === 'memory' ? undefined : grant,
    getBacklog: async () => ({ projectId: 'project' }),
    listBacklogItems: async () => [item],
    getLatestConfigRevision: async () => ({
      id: 'revision',
      repositorySha: 'a'.repeat(40),
      config,
    }),
  };
  return {
    grant,
    run,
    item,
    check: (time = '2026-12-21T10:00:00.000Z') =>
      delegatedTask(
        repo as unknown as DomainRepository,
        run as unknown as WorkflowRun,
        time,
      ),
  };
}
describe('milestone delegation', () => {
  it('binds an immutable acceptance check to one path and exact text', () => {
    const change = {
      operation: 'update',
      path: task.path,
      content: '<button>Save</button>',
    };
    expect(validChanges(task, [change])).toBe(true);
    expect(validChanges(task, [change, change])).toBe(false);
    expect(validChanges(task, [{ ...change, path: 'other.html' }])).toBe(false);
    expect(validChanges(task, [{ ...change, content: 'save' }])).toBe(false);
    expect(validChanges(task, [{ ...change, operation: 'delete' }])).toBe(
      false,
    );
    expect(
      fixedSpecification({ ...task, contains: '"quoted"' }).dod
        .acceptanceTests[0]?.content,
    ).toContain(JSON.stringify('"quoted"'));
  });
  it.each([
    '../outside',
    'test/acceptance/check.test.mjs',
    '.codex/config.toml',
    '/etc/file',
  ])('refuses %s', (path) => {
    expect(
      scopeCheck.safeParse({ itemId: 'i', path, contains: 'value' }).success,
    ).toBe(false);
  });
  it('accepts the exact scope only until expiration', async () => {
    const state = fixture();
    await expect(state.check()).resolves.toMatchObject({ task });
    await expect(state.check(doc.data.expiresAt)).rejects.toThrow(/Delegation/);
  });
  it.each([
    'attempt',
    'scope',
    'provider',
    'memory',
    'command',
    'budget',
    'revision',
  ])('stops on changed %s', async (key) => {
    const { grant, run, item, check } = fixture();
    switch (key) {
      case 'attempt':
        item.attempts.push('previous');
        break;
      case 'scope':
        item.title = 'new title';
        break;
      case 'provider':
        run.input.modelOverride = 'metered';
        break;
      case 'memory':
        grant.data.memoryRevision++;
        break;
      case 'command':
        grant.data.command = 'pnpm test';
        break;
      case 'budget':
        grant.data.modelId = run.input.modelOverride =
          'anthropic/claude-haiku-4-5';
        grant.data.perTaskMicrodollars++;
        break;
      case 'revision':
        grant.revision++;
        break;
    }
    await expect(check()).rejects.toThrow(/Delegation/);
  });
});

it('requires the whole approved allowance and safe integers', () => {
  expect(withinAllowance(3, 5, 15)).toBe(true);
  expect(withinAllowance(3, 5, 14)).toBe(false);
  expect(withinAllowance(3, 1, Infinity)).toBe(false);
});
it('cannot use a legacy grant for a plan-bound queue', async () => {
  const { run, grant, check } = fixture();
  run.input.delegation.backlogId = grant.data.backlogId =
    'backlog_alpha_legacy';
  await expect(check()).rejects.toThrow('Delegation changed');
});

it('includes the approved examples and exclusions in the worker specification', () => {
  const spec = fixedSpecification({
    ...task,
    requirements: ['Leave out billing', 'Calculate $46.50'],
  });
  expect(spec.specification.requirements).toEqual([
    task.description,
    'Leave out billing',
    'Calculate $46.50',
  ]);
  expect(fixedSpecification(task).specification.requirements).toEqual([
    task.description,
  ]);
});
