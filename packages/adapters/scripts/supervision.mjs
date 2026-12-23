// Browser acceptance against the real control plane and disposable PostgreSQL.
// Only provider CLIs and the Neon HTTP transport are fixtures.
import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';
import { randomBytes, randomInt } from 'node:crypto';
import { join, resolve } from 'node:path';
import { chmodSync, copyFileSync, mkdirSync } from 'node:fs';
import process from 'node:process';
import console from 'node:console';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

const { fetch } = globalThis;
// macOS Remote Management may already own the default port.
const port = Number(process.env.PASSERINE_SUPERVISION_PORT || 3283);
const url = 'http://127.0.0.1:' + port;
const evidence = resolve('../../.turbo/supervision');
const secret = () => randomBytes(32).toString('hex');

async function until(check, description, timeout = 45000) {
  const end = Date.now() + timeout;
  do {
    const value = await check();
    if (value) return value;
    await delay(300);
  } while (Date.now() < end);
  throw new Error('Timed out waiting for ' + description);
}

export async function superviseTrial({
  root,
  env,
  repo,
  project,
  origin,
  git,
  otherProject,
}) {
  mkdirSync(evidence, { recursive: true });
  const claude = join(root, 'trial-claude.mjs');
  copyFileSync('scripts/trial-claude.mjs', claude);
  chmodSync(claude, 0o700);
  const cron = secret();
  const app = resolve('../../apps/control-plane');
  const server = spawn(
    process.execPath,
    [
      'node_modules/next/dist/bin/next',
      'dev',
      '--hostname',
      '127.0.0.1',
      '--port',
      String(port),
    ],
    {
      cwd: app,
      stdio: 'inherit',
      detached: true,
      env: {
        ...env,
        PATH: process.env.PATH,
        HOME: process.env.HOME,
        TMPDIR: process.env.TMPDIR,
        NODE_OPTIONS:
          '--import=' +
          pathToFileURL(resolve('scripts/trial-postgres.mjs')).href,
        NEXT_TELEMETRY_DISABLED: '1',
        // This trial calls the authenticated sweep itself. A simultaneous
        // dev interval can take the source lease during the same request.
        AGENTOS_E2E_SEED: 'enabled',
        PASSERINE_TRIAL_DIR: root,
        AGENTOS_CLAUDE_BIN: claude,
        AGENTOS_LOCAL_SUBSCRIPTIONS: '1',
        AGENTOS_CLAUDE_USAGE_CREDITS_DISABLED: '',
        AGENTOS_PUBLIC_URL: url,
        AGENTOS_SESSION_SECRET: secret(),
        GITHUB_ALLOWED_LOGIN: 'operator',
        AGENTOS_REPOSITORY: 'neon',
        DATABASE_URL: 'postgresql://trial:test@db.passerine.invalid/postgres',
        CRON_SECRET: cron,
      },
    },
  );
  let browser, page;
  try {
    await until(async () => {
      if (server.exitCode !== null)
        throw new Error('Next exited ' + server.exitCode);
      return fetch(url + '/api/health').then(
        (r) => r.ok,
        () => false,
      );
    }, 'control plane');
    browser = await chromium.launch();
    page = await browser.newPage({
      baseURL: url,
      viewport: { width: 1280, height: 1000 },
    });
    page.setDefaultTimeout(20000);
    await page.goto('/auth/local?returnTo=/');
    const original = page
      .getByRole('article', { name: 'Color the button', exact: true })
      .filter({ hasText: 'Cedar' });
    await original.getByText('Test this flow').click();
    const surface = original.getByRole('button', {
      name: 'Click inside the isolated preview',
    });
    const box = await surface.boundingBox();
    await surface.click({
      position: { x: (box.width * 60) / 1280, y: (box.height * 130) / 800 },
    });
    await original
      .getByRole('status')
      .filter({ hasText: /Cedar counter\s+1/ })
      .waitFor();
    await original.getByText('End test').click();
    await original.getByText('Request a change').click();
    await original
      .getByLabel('What should change?')
      .fill('Enlarge the button using the saved sizing decision.');
    await original.getByText('Create feedback task').click();
    await original.getByText(/Review paused feedback task/).click();
    await page.getByText('the previous revision').waitFor();
    const feedbackUrl = page.url();
    const queueId = feedbackUrl.split('#').at(-1);
    // Only memory contains this value. The specifier and implementer must both receive it.
    const padding = randomInt(30, 50);
    const decision = 'Button padding must be ' + padding + 'px.';
    await page
      .locator('details:not([inert]) > summary')
      .filter({ hasText: 'Project memory' })
      .click();
    await page.getByLabel('Decisions and constraints').fill(decision);
    await page.getByText('Save decisions').click();
    await page.getByText(/Project memory · 1/).waitFor();
    await page.goto('/configuration');
    // Both binaries are disposable fixtures. Confirming Claude must not
    // change the selected model until the operator explicitly chooses it.
    const model = page.locator('#run-model');
    const previous = await model.inputValue();
    await page.getByRole('button', { name: 'Finish setup' }).click();
    const connect = page.getByRole('button', { name: 'Connect Claude Code' });
    assert.equal(await connect.isDisabled(), true);
    await page
      .getByRole('checkbox', { name: /turned off paid usage credits/ })
      .check();
    await connect.click();
    const choose = page.getByRole('button', {
      name: 'Set Claude Code as default',
    });
    await choose.waitFor();
    assert.equal(await model.inputValue(), previous);
    await choose.click();
    await page
      .locator('#run-model-message')
      .filter({ hasText: 'Saved' })
      .waitFor();
    await page.goto(feedbackUrl);
    const queued = page.waitForResponse(
      (r) => r.url().endsWith('/' + queueId + '/status') && r.ok(),
    );
    await page
      .locator('#' + queueId)
      .getByRole('button', { name: 'Resume' })
      .click();
    await queued;
    // Exercise the authenticated cron endpoint instead of sleeping a minute
    // for the next built-in local sweep. The UI owns all operator actions.
    const sweep = () =>
      fetch(url + '/api/internal/workflows/reconcile', {
        headers: { authorization: 'Bearer ' + cron },
      }).then(async (r) => {
        assert.ok(r.ok, 'reconcile ' + r.status);
        assert.equal((await r.json()).failed, 0, 'Reconciliation failed');
      });
    await sweep();
    const runId = await until(async () => {
      const [item] = await repo.listBacklogItems(queueId);
      const run = item?.runId && (await repo.getRun(item.runId));
      if (run?.status === 'failed') throw new Error(JSON.stringify(run.error));
      return run?.status === 'waiting' && run.id;
    }, 'approval');
    // Reproduce the old failure. The operator leaves Cedar waiting while
    // another project fills both the Home and Inbox history windows.
    const at = new Date().toISOString();
    for (let i = 0; i < 50; i++)
      await repo.createRun({
        id: 'other-' + i,
        projectId: otherProject,
        pipeline: 'feature',
        status: 'succeeded',
        createdAt: at,
        updatedAt: at,
        completedAt: at,
      });
    assert.ok(
      !(await repo.listRuns({ order: 'desc', limit: 50 })).some(
        (run) => run.id === runId,
      ),
    );
    await page.goto('/');
    await page
      .getByText(/waiting for your approval: Revise Color the button/)
      .waitFor();
    const attention = page.locator('a[href="/inbox?runId=' + runId + '"]');
    await attention.waitFor();
    await page.screenshot({ path: join(evidence, 'waiting.png') });
    await page.goto('/inbox');
    await page.getByRole('button', { name: 'Approve request' }).waitFor();
    await page.goto('/');
    await attention.click();
    const approved = page.waitForResponse(
      (r) => r.url().endsWith('/approve') && r.ok(),
    );
    await page.getByRole('button', { name: 'Approve request' }).click();
    await approved;
    const delivered = await until(async () => {
      const run = await repo.getRun(runId);
      if (run.status === 'failed') throw new Error(JSON.stringify(run.error));
      return run.status === 'succeeded' && run;
    }, 'delivered revision');
    await sweep();
    assert.equal((await repo.getBacklog(queueId)).status, 'completed');
    assert.equal(delivered.input.projectMemory, decision);
    assert.equal(delivered.input.modelOverride, 'claude-code/subscription');
    assert.equal(origin.input.modelOverride, 'codex/chatgpt');
    assert.equal(delivered.input.chain.baseRunId, origin.id);
    const sha = delivered.output.publishedCommitSha;
    assert.equal(
      git(project.path, 'rev-parse', sha + '^'),
      origin.output.publishedCommitSha,
    );
    assert.ok(
      git(project.path, 'show', sha + ':index.html').includes(
        'padding:' + padding + 'px',
      ),
    );
    await page.goto('/');
    const revised = page.getByRole('article', {
      name: 'Revise Color the button',
      exact: true,
    });
    await revised.getByText('Verification passed', { exact: false }).waitFor();
    await revised.getByText('Compare revisions').click();
    await revised
      .getByText(origin.output.publishedCommitSha.slice(0, 8), { exact: true })
      .waitFor();
    await revised.getByText('After · ' + sha.slice(0, 8)).waitFor();
    for (const viewport of ['desktop', 'mobile']) {
      if (viewport === 'mobile')
        await revised.getByText('Mobile', { exact: true }).click();
      const images = [];
      for (const label of ['Previous', 'Delivered']) {
        const image = revised.getByRole('img', {
          name: label + ' revision · ' + viewport,
        });
        await image.waitFor();
        const width = await image.evaluate(async (el) => {
          await el.decode();
          return el.naturalWidth;
        });
        assert.equal(width, viewport === 'desktop' ? 1280 : 390);
        images.push(await image.getAttribute('src'));
      }
      assert.notEqual(images[0], images[1]);
      await revised.screenshot({ path: join(evidence, viewport + '.png') });
    }
    console.log(
      'Browser verified',
      origin.output.publishedCommitSha,
      sha,
      decision,
    );
  } catch (error) {
    if (page)
      console.error(
        (
          await page
            .locator('body')
            .innerText({ timeout: 2500 })
            .catch(() => '')
        ).slice(0, 1300),
      );
    throw error;
  } finally {
    try {
      await browser?.close();
    } finally {
      if (server.exitCode === null && server.signalCode === null) {
        const closed = new Promise((resolve) => server.once('exit', resolve));
        process.kill(-server.pid, 'SIGTERM');
        await closed;
      }
    }
  }
}
