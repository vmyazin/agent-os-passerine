import { it, expect } from 'vitest';
import {
  claimSubscriptionTask,
  defaultSubscriptionLimits,
} from './subscription-limits.js';
import type { DomainRepository, ProjectId } from './persistence.js';

it('counts distinct tasks once across concurrent claims, roles, retries, and midnight', async () => {
  const docs = new Map<string, { revision: number; data: unknown }>();
  const repo = {
    getProjectDocument: async (_: string, k: string) => docs.get(k),
    saveProjectDocument: async (
      _: string,
      k: string,
      r: number,
      data: unknown,
    ) => {
      if ((docs.get(k)?.revision ?? 0) !== r) return false;
      docs.set(k, { revision: r + 1, data });
      return true;
    },
  } as unknown as DomainRepository;
  const claim = (taskId: string, attempt: string, day = '22') =>
    claimSubscriptionTask(repo, 'p' as ProjectId, {
      taskId,
      attempt,
      now: '2026-12-' + day + 'T02:00:00Z',
      limits: { ...defaultSubscriptionLimits, tasksPerDay: 1 },
    });
  const results = await Promise.all([claim('a', '1'), claim('b', '2')]);
  expect(results.sort()).toEqual(['admitted', 'daily_limit']);
  const first = docs.get('subscription:day:2026-12-22')!.data as string[];
  const task = first[0]!;
  expect(await claim(task, task === 'a' ? '1' : '2')).toBe('admitted');
  expect(await claim(task, 'retry')).toBe('admitted');
  expect(await claim(task, 'again')).toBe('attempt_limit');
  expect(await claim('new', 'first', '23')).toBe('admitted');
  expect(await claim(task, 'again', '24')).toBe('attempt_limit');
});
