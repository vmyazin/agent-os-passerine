import { INSIGHT_LIMITS, MAX_CANONICAL_CONFIG_BYTES } from '@agentos/core';
import { z } from 'zod';

const utf8 = new TextEncoder();

const digest = z.string().trim().min(1).max(256);
const id = z
  .string()
  .trim()
  .min(1)
  .max(128)
  .regex(/^[A-Za-z0-9][A-Za-z0-9._:-]*$/);

export const createRunSchema = z
  .object({
    projectId: id,
    title: z.string().trim().min(1).max(200),
    description: z.string().trim().min(1).max(10_000),
    /**
     * The applied configuration revision's SHA -- required for chained runs
     * too. A chain redirects where the run reads its source from; it does
     * not change which configuration the run executes under.
     */
    repositorySha: z.string().regex(/^[a-f0-9]{40}$/i),
    /** A succeeded run in this project whose published commit this run builds on. */
    baseRunId: id.optional(),
    configDigest: digest,
    modelDigest: digest,
    promptDigest: digest,
    environmentDigest: digest,
    policyDigest: digest,
  })
  .strict();

export const goalCommandCriterionSchema = z
  .object({
    id,
    type: z.literal('command'),
    description: z.string().trim().min(1).max(1_000),
    required: z.boolean().optional(),
    command: z.string().trim().min(1).max(10_000),
  })
  .strict();

export const createGoalRunSchema = createRunSchema
  .extend({ criteria: z.array(goalCommandCriterionSchema).min(1).max(20) })
  .strict()
  .superRefine((value, context) => {
    const ids = new Set<string>();
    for (const [index, criterion] of value.criteria.entries()) {
      if (ids.has(criterion.id))
        context.addIssue({
          code: 'custom',
          path: ['criteria', index, 'id'],
          message: 'goal criterion IDs must be unique',
        });
      ids.add(criterion.id);
    }
  });

export const emptyMutationSchema = z.object({}).strict();
export const approvalDecisionSchema = z.object({ scopeHash: digest }).strict();
export const configurationApplySchema = z
  .object({
    canonicalConfig: z
      .string()
      .min(2)
      .refine(
        (value) => utf8.encode(value).byteLength <= MAX_CANONICAL_CONFIG_BYTES,
        `canonical configuration is too large (maximum ${MAX_CANONICAL_CONFIG_BYTES} bytes)`,
      ),
    digest: z.string().regex(/^[a-f0-9]{64}$/),
    expectedRevision: z.number().int().positive().nullable(),
    expectedDigest: z
      .string()
      .regex(/^[a-f0-9]{64}$/)
      .nullable(),
    projectId: id.optional(),
  })
  .strict()
  .superRefine((value, context) => {
    if ((value.expectedRevision === null) !== (value.expectedDigest === null)) {
      context.addIssue({
        code: 'custom',
        path: ['expectedRevision'],
        message: 'expected revision and digest must both be null or non-null',
      });
    }
  });
export const configurationProjectionSchema = z
  .object({
    canonicalConfig: z.string().optional(),
    projectId: id,
    digest: z.string().regex(/^[a-f0-9]{64}$/),
    revision: z.number().int().positive(),
    appliedAt: z.string(),
    provenance: z
      .object({
        repositorySha: z.string().regex(/^[a-f0-9]{40}$/),
        configDigest: digest,
        modelDigest: digest,
        promptDigest: digest,
        environmentDigest: digest,
        policyDigest: digest,
      })
      .strict(),
  })
  .strict();
export const activeConfigurationSchema = z
  .object({
    active: configurationProjectionSchema.nullable(),
    projectId: id.optional(),
  })
  .strict();

export const configurationQuerySchema = z
  .object({
    projectId: id.optional(),
    repository: z.string().trim().min(1).max(2_048).optional(),
    localPath: z.string().trim().min(1).max(4_096).startsWith('/').optional(),
    name: z.string().trim().min(1).max(200).optional(),
  })
  .strict()
  .refine(
    (value) => Object.values(value).filter((v) => v !== undefined).length <= 1,
    'pass at most one of projectId, repository, localPath, name',
  );
