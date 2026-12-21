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
export const delegationSchema = z
  .object({
    version: z.literal('delegation-v1'),
    projectId: z.string(),
    backlogId: z.string(),
    revisionId: z.string(),
    repositorySha: z.string().regex(/^[0-9a-f]{40}$/),
    modelId: z.string().min(1),
    command: z.string().min(1),
    perTaskMicrodollars: z.number().int().positive(),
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
    g.perTaskMicrodollars > cfg.budgets.workflowMicrodollars
  )
    throw invalid();
  const chain = asObject(input.chain);
  if (i === 0) {
    if (input.chain !== undefined) throw invalid();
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
  return { grant: g, task, index: i };
}

export function fixedSpecification(task: Delegation['tasks'][number]) {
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
      requirements: [task.description],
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
