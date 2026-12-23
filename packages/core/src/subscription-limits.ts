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
const dayKey = (now: string) =>
  'subscription:day:' + new Date(now).toISOString().slice(0, 10);
const hold = (task: string) => 'hold:' + task;
export async function remainingSubscriptionTasks(
  repo: DomainRepository,
  project: ProjectId,
  limits: SubscriptionLimits,
  now = new Date().toISOString(),
) {
  const doc = await repo.getProjectDocument(project, dayKey(now));
  return Math.max(
    0,
    limits.tasksPerDay - (doc ? ids.parse(doc.data).length : 0),
  );
}

// A hold competes for the same slot as ordinary work, but only worker
// admission converts it into usage. Withdrawal cannot refund a started task.
async function updateMembers(
  repo: DomainRepository,
  project: ProjectId,
  key: string,
  change: (members: string[]) => string[] | false,
) {
  for (let n = 0; n < 20; n++) {
    const doc = await repo.getProjectDocument(project, key);
    const members = doc ? ids.parse(doc.data) : [];
    const next = change(members);
    if (!next) return false;
    if (
      next === members ||
      (await repo.saveProjectDocument(project, key, doc?.revision ?? 0, next))
    )
      return true;
  }
  throw new Error('Subscription limit changed concurrently. Try again.');
}
export function reserveSubscriptionTasks(
  repo: DomainRepository,
  project: ProjectId,
  tasks: string[],
  limits: SubscriptionLimits,
  now: string,
) {
  return updateMembers(repo, project, dayKey(now), (members) => {
    const missing = [...new Set(tasks)].filter(
      (t) => !members.includes(t) && !members.includes(hold(t)),
    );
    if (members.length + missing.length > limits.tasksPerDay) return false;
    return missing.length ? [...members, ...missing.map(hold)] : members;
  });
}
export function releaseSubscriptionHolds(
  repo: DomainRepository,
  project: ProjectId,
  tasks: string[],
  now: string,
) {
  const holds = new Set(tasks.map(hold));
  return updateMembers(repo, project, dayKey(now), (members) =>
    members.some((t) => holds.has(t))
      ? members.filter((t) => !holds.has(t))
      : members,
  );
}
function reserve(
  repo: DomainRepository,
  project: ProjectId,
  key: string,
  id: string,
  max: number,
) {
  return updateMembers(repo, project, key, (members) => {
    if (members.includes(id)) return members;
    if (members.includes(hold(id)))
      return members.map((t) => (t === hold(id) ? id : t));
    return members.length >= max ? false : [...members, id];
  });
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

  if (!(await reserve(repo, project, dayKey(now), taskId, limits.tasksPerDay)))
    return 'daily_limit';
  return (await reserve(repo, project, key, attempt, limits.attemptsPerTask))
    ? 'admitted'
    : 'attempt_limit';
}
