import {
  defaultSubscriptionLimits,
  subscriptionLimitsSchema,
} from './subscription-limits.js';
import { z } from 'zod';

const id = z.string().regex(/^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/);
const short = z.string().trim().min(1).max(200);
const text = z.string().trim().min(1).max(1000);
const unique = (ids: string[]) => new Set(ids).size === ids.length;
const refs = z.array(id).max(20);
const ids = refs.min(1);
// Codex strict output supports anyOf. Literal tags keep each variant exclusive.
const step = z.union([
  z.strictObject({ action: z.literal('fill'), label: short, value: short }),
  z.strictObject({ action: z.literal('click'), label: short }),
  z.strictObject({ action: z.literal('expect'), label: short, value: short }),
]);
export const alphaJourneySchema = z.strictObject({
  id,
  outcome: text,
  sample: text,
  steps: z.array(step).max(20),
  manual: z.strictObject({ procedure: text, expected: text }).nullable(),
});
export const alphaPlanSchema = z.strictObject({
  version: z.literal('alpha-v1'),
  summary: text,
  assumptions: z.array(text).max(12),
  exclusions: z.array(text).max(12),
  journeys: z.array(alphaJourneySchema).min(1).max(10),
  milestones: z
    .array(z.strictObject({ id, title: short, journeyIds: ids }))
    .min(1)
    .max(10),
  tasks: z
    .array(
      z.strictObject({
        id,
        milestoneId: id,
        journeyIds: ids,
        after: refs,
        title: short,
        description: text,
        path: z.literal('index.html'),
        contains: z.string().trim().min(1).max(256),
      }),
    )
    .min(1)
    .max(20),
});
export type AlphaPlan = z.infer<typeof alphaPlanSchema>;
export type AlphaJourney = z.infer<typeof alphaJourneySchema>;

export function orderedTasks(
  tasks: readonly { id: string; after: readonly string[] }[],
  available: number,
) {
  const seen = new Set<string>();
  if (
    !Number.isSafeInteger(available) ||
    !tasks.length ||
    tasks.length > available
  )
    return false;
  for (const task of tasks) {
    if (
      seen.has(task.id) ||
      !unique([...task.after]) ||
      task.after.some((parent) => !seen.has(parent))
    )
      return false;
    seen.add(task.id);
  }
  return true;
}

// Keep the transport schema JSON-compatible. Cross-record invariants are
// checked at every trust boundary, including reads from saved proposals.
export function parseAlphaPlan(input: unknown, available: number): AlphaPlan {
  const plan = alphaPlanSchema.parse(input);
  const { journeys, milestones, tasks } = plan;
  if (tasks.length > available)
    throw new Error(
      'This plan exceeds the remaining delivery depth. Narrow the scope or merge the previous work.',
    );
  if (!orderedTasks(tasks, available))
    throw new Error('Tasks require unique IDs and earlier prerequisites.');
  const required = journeys.map((j) => j.id);
  if (!unique(required) || !unique(milestones.map((m) => m.id)))
    throw new Error('Duplicate journey or milestone.');
  for (const j of journeys) {
    if (
      j.manual
        ? j.steps.length > 0
        : !j.steps.some((s) => s.action === 'expect')
    )
      throw new Error(
        'Each journey needs an observable assertion or a manual test.',
      );
    if (!tasks.some((t) => t.journeyIds.includes(j.id)))
      throw new Error('Uncovered journey: ' + j.id);
  }
  for (const m of milestones) {
    if (
      !unique(m.journeyIds) ||
      m.journeyIds.some(
        (j) =>
          !required.includes(j) ||
          !tasks.some(
            (t) => t.milestoneId === m.id && t.journeyIds.includes(j),
          ),
      )
    )
      throw new Error(
        'Milestone is missing a task or references an unknown journey.',
      );
  }
  for (const t of tasks) {
    const m = milestones.find((m) => m.id === t.milestoneId);
    if (
      !m ||
      !unique(t.journeyIds) ||
      t.journeyIds.some((j) => !m.journeyIds.includes(j))
    )
      throw new Error('Unknown milestone or journey in task.');
  }
  return plan;
}
export const alphaCurrentKey = 'alpha:current';
export const alphaRevisionKey = (id: string) => 'alpha:revision:' + id;
export const alphaQueueKey = (id: string) => 'alpha:queue:' + id;
export const alphaBacklogId = (id: string) => 'backlog_alpha_' + id;
export const isAlphaBacklog = (id: string) => id.startsWith('backlog_alpha_');

// The first option is the recommendation. Only the UI adds free entry.
const questionOption = z.strictObject({
  title: z.string().trim().min(1).max(80),
  answer: text,
});
const normalizeOption = (value: string) =>
  value
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/[.!?]+$/, '');
export const alphaQuestionSchema = z.strictObject({
  question: text,
  impact: text,
  options: z
    .array(questionOption)
    .min(2)
    .max(3)
    .refine(
      (options) =>
        unique(options.map((o) => normalizeOption(o.title))) &&
        unique(options.map((o) => normalizeOption(o.answer))),
      'Give each choice a distinct title and answer.',
    ),
});
// Pending and historical revisions predate selectable answers. Never accept
// that older shape in a new model reply or spend another call to upgrade it.
const savedQuestionSchema = z.union([
  alphaQuestionSchema,
  z.strictObject({ question: text, impact: text, suggestion: text }),
]);
export const alphaReplySchema = z.strictObject({
  result: z.union([
    z.strictObject({
      kind: z.literal('question'),
      question: alphaQuestionSchema,
    }),
    z.strictObject({ kind: z.literal('proposal'), plan: alphaPlanSchema }),
    z.strictObject({ kind: z.literal('blocked'), reason: text }),
  ]),
});
export type AlphaReply = z.infer<typeof alphaReplySchema>['result'];

