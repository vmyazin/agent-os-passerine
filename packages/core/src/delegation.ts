import { isSubscriptionModel } from './model-catalog.js';
import { defaultSubscriptionLimits } from './subscription-limits.js';
import {
  alphaCurrentKey,
  alphaRevisionKey,
  alphaRecordSchema,
  alphaQueueKey,
  isAlphaBacklog,
  alphaBacklogId,
  parseAlphaPlan,
} from './alpha-plan.js';
import { z } from 'zod';
import {
  persistenceId,
  type DomainRepository,
  type WorkflowRun,
  type JsonValue,
} from './persistence.js';
import { normalizeRepositoryPath } from './publication.js';
import { isAcceptanceTestPath } from './acceptance-tests.js';
import { parseAgentOsConfig } from './config.js';

const path = z
  .string()
  .trim()
  .min(1)
  .max(512)
  .refine((value) => {
    try {
      return (
        normalizeRepositoryPath(value) === value &&
        !isAcceptanceTestPath(value) &&
        !value.startsWith('.codex/')
      );
    } catch {
      return false;
    }
  });
export const scopeCheck = z
  .object({
    itemId: z.string().min(1),
    path,
    contains: z.string().trim().min(1).max(256),
  })
  .strict();
const legacyGrant = z
  .object({
    version: z.literal('delegation-v1'),
    projectId: z.string(),
    backlogId: z.string(),
    revisionId: z.string(),
    repositorySha: z.string().regex(/^[0-9a-f]{40}$/),
    modelId: z.string().min(1),
    command: z.string().min(1),
    perTaskMicrodollars: z.number().int().nonnegative(),
    expiresAt: z.iso.datetime(),
    memoryRevision: z.number().int().nonnegative(),
    tasks: z
      .array(
        scopeCheck.extend({
          priorAttempts: z.number().int().nonnegative(),
          title: z.string().min(1),
          description: z.string().min(1).max(2000),
        }),
      )
      .min(1)
      .max(50),
  })
  .strict();
export const alphaGrantSchema = legacyGrant.extend({
  version: z.literal('alpha-delegation-v1'),
  proposalId: z.uuid(),
  totalMicrodollars: z.number().int().nonnegative(),
  parent: z
    .strictObject({ runId: z.string(), sha: z.string(), branch: z.string() })
    .nullable(),
});
export const delegationSchema = z.discriminatedUnion('version', [
  legacyGrant,
  alphaGrantSchema,
]);
export function withinAllowance(count: number, perTask: number, total: number) {
  return (
    [count, perTask, total].every((n) => Number.isSafeInteger(n) && n > 0) &&
    count <= Math.floor(total / perTask)
  );
}
export type Delegation = z.infer<typeof delegationSchema>;
export const delegationRef = z
  .object({
    backlogId: z.string(),
    revision: z.number().int().positive(),
    itemId: z.string(),
  })
  .strict();
export const delegationKey = (id: string) => 'delegation:' + id;
export const asObject = (value: JsonValue | undefined) =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, JsonValue>)
    : undefined;

export function validChanges(
  task: Delegation['tasks'][number],
  changes: readonly { path: string; operation: string; content?: string }[],
) {
  return (
    changes.length === 1 &&
    changes[0]?.path === task.path &&
    changes[0].operation !== 'delete' &&
    changes[0].content?.includes(task.contains) === true
  );
}

