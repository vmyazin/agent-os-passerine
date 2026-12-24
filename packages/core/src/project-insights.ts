import { z } from 'zod';
import { REDACTED, containsSecret } from './secrets.js';

// Owner decisions live in the `memory` document, whose revision pins every
// execution grant. Model-derived notes stay in their own document so a
// background update can neither overwrite a decision nor revoke an approval.
export const insightsKey = 'memory:insights';

export const INSIGHT_LIMITS = {
  text: 240,
  perReply: 5,
  suggested: 20,
  active: 20,
  dismissed: 50,
  processed: 300,
  requestsPerDay: 6,
  sourcesPerRequest: 12,
  sourceText: 3000,
} as const;

const line = z.string().trim().min(1).max(INSIGHT_LIMITS.text);
const digest = z.string().min(1).max(64);

export const insightSourceSchema = z.strictObject({
  id: z.string().min(1).max(300),
  type: z.enum(['plan', 'decision', 'run']),
  label: z.string().min(1).max(200),
  /** The run or approved plan revision this evidence belongs to. */
  ref: z.string().min(1).max(200),
  digest,
});
export type InsightSource = z.infer<typeof insightSourceSchema>;

/** `key` names the evidence, so resolving a concern survives a recheck. */
const concernSchema = z.strictObject({
  reason: line,
  key: z.string().min(1).max(400),
});
export type InsightConcern = z.infer<typeof concernSchema>;

export const projectInsightSchema = z.strictObject({
  id: z.uuid(),
  text: line,
  /** The model's wording, kept when the owner edits the insight. */
  original: line,
  status: z.enum(['suggested', 'active', 'dismissed']),
  sources: z.array(insightSourceSchema).min(1),
  modelId: z.string().min(1),
  createdAt: z.iso.datetime(),
  reviewedAt: z.iso.datetime().nullable(),
  reviewedBy: z.string().nullable(),
  replaces: z.uuid().nullable(),
  concern: concernSchema.nullable(),
  resolved: z.array(z.string()),
});
export type ProjectInsight = z.infer<typeof projectInsightSchema>;

export const projectInsightsSchema = z.strictObject({
  version: z.literal('project-insights-v1'),
  /** Standing consent for one named agent. Null means no automatic requests. */
  learning: z
    .strictObject({
      modelId: z.string().min(1),
      billing: z.enum(['subscription', 'metered']),
      enabledBy: z.string(),
      enabledAt: z.iso.datetime(),
    })
    .nullable(),
  items: z.array(projectInsightSchema),
  /** Digest of each source, and of the owner decisions, last read by a model. */
  processed: z.record(z.string(), digest),
  request: z
    .strictObject({
      token: z.uuid(),
      status: z.enum(['running', 'done', 'failed']),
      startedAt: z.iso.datetime(),
      modelId: z.string(),
      /** Digest of the pending material. An unchanged failure is not retried. */
      input: digest,
      message: z.string().nullable(),
      usage: z
        .strictObject({ inputTokens: z.number(), outputTokens: z.number() })
        .nullable(),
    })
    .nullable(),
  day: z.strictObject({ date: z.string(), requests: z.number().int() }),
});
export type ProjectInsights = z.infer<typeof projectInsightsSchema>;

export const emptyInsights = (): ProjectInsights => ({
  version: 'project-insights-v1',
  learning: null,
  items: [],
  processed: {},
  request: null,
  day: { date: '', requests: 0 },
});

// Every field is required because Codex strict output rejects optional ones.
export const insightReplySchema = z.strictObject({
  insights: z
    .array(
      z.strictObject({
        text: z.string(),
        sources: z.array(z.string()),
        replaces: z.string().nullable(),
        conflict: z.string().nullable(),
      }),
    )
    .max(20),
  concerns: z
    .array(
      z.strictObject({
        insightId: z.string(),
        source: z.string(),
        reason: z.string(),
      }),
    )
    .max(40),
});
export type InsightReply = z.infer<typeof insightReplySchema>;

