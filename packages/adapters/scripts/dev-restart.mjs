// Real application requests against an isolated, unseeded cluster. Never
// point this trial at the operator's Neon database or workspaces.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import console from 'node:console';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { setTimeout as delay } from 'node:timers/promises';
import { openSecret } from '@agentos/core';
import { providerCredentialPurpose, secretKeyFromEnv } from '@agentos/adapters';
import postgres from 'postgres';

const root = mkdtempSync(join(tmpdir(), 'passerine-restart-'));
const port = process.env.PASSERINE_RESTART_PORT || '3382';
const url = 'http://127.0.0.1:' + port;
const pidFile = join(root, 'postgres', 'postmaster.pid');
const env = {
  ...process.env,
  PASSERINE_DEV_DIR: root,
  PASSERINE_DEV_PORT: port,
  PASSERINE_DEV_HOST: '127.0.0.1',
  DATABASE_URL: '',
  AGENTOS_REPOSITORY: '',
  AGENTOS_LOCAL_WORKSPACES_ROOT: '',
  AGENTOS_LOCAL_SUBSCRIPTIONS: '0',
  AGENTOS_CODEX_BIN: '',
  AGENTOS_CLAUDE_BIN: '',
  NEXT_TELEMETRY_DISABLED: '1',
};
let cookie;
async function withServer(demo, action) {
  const child = demo
    ? spawn('sh', ['scripts/dev.sh'], { env, stdio: 'inherit' })
    : spawn(process.execPath, ['packages/adapters/scripts/dev.mjs'], {
        env,
        stdio: 'inherit',
      });
  const stopped = once(child, 'exit');
  try {
    for (let i = 0; i < 160; i++) {
      assert.equal(child.exitCode, null, 'Development server exited');
      const response = await globalThis
        .fetch(url + '/api/health')
        .catch(() => null);
      if (response?.ok) {
        await response.body.cancel();
        if (!cookie || demo) {
          const login = await globalThis.fetch(url + '/auth/local', {
            redirect: 'manual',
          });
          cookie = login.headers
            .getSetCookie()
            .map((value) => value.split(';')[0])
            .join('; ');
        }
        return await action();
      }
      await delay(250);
    }
    throw new Error('Server startup timed out');
  } finally {
    child.kill('SIGTERM');
    await stopped;
    assert.ok(!existsSync(pidFile), 'PostgreSQL did not shut down');
  }
}
async function api(path, body, method = body ? 'POST' : 'GET', status) {
  const response = await globalThis.fetch(url + '/api/' + path, {
    method,
    headers: {
      cookie,
      origin: url,
      'Content-Type': 'application/json',
      'Idempotency-Key': randomUUID(),
    },
    body: JSON.stringify(body),
  });
  const data = await response.json();
  assert.ok(
    status ? response.status === status : response.ok,
    path + ' ' + response.status + ' ' + data?.error?.message,
  );
  return data;
}

try {
  assert.ok(
    !(await globalThis.fetch(url + '/api/health').catch(() => null)),
    'Restart port is already in use',
  );
  const brief = 'Show unpaid invoices';
  const memory = 'Use whole dollar amounts';
  const apiKey = 'synthetic-' + randomUUID();
  const modelId = 'anthropic/claude-haiku-4-5';
  const timeZone = 'America/Sao_Paulo';
  const before = await withServer(false, async () => {
    await api('test/seed', {}, 'POST', 404);
    const { localPath } = await api('setup/local-repository', {
      name: 'restart-check',
    });
    const { project } = await api('projects/import', {
      kind: 'local',
      localPath,
    });
    const projectId = project.id;
    await api('alpha', {
      projectId,
      action: 'save',
      key: randomUUID(),
      revision: 0,
      brief,
    });
    await api('supervision', {
      projectId,
      action: 'memory',
      revision: 0,
      text: memory,
    });
    await api('backlogs', {
      projectId,
      title: 'Invoices',
      paused: true,
      items: [{ title: 'Add filter', description: 'Show open items' }],
    });
    await api('preferences/time-zone', { timeZone }, 'PUT');
    await api('settings/provider-keys/anthropic', { apiKey }, 'PUT');
    await api('settings/run-model', { modelId }, 'PUT');
    return {
      localPath,
      projectId,
      projects: await api('projects'),
      tasks: await api('backlogs?projectId=' + projectId),
    };
  });
  await withServer(false, async () => {
    assert.ok(existsSync(join(before.localPath, '.git')));
    assert.deepEqual(await api('projects'), before.projects);
    assert.deepEqual(
      await api('backlogs?projectId=' + before.projectId),
      before.tasks,
    );
    assert.match(JSON.stringify(before.tasks), /Add filter/);
    const socket = readFileSync(pidFile, 'utf8').split('\n')[4];
    const sql = postgres({ host: socket, user: 'trial', database: 'postgres' });
    try {
      const documents =
        await sql`select key,data from project_documents where project_id=${before.projectId}`;
      assert.equal(
        documents.find((d) => d.key === 'alpha:current').data.brief,
        brief,
      );
      assert.equal(documents.find((d) => d.key === 'memory').data.text, memory);
      assert.equal(
        (await sql`select time_zone from user_preferences`)[0].time_zone,
        timeZone,
      );
      assert.equal(
        (await sql`select run_model_id from app_settings`)[0].run_model_id,
        modelId,
      );
      const [{ sealed_api_key }] =
        await sql`select sealed_api_key from provider_credentials where provider_id='anthropic'`;
      const keys = JSON.parse(readFileSync(join(root, 'keys.json'), 'utf8'));
      assert.equal(
        openSecret(
          secretKeyFromEnv(keys),
          sealed_api_key,
          providerCredentialPurpose('anthropic'),
        ),
        apiKey,
      );
    } finally {
      await sql.end();
    }
  });
  console.log(
    'PostgreSQL restart preserved session, project, Git checkout, draft, memory, tasks, timezone, model and encrypted provider key.',
  );
  await withServer(true, async () => {
    assert.deepEqual(await api('projects'), []);
    await api('test/seed', {});
    assert.ok((await api('projects')).length);
  });
  await withServer(true, async () =>
    assert.deepEqual(await api('projects'), []),
  );
  console.log('Demo is isolated and clears on restart.');
} finally {
  if (!existsSync(pidFile)) rmSync(root, { recursive: true, force: true });
}
