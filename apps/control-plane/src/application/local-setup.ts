import { delimiter } from 'node:path';

import { z } from 'zod';

import {
  assertContainedRepository,
  createInMemoryArtifactStorage,
  createLocalSourceSnapshotIngestor,
  LocalGitError,
  localWorkspaceRoots,
  runGit,
} from '@agentos/adapters';
import {
  defaultSubscriptionLimits,
  isSubscriptionModel,
  subscriptionLimitsSchema,
  canonicalConfigHash,
  canonicalConfigJson,
} from '@agentos/core';

import {
  type ControlPlaneService,
  ServiceError,
} from './control-plane-service';
import { buildLocalSetupConfig } from './local-setup-config';
import { runLocalBaseline, type SnapshotFile } from './local-baseline';
import {
  localExecutionReadiness,
  localSetupCommands,
  permittedSetupCommands,
} from './setup-readiness';

const projectId = z.string().min(1).max(200);
const configure = z
  .object({
    action: z.literal('configure'),
    projectId,
    localPath: z.string().min(2).max(1024),
    defaultBranch: z.string().min(1).max(255),
    revision: z.string().regex(/^[a-f0-9]{40}$/),
    modelId: z.string().min(1).max(255),
    command: z.enum(['node --test', 'pnpm test', 'npm test']),
    workflowMicrodollars: z.number().int().positive().optional(),
    dailyMicrodollars: z.number().int().positive().optional(),
    minutesPerAttempt: z.number().int().min(1).max(60).optional(),
    subscription: subscriptionLimitsSchema.optional(),
    allowExecution: z.literal(true),
  })
  .strict()
  .refine((input) =>
    isSubscriptionModel(input.modelId)
      ? !!input.subscription &&
        input.minutesPerAttempt === undefined &&
        input.workflowMicrodollars === undefined &&
        input.dailyMicrodollars === undefined
      : !input.subscription &&
        input.workflowMicrodollars !== undefined &&
        input.dailyMicrodollars !== undefined &&
        input.workflowMicrodollars <= input.dailyMicrodollars,
  );
export const localSetupRequest = z.discriminatedUnion('action', [
  z.object({ action: z.literal('inspect'), projectId }).strict(),
  configure,
]);

type Environment = Readonly<Record<string, string | undefined>>;
type Approval = z.infer<typeof configure>;

function blocked(message: string): never {
  throw new ServiceError('local_setup_blocked', message, 409);
}

async function discover(
  repo: string,
  revision: string,
  environment: Environment,
) {
  // Read bounded metadata from the explicit commit. The working checkout
  // may contain edits, symlinks or unrelated files.
  const tree = await runGit(repo, ['ls-tree', '-r', '-l', '-z', revision]);
  const files = new Set<string>();
  let testScript: string | undefined;
  let requiresLockfile = false;
  for (const line of tree.split('\0')) {
    if (!line) continue;
    const entry = /^100(?:644|755) blob ([0-9a-f]{40}) +(\d+)\t([\s\S]+)$/.exec(
      line,
    );
    if (
      !entry?.[3] ||
      !entry[1] ||
      Number(entry[2]) > 1024 * 1024 ||
      files.size >= 5000
    )
      blocked(
        'This revision exceeds the source limits or includes a symlink or submodule.',
      );
    const path = entry[3];
    files.add(path);
    if (path === 'package.json') {
      const manifest = await runGit(repo, ['cat-file', 'blob', entry[1]]);
      try {
        const pkg = JSON.parse(manifest);
        requiresLockfile = [
          'dependencies',
          'devDependencies',
          'optionalDependencies',
        ].some((field) => Object.keys(pkg[field] ?? {}).length > 0);
        const script: unknown = pkg.scripts?.test;
        if (typeof script === 'string') testScript = script.trim();
      } catch {
        blocked(
          'Fix package.json and commit it before setting up this revision.',
        );
      }
    }
  }
  // The local verifier installs only from a frozen pnpm lockfile. An npm
  // lock alone cannot reproduce this project's dependency tree there.
  if (requiresLockfile && !files.has('pnpm-lock.yaml'))
    blocked(
      'Commit pnpm-lock.yaml alongside package.json before setup. The verifier requires a frozen pnpm lockfile for projects with dependencies.',
    );
  const instructions = [...files]
    .filter((path) =>
      /(^|\/)(AGENTS\.md|CLAUDE\.md|GEMINI\.md|CONTRIBUTING\.md|\.github\/copilot-instructions\.md)$/.test(
        path,
      ),
    )
    .slice(0, 20);
  const stack = Object.entries({
    'package.json': 'Node.js',
    'tsconfig.json': 'TypeScript',
    'pnpm-lock.yaml': 'pnpm',
    'package-lock.json': 'npm',
    'pyproject.toml': 'Python',
    'Cargo.toml': 'Rust',
    'go.mod': 'Go',
  })
    .filter(([path]) => files.has(path))
    .map(([, label]) => label);
  return {
    instructions,
    stack,
    commands: localSetupCommands(environment, files, testScript),
    permittedCommands: permittedSetupCommands(environment),
    fileCount: files.size,
  };
}