export const inboxReplySchema = z
  .object({
    reply: z.union([
      z.string().trim().min(1).max(10_000),
      z.record(z.string(), z.unknown()),
    ]),
  })
  .strict();

export const createBacklogSchema = z
  .object({
    paused: z.boolean().optional(),
    projectId: id,
    title: z.string().trim().min(1).max(200),
    items: z
      .array(
        z
          .object({
            title: z.string().trim().min(1).max(200),
            description: z.string().trim().min(1).max(10_000),
          })
          .strict(),
      )
      .min(1)
      .max(50),
  })
  .strict();

/**
 * A start request from the browser: no digests and no SHA, because the
 * server resolves those from the project's applied revision. The CLI's
 * createRunSchema keeps requiring them -- a script that pins provenance
 * must keep failing when it goes stale.
 */
export const startProjectRunSchema = z
  .object({
    title: z.string().trim().min(1).max(200),
    description: z.string().trim().min(1).max(10_000),
    pipeline: z.enum(['feature', 'goal']),
    criteria: z.array(goalCommandCriterionSchema).min(1).max(20).optional(),
    baseRunId: id.optional(),
  })
  .strict()
  .refine(
    (value) => value.pipeline === 'goal' || value.criteria === undefined,
    { message: 'criteria belong to a goal run', path: ['criteria'] },
  );

export const previewTargetSchema = z
  .object({
    projectId: id,
    fromRevision: z.number().int().positive().nullable(),
    fromDigest: digest.nullable(),
    repositorySha: z
      .string()
      .regex(/^[a-f0-9]{40}$/)
      .nullable(),
  })
  .strict();

export const configurationPlanSchema = previewTargetSchema
  .extend({
    name: z.string(),
    repository: z.string(),
    branch: z.string(),
    previousSha: z.string().nullable(),
    changeCount: z.number().int().nonnegative(),
    signature: z.string().nullable(),
    changed: z.boolean(),
    changes: z.array(
      z
        .object({
          kind: z.enum(['added', 'removed', 'changed']),
          path: z.string().max(500),
          before: z.string().max(500).optional(),
          after: z.string().max(500).optional(),
        })
        .strict(),
    ),
  })
  .strict();

export const changeBacklogSchema = z
  .object({
    revision: z.number().int().nonnegative(),
    itemId: id,
    change: z.union([
      z
        .object({
          action: z.literal('edit'),
          title: z.string().trim().min(1).max(200),
          description: z.string().trim().min(1).max(10000),
        })
        .strict(),
      z.object({ action: z.enum(['up', 'down', 'skip', 'retry']) }).strict(),
    ]),
  })
  .strict();

export const backlogProjectionSchema = z
  .object({
    id: id,
    projectId: id,
    revision: z.number().int().nonnegative(),
    title: z.string(),
    status: z.enum(['active', 'paused', 'completed']),
    pausedReason: z.string().max(200).optional(),
    items: z.array(
      z
        .object({
          id: id,
          attempts: z.array(z.string()),
          description: z.string(),
          ordinal: z.number().int().positive(),
          title: z.string(),
          status: z.enum([
            'pending',
            'running',
            'succeeded',
            'skipped',
            'failed',
          ]),
          runId: z.string().optional(),
        })
        .strict(),
    ),
    createdAt: z.string(),
    updatedAt: z.string(),
  })
  .strict();

/**
 * A one-time allowance past a budget that stopped a run. Bounded here as well
 * as in the service so an oversized amount is refused before it reaches it.
 */
export const budgetOverrideSchema = z
  .object({
    microdollars: z.number().int().positive().max(100_000_000),
  })
  .strict();

