import {
  alphaJourneySchema,
  alphaPlanSchema,
  alphaQuestionSchema,
  parseAlphaPlan,
  type AlphaPlan,
  type AlphaReply,
} from '@agentos/core';
import { z } from 'zod';

// Review-only proposals have no execution graph to preserve. Each check belongs
// to the task it describes. The model supplies behavior, never cross-references.
const fields = alphaPlanSchema.shape;
const task = fields.tasks.element;
const journey = alphaJourneySchema.shape;
const check = alphaJourneySchema.pick({ outcome: true, sample: true }).extend({
  test: z.union([
    journey.manual.unwrap(),
    z.strictObject({
      steps: journey.steps.max(19),
      // Automated checks always end in an observable assertion.
      expect: z.strictObject({
        label: task.shape.title,
        value: task.shape.title,
      }),
    }),
  ]),
});
const briefTask = task
  .pick({ title: true, description: true, contains: true })
  .extend({
    checks: z.array(check).min(1).max(3),
  });
const briefPlan = alphaPlanSchema
  .pick({ summary: true, assumptions: true, exclusions: true })
  .extend({
    title: fields.milestones.element.shape.title,
    tasks: z.array(briefTask).min(1).max(3),
  });

export const briefReplySchema = z.strictObject({
  result: z.union([
    z.strictObject({
      kind: z.literal('question'),
      question: alphaQuestionSchema,
    }),
    z.strictObject({ kind: z.literal('blocked'), reason: fields.summary }),
    z.strictObject({ kind: z.literal('proposal'), plan: briefPlan }),
  ]),
});

export function parseBriefReply(data: unknown, available: number): AlphaReply {
  const { result } = briefReplySchema.parse(data);
  if (result.kind !== 'proposal') return result;
  const { title, summary, assumptions, exclusions } = result.plan;
  const journeys: AlphaPlan['journeys'] = [];
  const tasks = result.plan.tasks.map(({ checks, ...work }, i) => {
    const journeyIds = checks.map(({ test, ...details }) => {
      const id = 'check-' + (journeys.length + 1);
      journeys.push(
        'expect' in test
          ? {
              ...details,
              id,
              steps: [...test.steps, { action: 'expect', ...test.expect }],
              manual: null,
            }
          : { ...details, id, steps: [], manual: test },
      );
      return id;
    });
    return {
      ...work,
      id: 'task-' + (i + 1),
      path: 'index.html',
      after: i ? ['task-' + i] : [],
      milestoneId: 'proposal',
      journeyIds,
    };
  });
  const plan = parseAlphaPlan(
    {
      version: 'alpha-v1',
      summary,
      assumptions,
      exclusions,
      tasks,
      journeys,
      milestones: [
        { id: 'proposal', title, journeyIds: journeys.map((j) => j.id) },
      ],
    },
    available,
  );
  return { kind: 'proposal', plan };
}
