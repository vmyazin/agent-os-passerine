import { z } from 'zod';
import type { DomainRepository, ProjectId } from './persistence.js';

export const subscriptionLimitsSchema = z.strictObject({
  tasksPerDay: z.number().int().min(1).max(100),
  attemptsPerTask: z.number().int().min(1).max(5),
  minutesPerAttempt: z.number().int().min(1).max(60),
});
export type SubscriptionLimits = z.infer<typeof subscriptionLimitsSchema>;
export const defaultSubscriptionLimits: SubscriptionLimits = {
  tasksPerDay: 10,
  attemptsPerTask: 2,
  minutesPerAttempt: 15,
};

// Persist a bounded set, not a read/count of paginated history. A competing
// writer must reread before it can spend the last slot. Role replays are free.
const ids = z.array(z.string());
async function reserve(
  repo: DomainRepository,
  project: ProjectId,
  key: string,
  id: string,
  max: number,
) {
  for (let n = 0; n < 20; n++) {
    const doc = await repo.getProjectDocument(project, key);
    const members = doc ? ids.parse(doc.data) : [];
    if (members.includes(id)) return true;
    if (members.length >= max) return false;
    if (
      await repo.saveProjectDocument(project, key, doc?.revision ?? 0, [
        ...members,
        id,
      ])
    )
      return true;
  }
  throw new Error('Subscription limit changed concurrently. Try again.');
}
export async function claimSubscriptionTask(
  repo: DomainRepository,
  project: ProjectId,
  input: {
    taskId: string;
    attempt: string;
    now: string;
    limits: SubscriptionLimits;
  },
) {
  const { taskId, attempt, now, limits } = input;
  const key = 'subscription:attempts:' + taskId;
  const doc = await repo.getProjectDocument(project, key);
  const attempts = doc ? ids.parse(doc.data) : [];
  if (attempts.includes(attempt)) return 'admitted';
  if (attempts.length >= limits.attemptsPerTask) return 'attempt_limit';
  // Reserve the day first. A crash can conservatively hold a slot but
  // retrying the same task recovers it without allowing extra work.
  const day = new Date(now).toISOString().slice(0, 10);
  if (
    !(await reserve(
      repo,
      project,
      'subscription:day:' + day,
      taskId,
      limits.tasksPerDay,
    ))
  )
    return 'daily_limit';
  return (await reserve(repo, project, key, attempt, limits.attemptsPerTask))
    ? 'admitted'
    : 'attempt_limit';
}