export const runProjectionSchema = z
  .object({
    alphaTask: z.boolean().optional(),
    insights: z.array(z.string()).max(INSIGHT_LIMITS.active).optional(),
    id: id,
    projectId: id,
    pipeline: z.string(),
    status: z.enum([
      'pending',
      'running',
      'waiting',
      'succeeded',
      'failed',
      'cancelled',
    ]),
    input: z
      .object({
        title: z.string().optional(),
        description: z.string().optional(),
      })
      .strict()
      .optional(),
    error: z
      .object({
        code: z.string().optional(),
        message: z.string().optional(),
        details: z.array(z.string()).optional(),
      })
      .strict()
      .optional(),
    goal: z
      .object({
        maxSteps: z.number().int().min(1).max(3),
        currentStep: z.number().int().min(1).max(3),
        criteria: z
          .array(
            z
              .object({
                id: z.string().min(1).max(128),
                description: z.string().max(1_000),
                required: z.boolean(),
              })
              .strict(),
          )
          .max(20),
        latestResults: z
          .array(
            z
              .object({
                criterionId: z.string().min(1).max(128),
                step: z.number().int().min(1).max(3),
                status: z.enum(['passed', 'failed']),
                code: z.string().max(128).optional(),
              })
              .strict(),
          )
          .max(20),
        children: z
          .array(
            z
              .object({
                step: z.number().int().min(1).max(3),
                runId: id,
                status: z
                  .enum([
                    'pending',
                    'running',
                    'waiting',
                    'succeeded',
                    'failed',
                    'cancelled',
                  ])
                  .optional(),
                draftPullRequestUrl: z.url().max(2_048).optional(),
                localBranch: z.string().max(512).optional(),
                localRepositoryUrl: z.string().max(2_048).optional(),
              })
              .strict(),
          )
          .max(3),
      })
      .strict()
      .optional(),
    outcome: z
      .object({
        draftPullRequestUrl: z.string().max(2_048).optional(),
        localBranch: z.string().max(2_048).optional(),
        localRepositoryUrl: z.string().max(2_048).optional(),
        publishedBranch: z.string().max(512).optional(),
        publishedCommitSha: z
          .string()
          .regex(/^[a-f0-9]{40}$/i)
          .optional(),
      })
      .strict()
      .optional(),
    chain: z
      .object({
        baseRunId: id,
        baseBranch: z.string().max(512),
        baseCommitSha: z.string().regex(/^[a-f0-9]{40}$/i),
      })
      .strict()
      .optional(),
    createdAt: z.string(),
    updatedAt: z.string(),
    repositorySha: z.string(),
    configDigest: z.string(),
    modelDigest: z.string(),
    promptDigest: z.string(),
    environmentDigest: z.string(),
    policyDigest: z.string(),
    steps: z.array(
      z
        .object({
          id: id,
          stepKey: z.string(),
          attempt: z.number(),
          status: z.string(),
          model: z.string().max(120).optional(),
          // The per-step activity the run page renders. Absent here until a
          // response carried a run that had actually executed a step, which
          // made every such response fail its own output contract.
          progress: z.array(
            z
              .object({
                eventId: id,
                phase: z.string(),
                message: z.string(),
                occurredAt: z.string(),
              })
              .strict(),
          ),
        })
        .strict(),
    ),
    timeline: z.array(
      z
        .object({
          eventId: id,
          sequence: z.number(),
          type: z.string(),
          payload: z
            .object({
              approvalId: z.string().optional(),
              scopeHash: z.string().optional(),
              messageId: z.string().optional(),
              status: z.string().optional(),
              decision: z.string().optional(),
              message: z.string().optional(),
              summary: z.string().optional(),
              details: z.array(z.string()).optional(),
              options: z.array(z.string()).optional(),
            })
            .strict()
            .optional(),
          occurredAt: z.string(),
        })
        .strict(),
    ),
  })
  .strict();

export const projectListProjectionSchema = z
  .object({
    id,
    name: z.string().max(120),
    binding: z.string().max(4_096),
    latestRevision: z.number().int().positive().optional(),
    configDigest: z
      .string()
      .regex(/^[a-f0-9]{64}$/)
      .optional(),
    lastRunStatus: z
      .enum([
        'pending',
        'running',
        'waiting',
        'succeeded',
        'failed',
        'cancelled',
      ])
      .optional(),
    lastRunAt: z.string().optional(),
    runCount: z.number().int().min(0),
    updatedAt: z.string(),
  })
  .strict();