/** What a worker or planner receives. Sources stay in the control plane. */
export const runInsightsSchema = z
  .array(z.strictObject({ id: z.uuid(), text: line }))
  .max(INSIGHT_LIMITS.active);
export type RunInsights = z.infer<typeof runInsightsSchema>;

const normalize = (value: string) =>
  value
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

function clean(value: string) {
  const text = value.replace(/\s+/g, ' ').trim();
  return text &&
    text.length <= INSIGHT_LIMITS.text &&
    !text.includes(REDACTED) &&
    !containsSecret(text)
    ? text
    : undefined;
}

/** Shorten an explanation instead of losing the warning it carries. */
function reasonOf(value: string, fallback: string) {
  return clean(value.trim().slice(0, INSIGHT_LIMITS.text)) ?? fallback;
}

export const decisionsConcernKey = (digest: string) => 'decisions:' + digest;

// Derived on read, so a changed answer or pending replacement takes effect at
// once and disappears with its cause. Nothing has to remember to clear it.
export function insightConcern(
  item: ProjectInsight,
  items: readonly ProjectInsight[],
  currentDecisions: ReadonlyMap<string, string>,
): InsightConcern | null {
  if (item.status === 'dismissed') return null;
  for (const source of item.sources) {
    const latest = currentDecisions.get(source.id);
    const key = source.id + ':' + String(latest);
    if (
      latest !== undefined &&
      latest !== source.digest &&
      !item.resolved.includes(key)
    )
      return { reason: 'You changed the answer this came from.', key };
  }
  if (item.concern) return item.concern;
  const update = items.find(
    (other) => other.status === 'suggested' && other.replaces === item.id,
  );
  return update
    ? {
        reason: 'Newer work suggests an update.',
        key: 'replacement:' + update.id,
      }
    : null;
}

/** Only insights the owner accepted, minus any with an open question. */
export function insightsForRun(
  state: ProjectInsights,
  currentDecisions: ReadonlyMap<string, string>,
): RunInsights {
  return state.items
    .filter(
      (item) =>
        item.status === 'active' &&
        !insightConcern(item, state.items, currentDecisions),
    )
    .slice(0, INSIGHT_LIMITS.active)
    .map(({ id, text }) => ({ id, text }));
}

function trim(items: readonly ProjectInsight[]): ProjectInsight[] {
  const dismissed = items.filter((item) => item.status === 'dismissed');
  const drop = new Set(
    dismissed
      .slice(0, Math.max(0, dismissed.length - INSIGHT_LIMITS.dismissed))
      .map((item) => item.id),
  );
  return items.filter((item) => !drop.has(item.id));
}

/**
 * Applies a model reply to the latest document. The model can add suggestions
 * and raise concerns. It cannot activate, edit, dismiss or remove anything.
 */
