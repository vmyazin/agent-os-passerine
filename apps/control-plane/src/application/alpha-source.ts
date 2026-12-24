import {
  alphaCheckout,
  assertContainedRepository,
  inspectLocalProjectSource,
  runGit,
} from '@agentos/adapters';
import {
  asObject,
  alphaSourceSchema,
  defaultSubscriptionLimits,
  parseAgentOsConfig,
  persistenceId,
  type AlphaRecord,
  type DomainRepository,
  type ProjectId,
} from '@agentos/core';
import { alphaConflict, alphaRevision } from './alpha-plans';
import { runLocalBaseline } from './local-baseline';
import {
  checkPlanningRequest,
  planningOptions,
  planningProfile,
  type PlanningRequest,
} from './alpha-agent';
import { localSetupCommands } from './setup-readiness';
import {
  assertDeliverablePage,
  readPage,
} from '../local-system/page-resources';
import type { ControlPlaneService } from './control-plane-service';

export async function verifiedParent(
  repo: DomainRepository,
  id: ProjectId,
  record: AlphaRecord,
) {
  if (!record.backlogId) return null;
  const items = await repo.listBacklogItems(
    persistenceId('backlog', record.backlogId),
    { limit: 100 },
  );
  const prior = items.filter((i) => i.status === 'succeeded').at(-1);
  if (!prior?.runId)
    return record.source?.parentRunId && record.source.parentBranch
      ? {
          runId: record.source.parentRunId,
          sha: record.source.sha,
          branch: record.source.parentBranch,
        }
      : null;
  const run = await repo.getRun(persistenceId('run', prior.runId));
  const out = asObject(run?.output);
  if (
    !run ||
    run.projectId !== id ||
    run.status !== 'succeeded' ||
    typeof out?.publishedCommitSha !== 'string' ||
    typeof out.publishedBranch !== 'string'
  )
    alphaConflict('The last verified delivery is unavailable.');
  return {
    runId: run.id,
    sha: out.publishedCommitSha,
    branch: out.publishedBranch,
  };
}

// The page the next plan would start from, read only from committed objects.
// Null means there is no local page to judge, not that the page is acceptable.
export async function startingPage(
  repo: DomainRepository,
  id: ProjectId,
  replaces: AlphaRecord['replaces'],
  preparedSha?: string,
) {
  try {
    const config = await repo.getLatestConfigRevision(id);
    const project = config && parseAgentOsConfig(config.config).project;
    const root = process.env.AGENTOS_LOCAL_WORKSPACES_ROOT?.trim();
    if (project?.localPath && project.defaultBranch && root) {
      const path = await assertContainedRepository(project.localPath, root);
      const parent =
        !preparedSha && replaces
          ? await verifiedParent(
              repo,
              id,
              await alphaRevision(repo, id, replaces),
            )
          : null;
      return await readPage(
        path,
        preparedSha ??
          parent?.sha ??
          (await runGit(path, [
            'rev-parse',
            'refs/heads/' + project.defaultBranch,
          ])),
      );
    }
    // Import already permits reading commits of the registered repository.
    const source = await repo.getProjectSource(id);
    if (source?.kind !== 'local') return null;
    const { canonicalLocation, headSha } =
      await inspectLocalProjectSource(source);
    return canonicalLocation === source.localPath
      ? await readPage(canonicalLocation, headSha)
      : null;
  } catch {
    return null;
  }
}

