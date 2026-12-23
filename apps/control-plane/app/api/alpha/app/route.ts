import { z } from 'zod';
import { persistenceId } from '@agentos/core';
import {
  readAlpha,
  alphaConflict,
} from '../../../../src/application/alpha-plans';
import { readEvidence } from '../../../../src/application/alpha-verification';
import {
  controlPlaneService,
  localWorkspacesRootFromEnv,
} from '../../../../src/application/runtime';
import { ServiceError } from '../../../../src/application/control-plane-service';
import { handleApi } from '../../../../src/http/api';
import { requireSessionAuthentication } from '../../../../src/http/authenticated';
import { isRunPreviewAvailable } from '../../../../src/local-system/run-preview';
import {
  featureFiles,
  featureChanges,
} from '../../../../src/local-system/feature-preview';
import {
  revisionRepository,
  revisionHtml,
} from '../../../../src/local-system/review';
import {
  getAlphaApp,
  startAlphaApp,
  stopAlphaApp,
} from '../../../../src/local-system/alpha-app';
import { repositoryFromEnv } from '../../../../src/persistence/repository-factory';

export const runtime = 'nodejs';
const body = z.strictObject({
  feature: z.literal(true).optional(),
  action: z.enum(['status', 'start', 'stop']),
  projectId: z.string().min(1).max(200),
  runId: z.string().min(1).max(200),
  sha: z.string().regex(/^[0-9a-f]{40}$/),
});

export function POST(request: Request) {
  return handleApi(
    request,
    {
      body,
      authorize: () => {
        requireSessionAuthentication(request);
        if (!isRunPreviewAvailable())
          throw new ServiceError(
            'local_only',
            'Run app requires a local control plane.',
            404,
          );
      },
    },
    async ({ projectId, runId, sha, action, feature }) => {
      const key = JSON.stringify([projectId, runId, sha, !!feature]);
      if (action === 'stop') {
        await stopAlphaApp(key);
        return { app: null };
      }
      if (action === 'status') return { app: getAlphaApp(key) };
      const repo = repositoryFromEnv(),
        id = persistenceId('project', projectId);
      if (!feature) {
        const current = await readAlpha(repo, id);
        if (
          !current ||
          current.finalRunId !== runId ||
          current.finalSha !== sha ||
          !(await readEvidence(repo, id, current))
        )
          alphaConflict(
            'The reviewed revision changed. Refresh the project before starting the app.',
          );
      }
      const run = await controlPlaneService().getRun(runId);
      if (
        run.projectId !== projectId ||
        (feature && run.pipeline !== 'feature') ||
        run.status !== 'succeeded' ||
        !run.outcome?.publishedBranch
      )
        alphaConflict('Only a successful local delivery can be opened.');
      const root = localWorkspacesRootFromEnv();
      let html;
      if (feature) {
        const dir = await revisionRepository(repo, run, sha, root);
        try {
          html = await featureFiles(dir, sha);
        } catch (error) {
          if (
            !(error instanceof ServiceError) ||
            !['no_static_page', 'preview_size'].includes(error.code)
          )
            throw error;
          return {
            app: null,
            summary: {
              message: error.message,
              changes: await featureChanges(dir, sha),
            },
          };
        }
      } else {
        html = await revisionHtml(repo, run, sha, root);
      }
      const parent = new URL(
        process.env.AGENTOS_PUBLIC_URL?.trim() || 'http://localhost:3000',
      ).origin;
      return { app: await startAlphaApp(key, html, parent) };
    },
  );
}
