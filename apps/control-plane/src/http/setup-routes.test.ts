import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { GET as getReadiness } from '../../app/api/setup/readiness/route';
import { authConfigFromEnv, issueSession, SESSION_COOKIE } from '../auth/auth';
import { POST as setupLocalProject } from '../../app/api/setup/local-project/route';
import { configurationPlanSchema } from './contracts';
import { POST as previewConfiguration } from '../../app/api/configuration/plan/route';
import { POST as setupApply } from '../../app/api/setup/apply/route';
import { GET as getRepositoryHead } from '../../app/api/setup/repository-head/route';
import {
  GET as getLocalRepositoryDisallowed,
  POST as createLocalRepository,
} from '../../app/api/setup/local-repository/route';
import {
  setupReadiness,
  projectSetupReadinessFromYaml,
} from '../application/setup-readiness';
import { resetControlPlaneServiceForTests } from '../application/runtime';
import { resetRepositoryForTests } from '../persistence/repository-factory';

/**
 * Every readiness-item environment variable except the ones in the
 * `github` and `local` groups, all present -- so `readiness.ready` (which
 * excludes those two groups) is true and only `readyForGitHub` /
 * `readyForLocal` vary with the github/local-specific values a test adds.
 */
const GREEN_NON_GITHUB_LOCAL_ENV = {
  DATABASE_URL: 'postgresql://user:pass@host/db',
  AGENTOS_REPOSITORY: 'neon',
  ANTHROPIC_API_KEY: 'anthropic-key',
  // Runs execute in this process, so its state directory and workspaces root
  // are what "green" means now; R2 and a public MCP URL are not read.
  AGENTOS_LOCAL_STATE_DIR: '/var/agentos/state',
  AGENTOS_LOCAL_WORKSPACES_ROOT: '/workspaces/experiments',
  AGENTOS_VERIFICATION_REGISTRY_HOSTS_JSON: '["registry.npmjs.org"]',
  ARTIFACT_CAPABILITY_KEYS_JSON: '{"k1":"v1"}',
  AGENTOS_RUNTIME_OWNERSHIP_SECRET: 'ownership-secret',
  AGENTOS_RUNTIME_HANDLE_KEY: 'handle-key',
  AGENTOS_TEST_REPORT_KEYS_JSON: '{"k1":"v1"}',
  GITHUB_PUBLICATION_KEYS_JSON: '{"k1":"v1"}',
  AGENTOS_TRUSTED_TEST_COMMANDS_JSON: '{"pnpm test":true}',
};

const VALID_YAML = `
version: 1
project: { name: Wizard Test }
models: { standard: { provider: local, model: test } }
agents: { implementer: { model: standard } }
environments: { default: { runtime: process } }
pipelines: { feature: { steps: [{ id: implement, agent: implementer }] } }
policies: {}
budgets: { workflowMicrodollars: 1, dailyMicrodollars: 2, concurrency: 1 }
goals: { maxSteps: 2, maxRetries: 1, timeoutMs: 1000 }
runtime: { provider: local }
`;

function request(path: string, options: RequestInit = {}) {
  return new Request(`https://control.example${path}`, {
    ...options,
    headers: {
      authorization: 'Bearer route-token',
      'content-type': 'application/json',
      ...options.headers,
    },
  });
}