const sha = z.string().regex(/^[0-9a-f]{40}$/);
export const alphaSourceSchema = z.strictObject({
  configId: z.string(),
  configSha: sha,
  sha,
  branch: z.string(),
  memoryRevision: z.number().int(),
  memory: z.string(),
  command: z.enum(['node --test', 'pnpm test', 'npm test']),
  modelId: z.enum(['codex/chatgpt', 'claude-code/subscription']),
  subscription: subscriptionLimitsSchema.default(defaultSubscriptionLimits),
  perTaskMicrodollars: z.number().int().nonnegative(),
  dailyMicrodollars: z.number().int().nonnegative(),
  available: z.number().int().nonnegative(),
  parentRunId: z.string().nullable(),
  parentBranch: z.string().nullable(),
});
export type AlphaSource = z.infer<typeof alphaSourceSchema>;

export const alphaDiscoveryKey = (runId: string) => 'alpha:discovery:' + runId;
export const alphaDiscoverySchema = z.strictObject({
  reason: text,
  suggestion: text,
});
export type AlphaDiscovery = z.infer<typeof alphaDiscoverySchema>;
export const alphaBriefSchema = z.string().min(1).max(4000);

// Model requests time out after 125 seconds. Past this window the process that
// reserved the request is gone, so the owner may explicitly send another.
export const alphaRequestExpired = (updatedAt: string, now = Date.now()) =>
  now - Date.parse(updatedAt) > 150000;

const alphaRecordFields = z.strictObject({
  projectId: z.string(),
  revision: z.number().int().positive(),
  id: z.uuid(),
  previousId: z.uuid().nullable(),
  updatedAt: z.iso.datetime(),
  status: z.enum([
    // A repository brief was requested and none has been saved yet. A message
    // means that request ended without one.
    'drafting',
    'draft',
    'planning',
    'question',
    'proposal',
    'activating',
    'authorized',
    'running',
    'paused',
    'verifying',
    'failed',
    'manual',
    'ready',
    'accepted',
    'discarded',
  ]),
  discovery: alphaDiscoverySchema.nullable().default(null),
  brief: z.string().max(4000),
  // Attribution only. The imported revision is never a verified execution source.
  briefOrigin: z
    .strictObject({
      sha,
      paths: z.array(z.string().min(1).max(220)).min(1).max(8),
      modelId: z.string().min(1),
      edited: z.boolean().default(false),
    })
    .nullable()
    .default(null),
  answers: z.array(z.strictObject({ question: text, answer: text })),
  question: savedQuestionSchema.nullable(),
  plan: alphaPlanSchema.nullable(),
  // Brief-only proposals have a planner, but no verified execution source.
  // Older revisions identify the agent through source.modelId alone.
  plannerModelId: z.string().min(1).nullable().default(null),
  source: alphaSourceSchema.nullable(),
  proposalId: z.uuid().nullable(),
  approvedId: z.uuid().nullable(),
  backlogId: z.string().nullable(),
  replaces: z.uuid().nullable(),
  reason: z.string().nullable(),
  message: z.string().nullable(),
  expiresAt: z.iso.datetime().nullable(),
  totalMicrodollars: z.number().int().nonnegative().nullable(),
  calls: z.number().int().nonnegative(),
  usage: z
    .strictObject({ inputTokens: z.number(), outputTokens: z.number() })
    .nullable(),
  evidenceId: z.uuid().nullable(),
  finalSha: sha.nullable(),
  finalRunId: z.string().nullable(),
});
export const alphaRecordSchema = alphaRecordFields.refine(
  ({ brief, status }) =>
    brief !== '' || status === 'drafting' || status === 'discarded',
  'A saved brief cannot be empty.',
);
export type AlphaRecord = z.infer<typeof alphaRecordSchema>;
export type AlphaDecision = {
  projectId: string;
  message: string;
  revision: number;
};
export function alphaDecision(data: unknown): AlphaDecision | undefined {
  const parsed = alphaRecordSchema.safeParse(data);
  if (!parsed.success) return;
  const { status, projectId, revision, question, message, replaces } =
    parsed.data;
  const label =
    status === 'question'
      ? question?.question
      : status === 'proposal'
        ? replaces
          ? 'Review proposed scope change'
          : 'Review proposed alpha'
        : status === 'manual'
          ? 'Needs your test'
          : status === 'ready'
            ? 'Review the verified alpha'
            : status === 'failed' || status === 'paused'
              ? message || 'Review paused alpha'
              : null;
  return label ? { projectId, message: label, revision } : undefined;
}