// Re-read the grant at dispatch, at resume, before sessions and before
// authorizing publication. Only server-created queue runs carry this link.
export async function delegatedTask(
  repo: DomainRepository,
  run: WorkflowRun,
  now: string,
) {
  const input = asObject(run.input);
  if (input?.delegation === undefined) return undefined;
  const ref = delegationRef.parse(input.delegation);
  const id = persistenceId('backlog', ref.backlogId);
  const [doc, queue, items, config, memory] = await Promise.all([
    repo.getProjectDocument(run.projectId, delegationKey(id)),
    repo.getBacklog(id),
    repo.listBacklogItems(id, { limit: 100 }),
    repo.getLatestConfigRevision(run.projectId),
    repo.getProjectDocument(run.projectId, 'memory'),
  ]);
  const invalid = () =>
    new Error(
      'Delegation changed or expired. Review the milestone and authorize it again.',
    );
  if (
    !doc ||
    doc.revision !== ref.revision ||
    !queue ||
    queue.projectId !== run.projectId ||
    !config
  )
    throw invalid();
  const grant = delegationSchema.safeParse(doc.data);
  if (!grant.success) throw invalid();
  const g = grant.data;
  const i = items.findIndex((item) => item.id === ref.itemId);
  const task = g.tasks[i];
  if (
    !task ||
    g.projectId !== run.projectId ||
    g.backlogId !== id ||
    g.revisionId !== config.id ||
    run.configRevisionId !== config.id ||
    g.repositorySha !== config.repositorySha ||
    input.modelOverride !== g.modelId ||
    g.memoryRevision !== (memory?.revision ?? 0) ||
    !(Date.parse(now) < Date.parse(g.expiresAt)) ||
    items.length !== g.tasks.length ||
    task.title !== input.title ||
    task.description !== input.description ||
    items.some((item, j) => {
      const approved = g.tasks[j];
      return (
        item.id !== approved?.itemId ||
        (item.attempts?.length ?? 0) !==
          approved.priorAttempts + (item.runId ? 1 : 0) ||
        item.title !== approved.title ||
        item.description !== approved.description ||
        (j < i
          ? item.status !== 'succeeded' || !item.runId
          : j === i
            ? item.status !== 'running' ||
              (item.runId !== undefined && item.runId !== run.id)
            : item.status !== 'pending')
      );
    })
  )
    throw invalid();
  const cfg = parseAgentOsConfig(config.config);
  if (
    !cfg.project.localPath ||
    !cfg.verification?.trustedTestCommands?.includes(g.command) ||
    (!isSubscriptionModel(g.modelId) &&
      (g.perTaskMicrodollars <= 0 ||
        g.perTaskMicrodollars > cfg.budgets.workflowMicrodollars))
  )
    throw invalid();
  if (isAlphaBacklog(id) !== (g.version === 'alpha-delegation-v1'))
    throw invalid();
  const requirements: string[] = [];
  if (g.version === 'alpha-delegation-v1') {
    const [current, binding, snapshot, settings] = await Promise.all([
      repo.getProjectDocument(run.projectId, alphaCurrentKey),
      repo.getProjectDocument(run.projectId, alphaQueueKey(id)),
      repo.getProjectDocument(run.projectId, alphaRevisionKey(g.proposalId)),
      repo.getAppSettings(),
    ]);
    const active = alphaRecordSchema.parse(current?.data);
    const approved = alphaRecordSchema.parse(snapshot?.data);
    const source = approved.source;
    const limits = cfg.budgets.subscription ?? defaultSubscriptionLimits;
    if (
      !source ||
      !approved.plan ||
      approved.status !== 'proposal' ||
      approved.id !== g.proposalId ||
      approved.projectId !== run.projectId ||
      active.projectId !== run.projectId ||
      active.approvedId !== g.proposalId ||
      active.backlogId !== id ||
      active.status !== 'running' ||
      binding?.revision !== 1 ||
      asObject(binding.data)?.proposalId !== g.proposalId ||
      alphaBacklogId(g.proposalId) !== id ||
      snapshot?.revision !== 1 ||
      queue.status !== 'active' ||
      (settings?.runModelId && settings.runModelId !== g.modelId) ||
      current?.revision !== active.revision ||
      approved.proposalId !== g.proposalId ||
      source.configSha !== g.repositorySha ||
      source.configId !== g.revisionId ||
      source.memoryRevision !== g.memoryRevision ||
      source.modelId !== g.modelId ||
      source.command !== g.command ||
      source.perTaskMicrodollars !== g.perTaskMicrodollars ||
      approved.expiresAt !== g.expiresAt ||
      approved.totalMicrodollars !== g.totalMicrodollars ||
      source.subscription.tasksPerDay !== limits.tasksPerDay ||
      source.subscription.attemptsPerTask !== limits.attemptsPerTask ||
      source.subscription.minutesPerAttempt !== limits.minutesPerAttempt ||
      (g.parent?.runId ?? null) !== source.parentRunId ||
      (g.parent?.branch ?? null) !== source.parentBranch ||
      (g.parent?.sha ?? g.repositorySha) !== source.sha
    )
      throw invalid();
    const plan = parseAlphaPlan(approved.plan, source.available);
    if (
      plan.tasks.length !== items.length ||
      plan.tasks.some((t, j) => {
        const grantTask = g.tasks[j];
        return (
          !grantTask ||
          grantTask.title !== t.title ||
          grantTask.description !== t.description ||
          grantTask.path !== t.path ||
          grantTask.contains !== t.contains ||
          grantTask.priorAttempts !== 0
        );
      })
    )
      throw invalid();
    // Carry the reviewed examples into the immutable feature spec. A short
    // task description alone can lose exact labels or product exclusions.
    requirements.push(
      'Approved plan: ' + plan.summary,
      'Implement this task only. Use the decisions below as context, with later answers taking precedence. Each example starts fresh. Match click by exact button name and fill by exact accessible label. For expect, provide a unique visible output with aria-label equal to the specified label and exact visible text equal to the expected value. Keep the label outside the value.',
      'The offline preview blocks form submission, storage and network access. Use type="button" with direct click handlers. Do not rely on submit events.',
      ...plan.exclusions.map((x) => 'Out of scope: ' + x),
      ...plan.assumptions.map((x) => 'Assumption: ' + x),
    );
    for (const journey of plan.journeys) {
      if (!plan.tasks[i]!.journeyIds.includes(journey.id)) continue;
      requirements.push(
        'Outcome: ' + journey.outcome,
        'Example: ' + journey.sample,
      );
      if (journey.manual)
        requirements.push(journey.manual.procedure, journey.manual.expected);
      // Four bounded steps per line fit the existing 2,000-character limit.
      for (let start = 0; start < journey.steps.length; start += 4) {
        requirements.push(
          journey.steps
            .slice(start, start + 4)
            .map(
              (step) =>
                step.action +
                ' ' +
                step.label +
                ('value' in step ? ' = ' + step.value : ''),
            )
            .join(' → '),
        );
      }
    }
    // The feature spec allows 100 entries including the task description.
    // Preserve all linked checks before adding the newest complete decisions.
    const pairs = Math.floor((99 - requirements.length) / 2);
    if (pairs > 0) {
      for (const { question, answer } of approved.answers.slice(-pairs))
        requirements.push('Question: ' + question, 'Decision: ' + answer);
    }
  }
  const chain = asObject(input.chain);
  if (i === 0) {
    if (g.version === 'alpha-delegation-v1' && g.parent) {
      const parent = await repo.getRun(persistenceId('run', g.parent.runId));
      const output = asObject(parent?.output);
      if (
        !chain ||
        parent?.projectId !== run.projectId ||
        parent.status !== 'succeeded' ||
        chain.baseRunId !== g.parent.runId ||
        chain.baseCommitSha !== g.parent.sha ||
        chain.baseBranch !== g.parent.branch ||
        output?.publishedCommitSha !== g.parent.sha ||
        output.publishedBranch !== g.parent.branch
      )
        throw invalid();
    } else if (input.chain !== undefined) throw invalid();
  } else {
    const previous = items[i - 1]!.runId!;
    const base = await repo.getRun(persistenceId('run', previous));
    const result = asObject(base?.output);
    const priorRef = asObject(asObject(base?.input)?.delegation);
    if (
      !chain ||
      base?.status !== 'succeeded' ||
      base.projectId !== run.projectId ||
      priorRef?.revision !== ref.revision ||
      priorRef.backlogId !== id ||
      chain.baseRunId !== previous ||
      !chain.baseCommitSha ||
      !chain.baseBranch ||
      chain.baseCommitSha !== result?.publishedCommitSha ||
      chain.baseBranch !== result.publishedBranch
    )
      throw invalid();
  }
  return {
    grant: g,
    task: requirements.length ? { ...task, requirements } : task,
    index: i,
  };
}

export function fixedSpecification(
  task: Delegation['tasks'][number] & { requirements?: string[] },
) {
  const id = 'owner-' + task.itemId.replace(/[^a-zA-Z0-9_-]/g, '-').slice(-60);
  const content =
    "import { readFileSync } from 'node:fs';\nimport assert from 'node:assert/strict';\n" +
    'assert.ok(readFileSync(' +
    JSON.stringify(task.path) +
    ', "utf8").includes(' +
    JSON.stringify(task.contains) +
    '));\n';
  return {
    specification: {
      version: 'feature-spec-v1',
      title: task.title,
      requirements: [task.description, ...(task.requirements ?? [])],
    },
    dod: {
      version: 'definition-of-done-v2',
      criteria: [
        { id, description: task.description, verifier: 'test-report' },
      ],
      acceptanceTests: [
        {
          path: 'test/acceptance/' + id + '.test.mjs',
          mode: '100644',
          content,
        },
      ],
    },
  };
}