describe('setup readiness model', () => {
  it('reports groups as booleans and never echoes environment values', () => {
    const readiness = setupReadiness({
      DATABASE_URL: 'postgresql://user:hunter2@host/db',
      AGENTOS_REPOSITORY: 'neon',
      GITHUB_SELECTED_REPOSITORIES_JSON: JSON.stringify([
        { owner: 'octo', name: 'repo', installationId: 1, repositoryId: 2 },
      ]),
    });
    expect(readiness.ready).toBe(false);
    expect(readiness.repositories).toEqual(['octo/repo']);
    const database = readiness.groups.find((group) => group.id === 'database');
    expect(database?.ready).toBe(true);
    const trust = readiness.groups.find((group) => group.id === 'trust');
    expect(trust?.ready).toBe(false);
    expect(JSON.stringify(readiness)).not.toContain('hunter2');
  });

  it('treats blank values as absent', () => {
    const readiness = setupReadiness({ DATABASE_URL: '   ' });
    const database = readiness.groups.find((group) => group.id === 'database');
    expect(
      database?.items.find((entry) => entry.key === 'DATABASE_URL')?.ready,
    ).toBe(false);
  });

  it('omits repositories for malformed bindings', () => {
    expect(
      setupReadiness({ GITHUB_SELECTED_REPOSITORIES_JSON: 'not-json' })
        .repositories,
    ).toBeUndefined();
    expect(
      setupReadiness({ GITHUB_SELECTED_REPOSITORIES_JSON: '[]' }).repositories,
    ).toBeUndefined();
  });

  it('lists every publisher allowlist entry', () => {
    const readiness = setupReadiness({
      GITHUB_SELECTED_REPOSITORIES_JSON: JSON.stringify([
        { owner: 'octo', name: 'one', installationId: 1, repositoryId: 2 },
        { owner: 'octo', name: 'two', installationId: 1, repositoryId: 3 },
      ]),
    });
    expect(readiness.repositories).toEqual(['octo/one', 'octo/two']);
  });

  it('reports per-project readiness against the GitHub allowlist', () => {
    const env = {
      GITHUB_SELECTED_REPOSITORIES_JSON: JSON.stringify([
        { owner: 'octo', name: 'repo', installationId: 1, repositoryId: 2 },
      ]),
      GITHUB_READER_SELECTED_REPOSITORIES_JSON: JSON.stringify([
        { owner: 'octo', name: 'repo', installationId: 1, repositoryId: 2 },
      ]),
    };
    const allowed = projectSetupReadinessFromYaml(
      env,
      `
version: 1
project:
  name: Demo
  repository: https://github.com/octo/repo
  defaultBranch: main
models: { standard: { provider: local, model: test } }
agents: { implementer: { model: standard } }
environments: { default: { runtime: process } }
pipelines: { feature: { steps: [{ id: implement, agent: implementer }] } }
policies: {}
budgets: { workflowMicrodollars: 1, dailyMicrodollars: 2, concurrency: 1 }
goals: { maxSteps: 2, maxRetries: 1, timeoutMs: 1000 }
runtime: { provider: local }
`,
    );
    expect(allowed.ready).toBe(true);
    expect(allowed.repository).toBe('octo/repo');

    const blocked = projectSetupReadinessFromYaml(
      env,
      `
version: 1
project:
  name: Demo
  repository: https://github.com/octo/other
  defaultBranch: main
models: { standard: { provider: local, model: test } }
agents: { implementer: { model: standard } }
environments: { default: { runtime: process } }
pipelines: { feature: { steps: [{ id: implement, agent: implementer }] } }
policies: {}
budgets: { workflowMicrodollars: 1, dailyMicrodollars: 2, concurrency: 1 }
goals: { maxSteps: 2, maxRetries: 1, timeoutMs: 1000 }
runtime: { provider: local }
`,
    );
    expect(blocked.ready).toBe(false);
  });

  it('relabels the GitHub group and reports readyForLocal once local workspaces are configured', () => {
    const readiness = setupReadiness({
      ...GREEN_NON_GITHUB_LOCAL_ENV,
      AGENTOS_LOCAL_WORKSPACES_ROOT: '/workspaces/experiments',
    });
    const github = readiness.groups.find((entry) => entry.id === 'github');
    expect(github?.title).toBe('GitHub Apps (GitHub projects)');
    expect(github?.ready).toBe(false);
    const local = readiness.groups.find((entry) => entry.id === 'local');
    expect(local?.title).toBe('Local workspaces (experiments)');
    expect(local?.ready).toBe(true);

    expect(readiness.ready).toBe(true);
    expect(readiness.readyForLocal).toBe(true);
    expect(readiness.readyForGitHub).toBe(false);
  });

  it('treats a blank local workspaces root as not ready', () => {
    const readiness = setupReadiness({
      ...GREEN_NON_GITHUB_LOCAL_ENV,
      AGENTOS_LOCAL_WORKSPACES_ROOT: '   ',
    });
    const local = readiness.groups.find((entry) => entry.id === 'local');
    expect(local?.ready).toBe(false);
    expect(readiness.readyForLocal).toBe(false);
    // The workspaces root is no longer only a capability. Runs execute in
    // this process and ingest from a local repository, so without it the
    // deployment cannot run anything at all, and overall readiness says so.
    expect(readiness.ready).toBe(false);
    const executor = readiness.groups.find((entry) => entry.id === 'executor');
    expect(executor?.ready).toBe(false);
  });
});

