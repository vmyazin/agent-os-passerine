import {
  alphaCheckout,
  assertContainedRepository,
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
import { localExecutionReadiness, localSetupCommands } from './setup-readiness';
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

export async function alphaContext(
  repo: DomainRepository,
  service: ControlPlaneService,
  id: ProjectId,
  current: AlphaRecord,
) {
  const root = process.env.AGENTOS_LOCAL_WORKSPACES_ROOT?.trim();
  const readiness = localExecutionReadiness(process.env);
  if (
    !root ||
    readiness.preview ||
    readiness.missingExecutorRequirements.length
  )
    alphaConflict(
      'Configure a durable local project with the local worker first.',
    );
  const [config, memory, models] = await Promise.all([
    repo.getLatestConfigRevision(id),
    repo.getProjectDocument(id, 'memory'),
    service.getRunModelSettings(),
  ]);
  if (!config) alphaConflict('Run baseline and configure before planning.');
  const cfg = parseAgentOsConfig(config.config);
  const { defaultBranch: branch, localPath } = cfg.project;
  const command = cfg.verification?.trustedTestCommands?.[0];
  const modelId = 'codex/chatgpt';
  if (
    !models.options.some((m) => m.id === modelId && m.available) ||
    (models.selectedId
      ? models.selectedId !== modelId
      : cfg.models.selected?.provider !== 'codex')
  )
    alphaConflict(
      'Select Codex with ChatGPT and confirm the subscription login in Configuration.',
    );
  if (!localPath || !branch || !command || cfg.runtime?.provider !== 'process')
    alphaConflict('Use local setup with an approved test command.');
  const path = await assertContainedRepository(localPath, root);
  const head = await runGit(path, ['rev-parse', 'refs/heads/' + branch]);
  const previous = current.replaces
    ? await alphaRevision(repo, id, current.replaces)
    : null;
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
  return { source, html, prior: previous?.plan ?? null };
}
