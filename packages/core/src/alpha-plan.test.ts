import { describe, expect, it } from 'vitest';
import {
  alphaRecordSchema,
  alphaReplySchema,
  parseAlphaPlan,
  orderedTasks,
} from './alpha-plan.js';

const task = {
  id: 'create',
  milestoneId: 'billing',
  journeyIds: ['total'],
  after: [] as string[],
  title: 'Create invoice',
  description: 'Show invoice total',
  path: 'index.html',
  contains: 'Invoice',
};
const journey = {
  id: 'total',
  outcome: 'Sum two items',
  sample: 'Two units at 5',
  steps: [
    { action: 'fill', label: 'Units', value: '2' },
    { action: 'click', label: 'Calculate' },
    { action: 'expect', label: 'Total', value: '10.00' },
  ],
  manual: null,
};
const plan = {
  version: 'alpha-v1',
  summary: 'Invoices',
  assumptions: ['One currency'],
  exclusions: ['Payments'],
  milestones: [
    { id: 'billing', title: 'Record amounts', journeyIds: ['total'] },
  ],
  journeys: [journey],
  tasks: [task],
};

describe('alpha proposal admission', () => {
  it('accepts a fully covered journey in available order', () => {
    expect(parseAlphaPlan(plan, 1)).toEqual(plan);
    expect(
      orderedTasks(
        [
          { id: 'create', after: [] },
          { id: 'total', after: ['create'] },
        ],
        2,
      ),
    ).toBe(true);
  });
  it.each([
    ['duplicate IDs', { tasks: [task, task] }],
    [
      'cycle',
      {
        tasks: [
          { ...task, after: ['b'] },
          { ...task, id: 'b', after: ['create'] },
        ],
      },
    ],
    [
      'unsupported action',
      {
        journeys: [
          { ...journey, steps: [{ action: 'eval', label: 'button' }] },
        ],
      },
    ],
    [
      'missing assertion',
      { journeys: [{ ...journey, steps: journey.steps.slice(0, 2) }] },
    ],
    ['protected file', { tasks: [{ ...task, path: 'test/acceptance/x.js' }] }],
    ['uncovered outcome', { journeys: [journey, { ...journey, id: 'paid' }] }],
    ['unknown dependency', { tasks: [{ ...task, after: ['absent'] }] }],
    [
      'orphan milestone',
      {
        milestones: [...plan.milestones, { ...plan.milestones[0], id: 'pay' }],
      },
    ],
    ['extra command', { command: 'sh' }],
    [
      'over depth',
      { tasks: [1, 2, 3, 4].map((n) => ({ ...task, id: 'task' + String(n) })) },
    ],
  ] as const)('refuses %s', (_, changes) => {
    expect(() => parseAlphaPlan({ ...plan, ...changes }, 3)).toThrow();
  });
});

describe('project questions', () => {
  const context = {
    question: 'How should we price it?',
    impact: 'Pricing affects checkout.',
  };
  const first = { title: 'One payment', answer: 'Use a fixed price.' };
  const second = { title: 'Subscription', answer: 'Charge monthly.' };
  const third = { title: 'Usage', answer: 'Bill per request.' };
  const accepts = (options: unknown[]) =>
    alphaReplySchema.safeParse({
      result: { kind: 'question', question: { ...context, options } },
    }).success;

  it('requires two or three complete, distinct answers', () => {
    expect(accepts([first, second])).toBe(true);
    expect(accepts([first, second, third])).toBe(true);
    expect(accepts([first])).toBe(false);
    expect(
      accepts([
        first,
        second,
        third,
        { title: 'Free', answer: 'Make it free.' },
      ]),
    ).toBe(false);
    expect(accepts([first, { ...second, title: ' ONE payment ' }])).toBe(false);
    expect(accepts([first, { ...second, answer: 'Use a   fixed PRICE' }])).toBe(
      false,
    );
    expect(accepts([first, { ...second, answer: ' ' }])).toBe(false);
  });

  it('keeps old suggestions readable only on saved revisions', () => {
    const question = { ...context, suggestion: 'Use a fixed price.' };
    expect(alphaRecordSchema.shape.question.parse(question)).toEqual(question);
    expect(
      alphaReplySchema.safeParse({ result: { kind: 'question', question } })
        .success,
    ).toBe(false);
  });
});