export async function alphaContext(
  repo: DomainRepository,
  service: ControlPlaneService,
  id: ProjectId,
  current: Pick<AlphaRecord, 'replaces'>,
  request?: PlanningRequest,
) {
  const [config, memory, models] = await Promise.all([
    repo.getLatestConfigRevision(id),
    repo.getProjectDocument(id, 'memory'),
    service.getRunModelSettings(),
  ]);
  const cfg = config && parseAgentOsConfig(config.config);
  const { modelId, mode } = checkPlanningRequest(
    planningOptions(models, planningProfile(cfg), memory?.revision ?? 0),
    request,
  );
  const previous = current.replaces
    ? await alphaRevision(repo, id, current.replaces)
    : null;
  const prior = previous?.plan ?? null;
  const text = asObject(memory?.data)?.text;
  if (mode === 'brief') {
    // A proposal without a verified source is for review only. Never run a
    // project command or share its files with import permissions. Check only
    // whether the committed page could be delivered, before the request.
    assertDeliverablePage(await startingPage(repo, id, current.replaces));
    return {
      source: null,
      modelId,
      memory: typeof text === 'string' ? text : '',
      prior,
    };
  }
  const root = process.env.AGENTOS_LOCAL_WORKSPACES_ROOT?.trim();
  if (!config || !cfg || !root)
    alphaConflict('Configure a local project before approval.');
  const { defaultBranch: branch, localPath } = cfg.project;
  const command = cfg.verification?.trustedTestCommands?.[0];
  if (!localPath || !branch || !command || cfg.runtime?.provider !== 'process')
    alphaConflict('Use local setup with an approved test command.');
  const path = await assertContainedRepository(localPath, root);
  const head = await runGit(path, ['rev-parse', 'refs/heads/' + branch]);
  const parent = previous ? await verifiedParent(repo, id, previous) : null;
  if (previous?.source && previous.source.configId !== config.id)
    alphaConflict(
      'Configuration changed. Review the source in Setup before starting a fresh brief.',
    );
  if (head !== config.repositorySha && (!parent || head !== parent.sha))
    alphaConflict(
      'The starting branch moved. Refresh the baseline and proposal.',
    );
  let available = cfg.chains?.maxDepth ?? 3;
  let cursor = parent?.runId;
  while (cursor && available > 0) {
    const run = await repo.getRun(persistenceId('run', cursor));
    const sha = asObject(run?.output)?.publishedCommitSha;
    if (
      !run ||
      run.projectId !== id ||
      run.status !== 'succeeded' ||
      typeof sha !== 'string'
    )
      alphaConflict('Cannot verify the previous delivery chain.');
    if ((await runGit(path, ['merge-base', head, sha])) === sha) break;
    available--;
    const base = asObject(asObject(run.input)?.chain)?.baseRunId;
    cursor = typeof base === 'string' ? base : undefined;
  }
  if (!available)
    alphaConflict(
      'Merge the previous delivery before planning another change.',
    );
  const source = alphaSourceSchema.parse({
    configId: config.id,
    configSha: config.repositorySha,
    sha: parent?.sha ?? config.repositorySha,
    branch,
    memoryRevision: memory?.revision ?? 0,
    memory: asObject(memory?.data)?.text ?? '',
    command,
    modelId,
    subscription: cfg.budgets.subscription ?? defaultSubscriptionLimits,
    perTaskMicrodollars: 0,
    dailyMicrodollars: 0,
    available,
    parentRunId: parent?.runId ?? null,
    parentBranch: parent?.branch ?? null,
  });
  const { files, html } = await alphaCheckout({
    projectId: id,
    localPath,
    branch: parent?.branch ?? branch,
    sha: source.sha,
    root,
  }).catch(() =>
    alphaConflict(
      'The committed snapshot is unavailable or unsupported. Check the branch and page size.',
    ),
  );
  assertDeliverablePage(html);
  const manifest = files.find((f) => f.path === 'package.json');
  const testScript = manifest
    ? (JSON.parse(manifest.content) as { scripts?: { test?: string } }).scripts
        ?.test
    : undefined;
  if (
    !localSetupCommands(
      process.env,
      new Set(files.map((f) => f.path)),
      testScript,
    ).includes(source.command) ||
    (await runLocalBaseline(files, source.command)) !== 'passed'
  )
    alphaConflict(
      'The approved baseline must still pass before planning or approval.',
    );
  return { source, html, prior };
}
