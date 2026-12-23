import { z } from 'zod';
import { INSIGHT_LIMITS, scopeCheck } from '@agentos/core';
import {
  controlPlaneService,
  insightDependencies,
} from '../../../src/application/runtime';
import {
  checkInsights,
  saveInsightReview,
  setLearning,
} from '../../../src/application/project-insights';
import {
  requestChange,
  saveMemory,
} from '../../../src/application/supervision';
import { repositoryFromEnv } from '../../../src/persistence/repository-factory';
import { handleApi } from '../../../src/http/api';
import { requireSessionAuthentication } from '../../../src/http/authenticated';

const id = z.string().min(1).max(128);
const body = z.discriminatedUnion('action', [
  z
    .object({
      action: z.literal('insight-learning'),
      projectId: id,
      // Null withdraws consent. A named agent authorizes later requests.
      agent: z
        .strictObject({
          modelId: z.string().min(1).max(255),
          billing: z.enum(['subscription', 'metered']),
        })
        .nullable(),
    })
    .strict(),
  z.object({ action: z.literal('insight-check'), projectId: id }).strict(),
  z
    .object({
      action: z.literal('insight-review'),
      projectId: id,
      insightId: z.uuid(),
      seen: z.string().max(INSIGHT_LIMITS.text),
      review: z.discriminatedUnion('decision', [
        z.strictObject({
          decision: z.literal('accept'),
          text: z.string().trim().min(1).max(INSIGHT_LIMITS.text),
        }),
        z.strictObject({ decision: z.literal('dismiss') }),
      ]),
    })
    .strict(),
  z
    .object({
      action: z.literal('memory'),
      projectId: id,
      revision: z.number().int().nonnegative(),
      text: z.string().trim().max(4000),
    })
    .strict(),
  z
    .object({
      action: z.literal('feedback'),
      runId: id,
      sha: z.string().regex(/^[a-f0-9]{40}$/),
      text: z.string().trim().min(1).max(4000),
      key: z.uuid(),
    })
    .strict(),
  z
    .object({
      action: z.literal('grant'),
      id,
      revision: z.number().int().nonnegative(),
      options: z
        .object({
          modelId: id,
          configId: id,
          command: z.string().min(1).max(2000),
          expiresAt: z.iso.datetime(),
          memoryRevision: z.number().int().nonnegative(),
          perTaskMicrodollars: z.number().int().nonnegative().default(0),
          checks: z.array(scopeCheck).min(1).max(50),
        })
        .strict()
        .nullable(),
    })
    .strict(),
]);
export function POST(request: Request) {
  return handleApi(
    request,
    { authorize: () => requireSessionAuthentication(request), body },
    async (input) => {
      const repo = repositoryFromEnv(),
        service = controlPlaneService();
      switch (input.action) {
        case 'insight-learning':
          return setLearning(
            repo,
            input.projectId,
            input.agent,
            requireSessionAuthentication(request).login,
            () => service.getRunModelSettings(),
          );
        case 'insight-check':
          return checkInsights(
            repo,
            input.projectId,
            'requested',
            insightDependencies(),
          );
        case 'insight-review':
          return saveInsightReview(
            repo,
            input.projectId,
            input,
            requireSessionAuthentication(request).login,
          );
        case 'grant':
          return service.grantMilestone(
            input.id,
            input.revision,
            input.options,
          );
        case 'memory':
          return saveMemory(repo, input.projectId, input.revision, input.text);
        case 'feedback':
          return requestChange(
            service,
            await service.getRun(input.runId),
            input.sha,
            input.text,
            input.key,
          );
      }
    },
  );
}