/** Says which part of the workspace check failed and what the operator can do. */
function blockedWorkspace(
  error: unknown,
  localPath: string,
  root: string,
): never {
  const code = error instanceof LocalGitError ? error.code : undefined;
  if (code === 'invalid_workspace_root')
    blocked(
      `AGENTOS_LOCAL_WORKSPACES_ROOT must list absolute paths separated by "${delimiter}". Fix it in the server environment and restart the server.`,
    );
  if (code === 'missing_repository')
    blocked(
      `The server cannot find ${localPath}. Restore the repository at that path, then inspect again.`,
    );
  if (code === 'not_a_repository')
    blocked(
      `${localPath} needs its own .git directory. Linked worktrees are not supported.`,
    );
  if (code !== 'containment')
    blocked(`The server could not check ${localPath}. Inspect it again.`);
  const outside = `${localPath} is outside the paths where this server may run checks (${localWorkspaceRoots(root).join(', ')}).`;
  // A path containing the separator cannot be listed.
  if (localPath.includes(delimiter))
    blocked(
      `${outside} Move the repository into a permitted folder and import it again.`,
    );
  blocked(
    `${outside} To permit only this repository, set AGENTOS_LOCAL_WORKSPACES_ROOT to ${root}${delimiter}${localPath} in the server environment (.env.local in development). Restart the server, then inspect again.`,
  );
}

export async function inspectLocalSetup(
  service: ControlPlaneService,
  projectId: string,
  environment: Environment,
) {
  const detail = await service.getProjectDetail(projectId);
  if (detail.latestRevision !== undefined)
    blocked(
      'This project is already configured. Open the project to start work or use advanced setup to revise it.',
    );
  if (detail.source?.kind !== 'local')
    blocked('Choose an imported local Git project.');
  const root = environment.AGENTOS_LOCAL_WORKSPACES_ROOT?.trim();
  if (!root)
    blocked('Set AGENTOS_LOCAL_WORKSPACES_ROOT to enable local setup.');
  const { location: localPath, defaultBranch } = detail.source;
  const path = await assertContainedRepository(localPath, root).catch(
    (error: unknown) => blockedWorkspace(error, localPath, root),
  );
  if (path !== localPath)
    blocked(
      `The imported path ${localPath} now points to ${path}. Restore the original directory or import the repository from its new path.`,
    );
  const inspection = await service.inspectProjectSource({
    kind: 'local',
    localPath,
    defaultBranch,
  });
  if (
    inspection.canonicalLocation !== localPath ||
    inspection.defaultBranch !== defaultBranch
  )
    blocked('The imported workspace has changed. Inspect it again.');
  const revision = inspection.headSha;
  const localHead = await runGit(path, [
    'rev-parse',
    'refs/heads/' + defaultBranch,
  ]).catch(() => undefined);
  if (localHead !== revision)
    blocked('Check out the imported branch locally and inspect it again.');
  const discovery = await discover(path, revision, environment);
  return {
    projectId,
    name: detail.name,
    localPath,
    defaultBranch,
    revision,
    ...discovery,
    ...localExecutionReadiness(environment),
    defaultSubscriptionLimits,
    agents: await service.getRunModelSettings(),
    baseline: 'not run' as const,
  };
}
export type LocalSetupReview = Awaited<ReturnType<typeof inspectLocalSetup>>;

