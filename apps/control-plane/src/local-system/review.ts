import { execFile } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import {
  parseAgentOsConfig,
  persistenceId,
  type DomainRepository,
} from '@agentos/core';
import { assertContainedRepository, runGit } from '@agentos/adapters';
import {
  ServiceError,
  type RunProjection,
} from '../application/control-plane-service';
import { isRunPreviewAvailable } from './run-preview';
import { demoEnabled, reviewSample } from './review-sample';

const fraction = z.number().min(0).max(1);
export const reviewRequest = z
  .object({
    runId: z.string().min(1).max(200),
    sha: z.string().regex(/^[a-f0-9]{40}$/),
    viewport: z.enum(['desktop', 'mobile']).optional(),
    actions: z
      .array(
        z.union([
          z.object({ x: fraction, y: fraction }).strict(),
          z.object({ text: z.string().min(1).max(120) }).strict(),
          z
            .object({
              key: z.enum(['Tab', 'Enter', 'Space', 'Backspace', 'Escape']),
            })
            .strict(),
          z
            .object({ scroll: z.union([z.literal(420), z.literal(-420)]) })
            .strict(),
        ]),
      )
      .max(20)
      .default([]),
  })
  .strict()
  .refine((v) => v.viewport || !v.actions.length);
type Request = z.infer<typeof reviewRequest>;
const jpeg = z.string().startsWith('/9j/').max(2000000);
const capture = z.object({ desktop: jpeg, mobile: jpeg });
function unavailable(): never {
  throw new ServiceError(
    'static_preview_unavailable',
    'No self-contained index.html available. Open the run for details.',
    409,
  );
}

export async function revisionRepository(
  repo: DomainRepository,
  run: RunProjection,
  sha: string,
  root?: string,
) {
  if (
    !root ||
    !run.outcome?.localRepositoryUrl ||
    !/^[a-f0-9]{40}$/.test(sha) ||
    run.outcome.publishedCommitSha !== sha
  )
    return unavailable();
  const record = await repo.getRun(persistenceId('run', run.id));
  const config =
    record?.configRevisionId &&
    (await repo.getConfigRevision(record.configRevisionId));
  if (!config || config.projectId !== run.projectId) return unavailable();
  const path = parseAgentOsConfig(config.config).project.localPath;
  if (
    !path ||
    resolve(path) !== resolve(fileURLToPath(run.outcome.localRepositoryUrl))
  )
    return unavailable();
  return assertContainedRepository(path, root);
}

export async function revisionHtml(
  repo: DomainRepository,
  run: RunProjection,
  sha: string,
  root?: string,
) {
  if (demoEnabled() && run.projectId === 'e2e-project') {
    const sample = reviewSample(run.id === 'e2e-visual-b');
    if (sample.id === run.id && sample.sha === sha) return sample.html;
  }
  const dir = await revisionRepository(repo, run, sha, root);
  const tree = await runGit(dir, ['ls-tree', '-l', sha, 'index.html']);
  const match = /^100(?:644|755) blob ([a-f0-9]{40}) +(\d+)\tindex\.html$/.exec(
    tree,
  );
  if (!match?.[1] || Number(match[2]) > 512 * 1024) return unavailable();
  const html = await runGit(dir, ['cat-file', 'blob', match[1]], { raw: true });
  if (
    !html.trim() ||
    /<(?:script|link|img)\b[^>]*\b(?:src|href)\s*=\s*["']?(?!data:)[./a-z0-9]/i.test(
      html,
    )
  )
    return unavailable();
  return html;
}

// Bound concurrent browser processes across all tabs in this server.
let busy = 0;
async function render(html: string, request: Request) {
  if (busy >= 2)
    throw new ServiceError(
      'capture_busy',
      'Another preview is rendering. Try again shortly.',
      429,
    );
  busy++;
  try {
    const raw = await new Promise<string>((ok, fail) => {
      const child = execFile(
        process.execPath,
        [
          resolve(
            /* turbopackIgnore: true */ process.cwd(),
            '../../scripts/capture-preview.mjs',
          ),
        ],
        {
          timeout: 15000,
          killSignal: 'SIGKILL',
          maxBuffer: 4500000,
          env: {
            NODE_ENV: process.env.NODE_ENV,
            HOME: process.env.HOME,
            PATH: process.env.PATH,
            TMPDIR: process.env.TMPDIR,
            PLAYWRIGHT_BROWSERS_PATH: process.env.PLAYWRIGHT_BROWSERS_PATH,
          },
        },
        (err, out) => (err ? fail(err) : ok(out)),
      );
      child.stdin?.on('error', fail);
      child.stdin?.end(
        JSON.stringify({
          html,
          actions: request.actions,
          viewport: request.viewport,
        }),
      );
    });
    const result = JSON.parse(raw);
    return request.viewport
      ? {
          image: jpeg.parse(result[request.viewport]),
          labels: z.string().max(500).parse(result.labels),
        }
      : capture.parse(result);
  } catch {
    throw new ServiceError(
      'capture_failed',
      'Could not render this revision. Check the Playwright Chromium installation.',
      409,
    );
  } finally {
    busy--;
  }
}

export async function reviewRevision(
  repo: DomainRepository,
  run: RunProjection,
  request: Request,
  root?: string,
) {
  if (
    !isRunPreviewAvailable() ||
    run.id !== request.runId ||
    run.status !== 'succeeded' ||
    run.outcome?.publishedCommitSha !== request.sha ||
    !run.outcome.publishedBranch
  )
    return unavailable();
  const id = persistenceId('project', run.projectId);
  const key = 'capture:' + request.sha + ':' + run.id;
  const saved = z.object({
    runId: z.literal(run.id),
    sha: z.literal(request.sha),
    capturedAt: z.string(),
    scenario: z.literal('index.html'),
    ...capture.shape,
  });
  if (!request.viewport) {
    const cached = saved.safeParse(
      (await repo.getProjectDocument(id, key))?.data,
    );
    if (cached.success) return cached.data;
  }
  const html = await revisionHtml(repo, run, request.sha, root).catch(
    unavailable,
  );
  const result = await render(html, request);
  if ('image' in result) return result;
  const data = {
    runId: run.id,
    sha: request.sha,
    capturedAt: new Date().toISOString(),
    scenario: 'index.html',
    ...result,
  };
  if (!(await repo.saveProjectDocument(id, key, 0, data)))
    return saved.parse((await repo.getProjectDocument(id, key))?.data);
  return data;
}
