import { expect, it } from 'vitest';
import {
  INSIGHT_LIMITS,
  emptyInsights,
  insightConcern,
  insightsForRun,
  mergeInsightReply,
  reviewInsight,
  type InsightReply,
  type ProjectInsights,
} from './project-insights.js';

const now = '2026-12-23T10:00:00.000Z';
const run = {
  id: 'run:one',
  type: 'run' as const,
  label: 'Export tasks',
  ref: 'one',
  digest: 'd1',
};
const answer = {
  id: 'answer:currency',
  type: 'decision' as const,
  label: 'Which currency?',
  ref: 'plan-a',
  digest: 'eur',
};
let next = 0;
const uuid = () =>
  '00000000-0000-4000-8000-' + String(++next).padStart(12, '0');
const suggestion = (
  text: string,
  extra: Partial<InsightReply['insights'][number]> = {},
) => ({ text, sources: [run.id], replaces: null, conflict: null, ...extra });
const merge = (
  state: ProjectInsights,
  reply: Partial<InsightReply>,
  decisions = '',
  decisionsDigest = 'none',
) =>
  mergeInsightReply(
    state,
    { insights: [], concerns: [], ...reply },
    { sources: [run, answer], decisions, decisionsDigest },
    { modelId: 'codex/chatgpt', now, id: uuid },
  );
const accept = (
  state: ProjectInsights,
  index = 0,
  text = state.items[index]!.text,
  decisions = new Map<string, string>(),
) => {
  const result = reviewInsight(
    state,
    state.items[index]!.id,
    { decision: 'accept', text },
    decisions,
    { by: 'owner', now },
  );
  if (typeof result === 'string') throw new Error(result);
  return result;
};
const none = new Map<string, string>();

it('stores cited suggestions only and gives nothing to a run before review', () => {
  const state = merge(emptyInsights(), {
    insights: [
      suggestion('  Exports use\n semicolons. '),
      suggestion('Uncited claim.', { sources: [] }),
      suggestion('Invented source.', { sources: ['run:unknown'] }),
      suggestion('exports use semicolons'),
      suggestion('x'.repeat(241)),
      suggestion('Deploy with password=correct7horse.'),
      suggestion('The key is [REDACTED].'),
    ],
  });
  expect(state.items).toHaveLength(1);
  expect(state.items[0]).toMatchObject({
    text: 'Exports use semicolons.',
    status: 'suggested',
    sources: [run],
    modelId: 'codex/chatgpt',
  });
  expect(insightsForRun(state, none)).toEqual([]);
  const accepted = accept(state);
  expect(insightsForRun(accepted, none)).toEqual([
    { id: state.items[0]!.id, text: 'Exports use semicolons.' },
  ]);
});

it('does not repeat owner decisions or bring back a dismissed suggestion', () => {
  let state = merge(
    emptyInsights(),
    { insights: [suggestion('Use EUR.'), suggestion('Sort by due date.')] },
    'Keep it accessible.\nUse EUR.',
  );
  expect(state.items.map((item) => item.text)).toEqual(['Sort by due date.']);
  state = reviewInsight(
    state,
    state.items[0]!.id,
    { decision: 'dismiss' },
    none,
    { by: 'owner', now },
  ) as ProjectInsights;
  state = merge(state, { insights: [suggestion('sort by due date')] });
  expect(state.items).toHaveLength(1);
  expect(state.items[0]!.status).toBe('dismissed');
});

it('keeps the model wording and author when the owner edits an insight', () => {
  const state = accept(
    merge(emptyInsights(), { insights: [suggestion('Exports use tabs.')] }),
    0,
    'Exports use commas.',
  );
  expect(state.items[0]).toMatchObject({
    text: 'Exports use commas.',
    original: 'Exports use tabs.',
    reviewedBy: 'owner',
    sources: [run],
  });
  expect(
    merge(state, { insights: [suggestion('Exports use tabs.')] }).items,
  ).toHaveLength(1);
});

