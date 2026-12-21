import { z } from 'zod';
import { scopeCheck } from '@agentos/core';
import { controlPlaneService } from '../../../src/application/runtime';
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
          perTaskMicrodollars: z.number().int().positive(),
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
            repo,
            await service.getRun(input.runId),
            input.sha,
            input.text,
            input.key,
          );
      }
    },
  );
}
