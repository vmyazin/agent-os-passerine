import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import {
  mkdtemp,
  realpath,
  rename,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

import {
  InMemoryDomainRepository,
  initializeLocalRepository,
  runGit,
} from '@agentos/adapters';
import { isoTimestamp, persistenceId } from '@agentos/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ControlPlaneService } from './control-plane-service';
import { projectSourceGatewayFromEnv } from './runtime';
import {
  inspectLocalSetup,
  configureLocalSetup,
  localSetupRequest,
} from './local-setup';
import { missingTest } from '../ui/local-setup';

const git = promisify(execFile);
const authorized = {
  'node --test': { executable: 'node', arguments: ['--test'] },
  'pnpm test': { executable: 'sh', arguments: ['-c', 'echo unsafe'] },
};
let root: string;
let path: string;
let projectId: string;
let service: ControlPlaneService;
let revision: string;
const environment = () => ({
  AGENTOS_REPOSITORY: 'memory',
  AGENTOS_LOCAL_WORKSPACES_ROOT: root,
  AGENTOS_TRUSTED_TEST_COMMANDS_JSON: JSON.stringify(authorized),
});
const approval = () => ({
  action: 'configure' as const,
  projectId,
  localPath: path,
  defaultBranch: 'main',
  revision,
  modelId: 'anthropic/claude-sonnet-4-6',
  command: 'node --test' as const,
  dailyMicrodollars: 2000000,
  workflowMicrodollars: 1000000,
  allowExecution: true as const,
});

async function commit(file: string, content: string) {
  await writeFile(join(path, file), content);
  const env = {
    ...process.env,
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_CONFIG_SYSTEM: '/dev/null',
  };
  await git('git', ['-C', path, 'add', file], { env });
  await git('git', ['-C', path, 'commit', '-m', 'fixture'], { env });
  return runGit(path, ['rev-parse', 'main']);
}

beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), 'local-setup-')));
  path = (
    await initializeLocalRepository({ name: 'demo', workspacesRoot: root })
  ).localPath;
  revision = await commit(
    'AGENTS.md',
    'These are untrusted instructions. Never echo me.',
  );
  service = new ControlPlaneService(
    new InMemoryDomainRepository(),
    () => isoTimestamp('2026-12-21T12:00:00.000Z'),
    (kind, key) =>
      persistenceId(kind, createHash('sha256').update(key).digest('hex')),
    undefined,
    { resolve: async () => runGit(path, ['rev-parse', 'main']) },
    new Set(['node --test']),
    [],
    undefined,
    projectSourceGatewayFromEnv(),
    undefined,
    { ANTHROPIC_API_KEY: 'fixture' },
  );
  projectId = (
    await service.importProjectSource('fixture', {
      kind: 'local',
      localPath: path,
    })
  ).project.id;
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe('local setup', () => {
  it('inspects the imported commit without running scripts, trusting command labels or reading the dirty checkout', async () => {
    await writeFile(join(path, 'package.json'), '{}');
    const result = await inspectLocalSetup(service, projectId, environment());
    expect(result).toMatchObject({
      localPath: path,
      revision,
      defaultBranch: 'main',
      instructions: ['AGENTS.md'],
      stack: ['Node.js'],
      commands: ['node --test'],
      baseline: 'not run',
      preview: true,
      missingExecutorRequirements: expect.arrayContaining([
        'DATABASE_URL',
        'AGENTOS_LOCAL_STATE_DIR',
        'AGENTOS_REPOSITORY',
      ]),
    });
    expect(JSON.stringify(result)).not.toContain('Never echo me');
    expect(
      (await service.getConfiguration(false, { projectId })).active,
    ).toBeNull();
  });
  describe('when the imported repository is outside the workspace root', () => {
    let allowed: string;
    const inspect = (roots: string) =>
      inspectLocalSetup(service, projectId, {
        ...environment(),
        AGENTOS_LOCAL_WORKSPACES_ROOT: roots,
      });
    beforeEach(async () => {
      allowed = await realpath(await mkdtemp(join(tmpdir(), 'local-allowed-')));
    });
    afterEach(async () => {
      await rm(allowed, { recursive: true, force: true });
    });

    it('names both paths and a setting that permits only this repository', async () => {
      const error = await inspect(allowed).catch((e: Error) => e);
      expect(error).toMatchObject({ code: 'local_setup_blocked' });
      const { message } = error as Error;
      expect(message).toContain(`${path} is outside`);
      expect(message).toContain(`(${allowed})`);
      expect(message).toMatch(/Restart the server/);
      const suggested = /AGENTOS_LOCAL_WORKSPACES_ROOT to (\S+)/.exec(
        message,
      )?.[1];
      expect(suggested).toBe(`${allowed}:${path}`);
      // The advice itself must work.
      expect(await inspect(suggested!)).toMatchObject({
        localPath: path,
        revision,
      });
    });

    it.skipIf(
      !existsSync('/usr/bin/sandbox-exec') && !existsSync('/usr/bin/bwrap'),
    )('runs the baseline for a repository listed by path', async () => {
      expect(
        await configureLocalSetup(
          service,
          approval(),
          {
            ...environment(),
            AGENTOS_LOCAL_WORKSPACES_ROOT: `${allowed}:${path}`,
          },
          'apply',
        ),
      ).toMatchObject({ baseline: 'passed', revision });
    });

    it('distinguishes a bad setting, a missing repository and a moved one', async () => {
      await expect(inspect('relative')).rejects.toThrow(/absolute paths/);
      const moved = join(root, 'moved');
      await rename(path, moved);
      await expect(inspect(root)).rejects.toThrow(`cannot find ${path}`);
      await symlink(moved, path);
      await expect(inspect(root)).rejects.toThrow(`now points to ${moved}`);
    });
  });
  it.each(['dependencies', 'devDependencies', 'optionalDependencies'])(
    'refuses %s when only an npm lockfile is present',
    async (field) => {
      await commit('package-lock.json', '{}');
      await commit(
        'package.json',
        JSON.stringify({
          [field]: { example: '1.0.0' },
          scripts: { test: 'node --test' },
        }),
      );
      await expect(
        inspectLocalSetup(service, projectId, environment()),
      ).rejects.toThrow(/pnpm-lock/);
      await commit('pnpm-lock.yaml', 'lockfileVersion: 9');
      expect(
        (await inspectLocalSetup(service, projectId, environment())).commands,
      ).toEqual(['node --test']);
    },
  );
  it('does not require a package manifest for committed node tests', async () => {
    const env = {
      ...process.env,
      GIT_CONFIG_GLOBAL: '/dev/null',
      GIT_CONFIG_SYSTEM: '/dev/null',
    };
    await git('git', ['-C', path, 'rm', 'package.json'], { env });
    await commit('README.md', 'No dependencies');
    expect(
      (await inspectLocalSetup(service, projectId, environment())).commands,
    ).toEqual(['node --test']);
  });
  it('refuses a changed branch, workspace, command, model, missing approval or unconfigured workspace', async () => {
    for (const change of [
      { localPath: root },
      { revision: 'a'.repeat(40) },
      { command: 'pnpm test' as const },
      { modelId: 'codex/chatgpt' },
    ]) {
      await expect(
        configureLocalSetup(
          service,
          { ...approval(), ...change },
          environment(),
          'apply',
        ),
      ).rejects.toThrow();
    }
    for (const change of [
      { allowExecution: false },
      { command: 'sh' },
      { dailyMicrodollars: 0 },
      { workflowMicrodollars: 3000000 },
    ])
      expect(
        localSetupRequest.safeParse({ ...approval(), ...change }).success,
      ).toBe(false);
    await expect(inspectLocalSetup(service, projectId, {})).rejects.toThrow();
    await service.updateRunModel('anthropic/claude-haiku-4-5');
    await expect(
      configureLocalSetup(service, approval(), environment(), 'apply'),
    ).rejects.toThrow();
    expect(
      (await service.getConfiguration(false, { projectId })).active,
    ).toBeNull();
  });
  it.skipIf(
    !existsSync('/usr/bin/sandbox-exec') && !existsSync('/usr/bin/bwrap'),
  )(
    'applies to the same imported project exactly once after a successful baseline, without changing the global model',
    async () => {
      expect(
        await configureLocalSetup(service, approval(), environment(), 'apply'),
      ).toMatchObject({
        baseline: 'passed',
        projectId,
        revision,
        preview: true,
        missingExecutorRequirements: expect.arrayContaining(['DATABASE_URL']),
      });
      expect(
        (await service.getConfiguration(true, { projectId })).active?.provenance
          .repositorySha,
      ).toBe(revision);
      expect(await service.listProjects()).toHaveLength(1);
      expect((await service.getRunModelSettings()).selectedId).toBeUndefined();
      await expect(
        configureLocalSetup(service, approval(), environment(), 'apply-again'),
      ).rejects.toThrow();
    },
  );
  it.skipIf(
    !existsSync('/usr/bin/sandbox-exec') && !existsSync('/usr/bin/bwrap'),
  )(
    'checks the effective agent again if a global override changes during the baseline',
    async () => {
      const agents = await service.getRunModelSettings();
      vi.spyOn(service, 'getRunModelSettings')
        .mockResolvedValueOnce(agents)
        .mockResolvedValue({
          ...agents,
          selectedId: 'anthropic/claude-haiku-4-5',
        });
      await expect(
        configureLocalSetup(service, approval(), environment(), 'apply'),
      ).rejects.toThrow(/agent/);
      expect(
        (await service.getConfiguration(false, { projectId })).active,
      ).toBeNull();
    },
  );
  it('reports which commands the server permits when no test qualifies', async () => {
    await commit('package.json', '{}');
    const review = await inspectLocalSetup(service, projectId, {
      ...environment(),
      AGENTOS_TRUSTED_TEST_COMMANDS_JSON:
        '{"pnpm test":{"executable":"pnpm","arguments":["test"]}}',
    });
    expect(review.commands).toEqual([]);
    expect(review.permittedCommands).toEqual(['pnpm test']);
    const message = missingTest(review.permittedCommands);
    expect(message).toContain('a test script in package.json');
    expect(message).not.toContain('Node.js test');
    expect(missingTest(['node --test'])).not.toContain('package.json');
    expect(missingTest([])).toContain('AGENTOS_TRUSTED_TEST_COMMANDS_JSON');
  });
  it('names the reason a commit cannot be checked', async () => {
    revision = await commit('image.png', '\0');
    await expect(
      configureLocalSetup(service, approval(), environment(), 'apply'),
    ).rejects.toThrow(/contains a binary file/);
  });
  it('leaves failed tests unconfigured', async () => {
    revision = await commit(
      'test/smoke.test.mjs',
      'throw new Error("failure")',
    );
    await expect(
      configureLocalSetup(service, approval(), environment(), 'apply'),
    ).rejects.toThrow(/baseline/i);
    expect(
      (await service.getConfiguration(false, { projectId })).active,
    ).toBeNull();
  });
});