it('holds an insight back when its source answer changes, until the owner decides', () => {
  const state = accept(
    merge(emptyInsights(), {
      insights: [suggestion('Prices are in EUR.', { sources: [answer.id] })],
    }),
  );
  expect(insightsForRun(state, new Map([[answer.id, 'eur']]))).toHaveLength(1);
  const changed = new Map([[answer.id, 'usd']]);
  expect(insightConcern(state.items[0]!, state.items, changed)?.reason).toMatch(
    /changed the answer/,
  );
  expect(insightsForRun(state, changed)).toEqual([]);
  const kept = accept(state, 0, undefined, changed);
  expect(insightsForRun(kept, changed)).toHaveLength(1);
  // A different answer later is a new question.
  expect(insightsForRun(kept, new Map([[answer.id, 'gbp']]))).toEqual([]);
});

it('lets a model question an insight but never change or remove it', () => {
  const state = accept(
    merge(emptyInsights(), { insights: [suggestion('Store data locally.')] }),
  );
  const id = state.items[0]!.id;
  const concern = {
    insightId: id,
    source: 'decisions',
    reason: 'You now allow cloud sync.',
  };
  const ignored = merge(state, {
    concerns: [{ ...concern, source: 'run:unknown' }],
  });
  expect(ignored.items[0]!.concern).toBeNull();
  const held = merge(state, { concerns: [concern] }, 'Cloud sync', 'v2');
  expect(held.items[0]).toMatchObject({
    text: 'Store data locally.',
    status: 'active',
    concern: { reason: 'You now allow cloud sync.' },
  });
  expect(insightsForRun(held, none)).toEqual([]);
  const kept = accept(held);
  expect(insightsForRun(kept, none)).toHaveLength(1);
  // The same conflict is settled. Changed decisions can raise it again.
  expect(
    merge(kept, { concerns: [concern] }, 'Cloud sync', 'v2').items[0]!.concern,
  ).toBeNull();
  expect(
    merge(kept, { concerns: [concern] }, 'Cloud only', 'v3').items[0]!.concern,
  ).not.toBeNull();
});

it('asks before replacing an accepted insight and honors either choice', () => {
  const first = accept(
    merge(emptyInsights(), { insights: [suggestion('Page size is 20.')] }),
  );
  const old = first.items[0]!.id;
  const state = merge(first, {
    insights: [suggestion('Page size is 50.', { replaces: old })],
  });
  expect(insightsForRun(state, none)).toEqual([]);
  expect(insightsForRun(accept(state, 1), none).map((i) => i.text)).toEqual([
    'Page size is 50.',
  ]);
  const kept = accept(state, 0);
  expect(insightsForRun(kept, none).map((i) => i.text)).toEqual([
    'Page size is 20.',
  ]);
  expect(kept.items.map((i) => i.status)).toEqual(['active', 'dismissed']);
});

it('marks a suggestion that conflicts with owner decisions', () => {
  const state = merge(
    emptyInsights(),
    {
      insights: [
        suggestion('Sync to the cloud.', {
          conflict: 'Your decisions say local only.',
        }),
      ],
    },
    'Local only',
  );
  expect(state.items[0]!.concern?.reason).toBe(
    'Your decisions say local only.',
  );
});

it('bounds suggestions, active insights and dismissed history', () => {
  let state = emptyInsights();
  for (let i = 0; i < 6; i++)
    state = merge(state, {
      insights: Array.from({ length: 8 }, (_, j) =>
        suggestion(`Rule ${i}-${j}.`),
      ),
    });
  expect(state.items).toHaveLength(INSIGHT_LIMITS.suggested);
  for (let i = 0; i < INSIGHT_LIMITS.active; i++) state = accept(state, i);
  state = merge(state, { insights: [suggestion('One more.')] });
  expect(() => accept(state, INSIGHT_LIMITS.active)).toThrow(/Remove one/);
});

it('refuses a credential typed into an edit', () => {
  const state = merge(emptyInsights(), { insights: [suggestion('Use CI.')] });
  expect(() => accept(state, 0, 'Use token=abcd1234efgh in CI.')).toThrow(
    /credential/,
  );
});