describe('setup API routes', () => {
  beforeEach(() => {
    vi.stubEnv('NODE_ENV', 'test');
    vi.stubEnv('AGENTOS_REPOSITORY', 'memory');
    vi.stubEnv('AGENTOS_PUBLIC_URL', 'https://control.example');
    vi.stubEnv('AGENTOS_SESSION_SECRET', 'x'.repeat(32));
    vi.stubEnv('GITHUB_CLIENT_ID', 'client');
    vi.stubEnv('GITHUB_CLIENT_SECRET', 'secret');
    vi.stubEnv('GITHUB_ALLOWED_LOGIN', 'operator');
    vi.stubEnv('AGENTOS_CLI_TOKEN', 'route-token');
    resetRepositoryForTests();
    resetControlPlaneServiceForTests();
  });

  afterEach(() => vi.unstubAllEnvs());

  it('requires authentication for readiness and returns the report', async () => {
    const unauthorized = await getReadiness(
      new Request('https://control.example/api/setup/readiness'),
    );
    expect(unauthorized.status).toBe(401);

    const response = await getReadiness(request('/api/setup/readiness'));
    expect(response.status).toBe(200);
    const readiness = (await response.json()) as {
      ready: boolean;
      groups: readonly { id: string }[];
    };
    expect(typeof readiness.ready).toBe('boolean');
    expect(readiness.groups.length).toBeGreaterThan(3);
  });

  it('requires same-origin browser approval before accepting a local baseline request', async () => {
    const path = '/api/setup/local-project';
    const body = JSON.stringify({ action: 'configure', projectId: 'demo' });
    const session = issueSession(
      authConfigFromEnv(process.env),
      'operator',
      new Date(),
    );
    const browser = (origin: string) =>
      new Request('https://control.example' + path, {
        method: 'POST',
        headers: { origin, cookie: SESSION_COOKIE + '=' + session },
        body,
      });
    expect(
      (
        await setupLocalProject(
          new Request('https://control.example' + path, {
            method: 'POST',
            body,
          }),
        )
      ).status,
    ).toBe(401);
    expect(
      (await setupLocalProject(request(path, { method: 'POST', body }))).status,
    ).toBe(403);
    expect(
      (await setupLocalProject(browser('https://other.example'))).status,
    ).toBe(403);
    expect(
      (await setupLocalProject(browser('https://control.example'))).status,
    ).toBe(422);
  });

  function preview(yaml: string, projectId: string | null = null) {
    return previewConfiguration(
      request('/api/configuration/plan', {
        method: 'POST',
        body: JSON.stringify({ yaml, projectId }),
      }),
    );
  }
  async function reviewed(yaml: string, projectId: string | null = null) {
    const response = await preview(yaml, projectId);
    expect(response.status).toBe(200);
    const plan = configurationPlanSchema.parse(await response.json());
    expect(plan.signature).toBeTruthy();
    return {
      yaml,
      projectId,
      preview: {
        projectId: plan.projectId,
        fromDigest: plan.fromDigest,
        fromRevision: plan.fromRevision,
        repositorySha: plan.repositorySha,
        signature: plan.signature,
      },
    };
  }
  function apply(body: object, key: string) {
    return setupApply(
      request('/api/setup/apply', {
        method: 'POST',
        headers: { 'idempotency-key': key },
        body: JSON.stringify(body),
      }),
    );
  }
  it('requires an authenticated preview bound to this exact project and YAML', async () => {
    const unauthorized = await setupApply(
      new Request('https://control.example/api/setup/apply', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ yaml: VALID_YAML }),
      }),
    );
    expect(unauthorized.status).toBe(401);
    expect(
      (await apply({ yaml: VALID_YAML, projectId: null }, 'unreviewed')).status,
    ).toBe(422);
    const body = await reviewed(VALID_YAML);
    expect(
      (await apply({ ...body, yaml: VALID_YAML + ' ' }, 'edited-text')).status,
    ).toBe(409);
    expect(
      (await apply({ ...body, projectId: 'another' }, 'edited-id')).status,
    ).toBe(409);
    const response = await apply(body, 'wizard-apply');
    expect(response.status).toBe(201);
    const result = await response.json();
    expect(result).toMatchObject({
      revision: 1,
      projectId: body.preview.projectId,
    });
    expect(result).not.toHaveProperty('canonicalConfig');
    expect((await apply(body, 'wizard-apply')).status).toBe(201);
    expect((await preview(VALID_YAML)).status).toBe(409);
    const unchanged = await preview(VALID_YAML, body.preview.projectId);
    expect(await unchanged.json()).toMatchObject({
      changed: false,
      signature: null,
      fromRevision: 1,
      name: 'Wizard Test',
    });
    expect(
      (
        await preview(
          VALID_YAML.replace('Wizard Test', 'Other project'),
          body.preview.projectId,
        )
      ).status,
    ).toBe(409);
  });
  it('refuses an older preview after another tab saves a revision', async () => {
    const first = await reviewed(VALID_YAML);
    expect((await apply(first, 'initial')).status).toBe(201);
    const project = first.preview.projectId;
    const left = await reviewed(
      VALID_YAML.replace('dailyMicrodollars: 2', 'dailyMicrodollars: 3'),
      project,
    );
    const right = await reviewed(
      VALID_YAML.replace('dailyMicrodollars: 2', 'dailyMicrodollars: 4'),
      project,
    );
    expect((await apply(left, 'left-tab')).status).toBe(201);
    expect((await apply(right, 'right-tab')).status).toBe(409);
  });
  it('refuses masked placeholders and never echoes secret values', async () => {
    const yaml = VALID_YAML.replace('default:', 'us.west:').replace(
      'runtime: process',
      'runtime: process, variables: {TOKEN: "private-value"}',
    );
    expect(
      (await preview(yaml.replace('private-value', '[REDACTED]'))).status,
    ).toBe(422);
    const first = await reviewed(yaml);
    const result = await apply(first, 'secret-test');
    expect(result.status).toBe(201);
    expect(await result.text()).not.toContain('private-value');
    const change = await preview(
      yaml.replace('private-value', 'new-value'),
      first.preview.projectId,
    );
    expect(change.status).toBe(200);
    expect(await change.text()).not.toMatch(/private-value|new-value/);
  });
  it('rejects invalid YAML with a bounded validation error', async () => {
    const response = await preview('version: 99\n');
    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({
      error: { code: 'invalid_configuration' },
    });
  });

  it('returns 404 for an unknown project on repository-head', async () => {
    const response = await getRepositoryHead(
      request('/api/setup/repository-head?projectId=project-unknown'),
    );
    expect(response.status).toBe(404);
    expect(
      ((await response.json()) as { error: { code: string } }).error.code,
    ).toBe('project_not_found');
  });

  describe('local-repository route', () => {
    let workspacesRoot: string | undefined;

    afterEach(async () => {
      if (workspacesRoot !== undefined) {
        await rm(workspacesRoot, { recursive: true, force: true });
        workspacesRoot = undefined;
      }
    });

    it('requires authentication', async () => {
      const response = await createLocalRepository(
        new Request('https://control.example/api/setup/local-repository', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ name: 'exp-one' }),
        }),
      );
      expect(response.status).toBe(401);
    });

    it('rejects GET with 405', () => {
      const response = getLocalRepositoryDisallowed();
      expect(response.status).toBe(405);
    });

    it('reports 409 when the local workspaces root is not configured', async () => {
      const response = await createLocalRepository(
        request('/api/setup/local-repository', {
          method: 'POST',
          body: JSON.stringify({ name: 'exp-one' }),
        }),
      );
      expect(response.status).toBe(409);
      const body = (await response.json()) as { error: { code: string } };
      expect(body.error.code).toBe('local_workspaces_unconfigured');
    });

    it('rejects names outside the allowed schema', async () => {
      workspacesRoot = await mkdtemp(join(tmpdir(), 'agentos-setup-local-'));
      vi.stubEnv('AGENTOS_LOCAL_WORKSPACES_ROOT', workspacesRoot);

      for (const name of ['..', 'UPPER', '']) {
        const response = await createLocalRepository(
          request('/api/setup/local-repository', {
            method: 'POST',
            body: JSON.stringify({ name }),
          }),
        );
        expect(response.status).toBe(422);
      }
    });

    it('auto-increments repository names from a prefix', async () => {
      workspacesRoot = await mkdtemp(join(tmpdir(), 'agentos-setup-local-'));
      vi.stubEnv('AGENTOS_LOCAL_WORKSPACES_ROOT', workspacesRoot);

      const first = await createLocalRepository(
        request('/api/setup/local-repository', {
          method: 'POST',
          body: JSON.stringify({ namePrefix: 'test-proj' }),
        }),
      );
      expect([200, 201]).toContain(first.status);
      const firstBody = (await first.json()) as {
        name: string;
        localPath: string;
      };
      expect(firstBody.name).toBe('test-proj-01');
      expect(firstBody.localPath).toBe(join(workspacesRoot, 'test-proj-01'));

      const second = await createLocalRepository(
        request('/api/setup/local-repository', {
          method: 'POST',
          body: JSON.stringify({ namePrefix: 'test-proj' }),
        }),
      );
      expect([200, 201]).toContain(second.status);
      expect(((await second.json()) as { name: string }).name).toBe(
        'test-proj-02',
      );

      const invalidPrefix = await createLocalRepository(
        request('/api/setup/local-repository', {
          method: 'POST',
          body: JSON.stringify({ namePrefix: 'Bad_Prefix' }),
        }),
      );
      expect(invalidPrefix.status).toBe(422);
    });

    it('creates a seeded repository in the first permitted path and rejects a duplicate name', async () => {
      workspacesRoot = await mkdtemp(join(tmpdir(), 'agentos-setup-local-'));
      vi.stubEnv(
        'AGENTOS_LOCAL_WORKSPACES_ROOT',
        `${workspacesRoot}:/elsewhere/site`,
      );

      const created = await createLocalRepository(
        request('/api/setup/local-repository', {
          method: 'POST',
          body: JSON.stringify({ name: 'exp-one' }),
        }),
      );
      expect([200, 201]).toContain(created.status);
      const body = (await created.json()) as {
        localPath: string;
        branch: string;
        headSha: string;
      };
      expect(body.branch).toBe('main');
      expect(body.headSha).toMatch(/^[0-9a-f]{40}$/);
      expect(body.localPath).toBe(join(workspacesRoot, 'exp-one'));

      const gitDir = await stat(join(body.localPath, '.git'));
      expect(gitDir.isDirectory()).toBe(true);
      const packageJson = await stat(join(body.localPath, 'package.json'));
      expect(packageJson.isFile()).toBe(true);
      const smokeTest = await stat(
        join(body.localPath, 'test', 'smoke.test.mjs'),
      );
      expect(smokeTest.isFile()).toBe(true);

      const duplicate = await createLocalRepository(
        request('/api/setup/local-repository', {
          method: 'POST',
          body: JSON.stringify({ name: 'exp-one' }),
        }),
      );
      expect(duplicate.status).toBe(409);
      const duplicateBody = (await duplicate.json()) as {
        error: { code: string };
      };
      expect(duplicateBody.error.code).toBe('already_exists');
    });
  });
});