export const projectSourceImportInputSchema = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('github'),
      repositoryUrl: z.string().trim().min(1).max(2_048),
    })
    .strict(),
  z
    .object({
      kind: z.literal('local'),
      localPath: z.string().trim().min(1).max(4_096).startsWith('/'),
      defaultBranch: z.string().trim().min(1).max(255).optional(),
    })
    .strict(),
]);

export const projectSourceInspectionSchema = z
  .object({
    kind: z.enum(['github', 'local']),
    sourceKey: z.string().min(1).max(4_096),
    canonicalLocation: z.string().min(1).max(4_096),
    suggestedName: z.string().min(1).max(200),
    defaultBranch: z.string().min(1).max(255),
    headSha: z.string().regex(/^[0-9a-f]{40}$/),
    publisherReady: z.boolean().optional(),
    briefAgents: z
      .array(
        z.strictObject({
          label: z.string(),
          modelId: z.string(),
          billing: z.enum(['subscription', 'metered']),
        }),
      )
      .optional(),
  })
  .strict();

const projectSourceCommon = {
  projectId: id,
  sourceKey: z.string().min(1).max(4_096),
  defaultBranch: z.string().min(1).max(255),
  createdAt: z.string(),
  updatedAt: z.string(),
};

export const projectSourceSchema = z.discriminatedUnion('kind', [
  z
    .object({
      ...projectSourceCommon,
      kind: z.literal('github'),
      repositoryUrl: z.string().url().max(2_048),
      owner: z.string().min(1).max(100),
      name: z.string().min(1).max(100),
      repositoryId: z.number().int().positive().safe(),
      readerInstallationId: z.number().int().positive().safe(),
      publisherInstallationId: z.number().int().positive().safe().optional(),
    })
    .strict(),
  z
    .object({
      ...projectSourceCommon,
      kind: z.literal('local'),
      localPath: z.string().min(1).max(4_096).startsWith('/'),
    })
    .strict(),
]);

export const projectSourceImportResultSchema = z
  .object({
    project: z
      .object({
        id,
        name: z.string().min(1).max(200),
        repository: z.string().max(4_096).optional(),
        createdAt: z.string(),
        updatedAt: z.string(),
      })
      .strict(),
    source: projectSourceSchema,
    created: z.boolean(),
  })
  .strict();

export const directoryPickerRequestSchema = z.object({}).strict();

export const directoryPickerResultSchema = z.discriminatedUnion('status', [
  z
    .object({
      status: z.literal('selected'),
      path: z.string().min(1).max(4_096).startsWith('/'),
    })
    .strict(),
  z.object({ status: z.literal('cancelled') }).strict(),
]);

/**
 * A preview of the code one run delivered, running on the operator's own
 * machine. `no_server` is a success, not a failure: the branch is checked out
 * and the hint says what to do with it, there is simply nothing to open.
 */
export const runPreviewSchema = z
  .object({
    runId: id,
    branch: z.string().min(1).max(255),
    worktree: z.string().min(1).max(4_096),
    url: z.string().url().max(2_048).optional(),
    script: z.string().min(1).max(128).optional(),
    startedAt: z.string(),
    status: z.enum(['running', 'no_server']),
    hint: z.string().max(2_000).optional(),
    rootStatus: z.number().int().min(100).max(599).optional(),
  })
  .strict();

export const runPreviewStoppedSchema = z
  .object({ stopped: z.literal(true) })
  .strict();

export const commitPageSchema = z
  .object({
    items: z
      .array(
        z
          .object({
            sha: z.string().regex(/^[0-9a-f]{40}$/),
            subject: z.string().max(500),
            authorName: z.string().min(1).max(200),
            committedAt: z.string(),
            url: z.string().url().max(4_096).optional(),
          })
          .strict(),
      )
      .max(25),
    nextCursor: z.string().min(1).max(2_048).optional(),
  })
  .strict();

