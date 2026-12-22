import { z } from 'zod';

const id = z.string().regex(/^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/);
const short = z.string().trim().min(1).max(200);
const text = z.string().trim().min(1).max(1000);
const unique = (ids: string[]) => new Set(ids).size === ids.length;
const refs = z.array(id).max(20);
const ids = refs.min(1);
const step = z.discriminatedUnion('action', [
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