async function baselineFiles(approval: Approval, root: string) {
  // Import grants metadata inspection only. Full snapshot ingestion begins
  // after confirmation and the temporary artifact store never leaves memory.
  const artifacts = createInMemoryArtifactStorage().store;
  const {
    projectId,
    localPath,
    defaultBranch: baseBranch,
    revision: repositorySha,
  } = approval;
  const ingestor = createLocalSourceSnapshotIngestor({
    artifacts,
    workspacesRoot: root,
    resolveBinding: async (runId) => ({
      projectId,
      runId,
      localPath,
      baseBranch,
      repositorySha,
    }),
  });
  const runId = 'baseline';
  const metadata = await ingestor.ensure(runId);
  const value = await artifacts.get({
    scope: { projectId, runId, stepId: 'source' },
    key: metadata.key,
  });
  if (!value) blocked('Baseline snapshot unavailable.');
  return (
    JSON.parse(new TextDecoder().decode(value.bytes)) as {
      files: SnapshotFile[];
    }
  ).files;
}

function checkAgent(agents: LocalSetupReview['agents'], approval: Approval) {
  if (
    (agents.selectedId !== undefined &&
      agents.selectedId !== approval.modelId) ||
    !agents.options.some(
      (agent) => agent.available && agent.id === approval.modelId,
    )
  )
    blocked(
      'The selected agent is unavailable or the global selection changed. Check Configuration and inspect again.',
    );
}

export async function configureLocalSetup(
  service: ControlPlaneService,
  approval: Approval,
  environment: Environment,
  key: string,
) {
  const review = await inspectLocalSetup(
    service,
    approval.projectId,
    environment,
  );
  const { projectId, localPath, defaultBranch, revision, agents } = review;
  if (
    !approval.allowExecution ||
    localPath !== approval.localPath ||
    defaultBranch !== approval.defaultBranch ||
    revision !== approval.revision ||
    !review.commands.includes(approval.command)
  )
    blocked(
      'Workspace, revision or permitted tests changed. Inspect the project again.',
    );
  checkAgent(agents, approval);
  const config = buildLocalSetupConfig({ ...approval, name: review.name });
  const files = await baselineFiles(
    approval,
    environment.AGENTOS_LOCAL_WORKSPACES_ROOT!.trim(),
  ).catch((error: unknown) => {
    // Snapshot reasons are fixed text. Anything else may carry internals.
    const reason =
      error instanceof Error && error.message.startsWith('source snapshot ')
        ? error.message
        : 'source snapshot unavailable';
    return blocked(
      `This commit cannot be checked: ${reason}. Local runs support small text-only repositories without images, symlinks or submodules.`,
    );
  });
  const baseline = await runLocalBaseline(files, approval.command);
  if (baseline !== 'passed')
    blocked(
      baseline === 'unavailable'
        ? 'Baseline unavailable. Check the local test tool and sandbox-exec or Bubblewrap installation.'
        : 'Baseline ' +
            baseline +
            '. Check the committed tests in a fresh checkout without dependencies or network access, then inspect again.',
    );
  // A test can run for 30 seconds. Recheck authorization before accepting
  // its result, including a changed workspace binding or global provider.
  checkAgent(await service.getRunModelSettings(), approval);
  const confirmedPath = await assertContainedRepository(
    localPath,
    environment.AGENTOS_LOCAL_WORKSPACES_ROOT!.trim(),
  ).catch(() => undefined);
  if (confirmedPath !== localPath)
    blocked('The approved workspace has changed. Inspect the project again.');
  await service.applyConfiguration(key, {
    projectId,
    canonicalConfig: canonicalConfigJson(config),
    digest: canonicalConfigHash(config),
    expectedRepositorySha: revision,
    expectedRevision: null,
    expectedDigest: null,
  });
  return {
    projectId,
    revision,
    baseline,
    ...localExecutionReadiness(environment),
  };
}