export function mergeInsightReply(
  state: ProjectInsights,
  reply: InsightReply,
  sent: {
    readonly sources: readonly InsightSource[];
    readonly decisions: string;
    readonly decisionsDigest: string;
  },
  meta: { readonly modelId: string; readonly now: string; id(): string },
): ProjectInsights {
  const sources = new Map(sent.sources.map((source) => [source.id, source]));
  const conflictKey = decisionsConcernKey(sent.decisionsDigest);
  const live = new Set(
    state.items
      .filter((item) => item.status !== 'dismissed')
      .map((item) => item.id),
  );
  const items = state.items.map((item) => {
    if (!live.has(item.id) || item.concern) return item;
    const raised = reply.concerns.find(
      (concern) =>
        concern.insightId === item.id &&
        (concern.source === 'decisions' || sources.has(concern.source)) &&
        !item.resolved.includes(
          concern.source === 'decisions' ? conflictKey : concern.source,
        ),
    );
    return raised
      ? {
          ...item,
          concern: {
            reason: reasonOf(raised.reason, 'This may be out of date.'),
            key: raised.source === 'decisions' ? conflictKey : raised.source,
          },
        }
      : item;
  });
  // Dismissed text stays known, so a rejected suggestion does not come back.
  const known = new Set([
    ...items.flatMap((item) => [
      normalize(item.text),
      normalize(item.original),
    ]),
    ...sent.decisions.split(/\n|(?<=[.!?])\s+/).map(normalize),
  ]);
  let room = Math.min(
    INSIGHT_LIMITS.perReply,
    INSIGHT_LIMITS.suggested -
      items.filter((item) => item.status === 'suggested').length,
  );
  for (const candidate of reply.insights) {
    if (room <= 0) break;
    const text = clean(candidate.text);
    // An uncited claim cannot be checked, so it is never shown as knowledge.
    const cited = [...new Set(candidate.sources)].flatMap(
      (id) => sources.get(id) ?? [],
    );
    if (!text || !cited.length || known.has(normalize(text))) continue;
    known.add(normalize(text));
    room--;
    items.push({
      id: meta.id(),
      text,
      original: text,
      status: 'suggested',
      sources: cited,
      modelId: meta.modelId,
      createdAt: meta.now,
      reviewedAt: null,
      reviewedBy: null,
      replaces:
        candidate.replaces && live.has(candidate.replaces)
          ? candidate.replaces
          : null,
      concern: candidate.conflict
        ? {
            reason: reasonOf(
              candidate.conflict,
              'This may conflict with your decisions.',
            ),
            key: conflictKey,
          }
        : null,
      resolved: [],
    });
  }
  const processed = Object.entries({
    ...state.processed,
    ...Object.fromEntries(sent.sources.map((s) => [s.id, s.digest])),
    decisions: sent.decisionsDigest,
  });
  return {
    ...state,
    items: trim(items),
    processed: Object.fromEntries(processed.slice(-INSIGHT_LIMITS.processed)),
  };
}

export type InsightReview =
  | { readonly decision: 'accept'; readonly text: string }
  | { readonly decision: 'dismiss' };

/** Returns an error message when the owner has to do something first. */
export function reviewInsight(
  state: ProjectInsights,
  id: string,
  review: InsightReview,
  currentDecisions: ReadonlyMap<string, string>,
  meta: { readonly by: string; readonly now: string },
): ProjectInsights | string {
  const item = state.items.find((candidate) => candidate.id === id);
  if (!item) return 'That insight is no longer available. Refresh the page.';
  const reviewed = { reviewedAt: meta.now, reviewedBy: meta.by };
  if (review.decision === 'dismiss')
    return {
      ...state,
      items: trim([
        ...state.items.filter((candidate) => candidate.id !== id),
        { ...item, ...reviewed, status: 'dismissed', concern: null },
      ]),
    };
  const text = review.text.replace(/\s+/g, ' ').trim();
  if (!text || text.length > INSIGHT_LIMITS.text)
    return `Keep an insight between 1 and ${INSIGHT_LIMITS.text} characters.`;
  if (containsSecret(text))
    return 'This looks like it contains a credential. Remove it before saving.';
  const replaced = item.replaces;
  if (
    state.items.filter(
      (other) =>
        other.status === 'active' && other.id !== id && other.id !== replaced,
    ).length >= INSIGHT_LIMITS.active
  )
    return `A project can use ${INSIGHT_LIMITS.active} insights. Remove one before adding another.`;
  // One decision can settle several concerns, for example a changed answer
  // and a conflict found later. Accepting means the owner has seen them all.
  const resolved = new Set(item.resolved);
  if (item.concern) resolved.add(item.concern.key);
  for (const source of item.sources) {
    const latest = currentDecisions.get(source.id);
    if (latest !== undefined && latest !== source.digest)
      resolved.add(source.id + ':' + latest);
  }
  return {
    ...state,
    items: trim(
      state.items.map((other) => {
        if (other.id === id)
          return {
            ...item,
            ...reviewed,
            text,
            status: 'active' as const,
            concern: null,
            replaces: null,
            resolved: [...resolved],
          };
        // Accepting an update retires the old insight. Keeping the old one
        // declines the update.
        if (
          (other.id === replaced && other.status !== 'dismissed') ||
          (other.replaces === id && other.status === 'suggested')
        )
          return { ...other, ...reviewed, status: 'dismissed' as const };
        return other;
      }),
    ),
  };
}