export const projectDetailProjectionSchema = projectListProjectionSchema.extend(
  {
    workflowBudgetMicrodollars: z.number().int().positive().optional(),
    dailyBudgetMicrodollars: z.number().int().positive().optional(),
    appliedSha: z
      .string()
      .regex(/^[0-9a-f]{40}$/)
      .optional(),
    headSha: z
      .string()
      .regex(/^[0-9a-f]{40}$/)
      .optional(),
    drifted: z.boolean().optional(),
    source: z
      .object({
        kind: z.enum(['github', 'local']),
        location: z.string().min(1).max(4_096),
        defaultBranch: z.string().min(1).max(255),
        publisherReady: z.boolean().optional(),
      })
      .strict()
      .optional(),
    recentRuns: z.array(runProjectionSchema),
  },
);

export const approvalSchema = z
  .object({
    id,
    runId: id,
    scopeHash: z.string(),
    scopePreview: z.string(),
    status: z.enum(['pending', 'consumed', 'expired']),
    createdAt: z.string(),
    expiresAt: z.string(),
    consumedAt: z.string().optional(),
    summary: z
      .object({
        title: z.string().max(500).optional(),
        requirements: z.array(z.string().max(500)).max(20).optional(),
        criteria: z
          .array(
            z
              .object({
                id: z.string().max(500),
                description: z.string().max(500),
              })
              .strict(),
          )
          .max(20)
          .optional(),
        acceptanceTests: z
          .array(
            z
              .object({
                path: z.string().max(1_024),
                content: z.string().max(8_000),
              })
              .strict(),
          )
          .max(20)
          .optional(),
      })
      .strict()
      .optional(),
  })
  .strict();

export const inboxMessageSchema = z
  .object({
    id,
    runId: id,
    stepRunId: id.optional(),
    status: z.enum(['pending', 'replied']),
    body: z
      .object({
        text: z.string().optional(),
        question: z.string().optional(),
        message: z.string().optional(),
        answer: z.string().optional(),
        options: z.array(z.string()).optional(),
      })
      .strict(),
    reply: z
      .object({
        text: z.string().optional(),
        question: z.string().optional(),
        message: z.string().optional(),
        answer: z.string().optional(),
        options: z.array(z.string()).optional(),
      })
      .strict()
      .optional(),
    createdAt: z.string(),
    repliedAt: z.string().optional(),
  })
  .strict();

export const inboxListingSchema = z
  .object({
    messages: z.array(inboxMessageSchema),
    approvals: z.array(approvalSchema),
  })
  .strict();

export const inboxCountSchema = z
  .object({ count: z.number().int().nonnegative().safe() })
  .strict();

export const activeRunCountSchema = inboxCountSchema;

export function idempotencyKey(request: Request): string {
  const key = request.headers.get('idempotency-key')?.trim();
  if (!key || key.length > 200) {
    throw Object.assign(new Error('Idempotency-Key header is required'), {
      code: 'idempotency_key_required',
      status: 400,
    });
  }
  return key;
}

export function boundedPathId(value: string): string {
  const parsed = id.safeParse(value);
  if (!parsed.success) {
    throw Object.assign(new Error('path identifier is invalid'), {
      code: 'validation_error',
      status: 422,
    });
  }
  return parsed.data;
}

export function allowedQuery(
  request: Request,
  allowed: readonly string[],
): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [key, value] of new URL(request.url).searchParams) {
    if (!allowed.includes(key) || key in result) {
      throw Object.assign(new Error('query parameters are not supported'), {
        code: 'validation_error',
        status: 422,
      });
    }
    result[key] = value;
  }
  return result;
}

export function assertNoQuery(request: Request): void {
  if ([...new URL(request.url).searchParams].length !== 0) {
    throw Object.assign(new Error('query parameters are not supported'), {
      code: 'validation_error',
      status: 422,
    });
  }
}
