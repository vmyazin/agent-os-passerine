import { seedTaskList } from './alpha-existing.mjs';
import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { join, resolve } from 'node:path';
import { readFileSync, mkdirSync, writeFileSync, unlinkSync } from 'node:fs';
import process from 'node:process';
import console from 'node:console';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL, URL } from 'node:url';
const { fetch } = globalThis;
const port = Number(process.env.PASSERINE_ALPHA_PORT ?? 3293);
const url = 'http://127.0.0.1:' + port;
const evidence = resolve('../../.turbo/alpha');
const secret = () => randomBytes(32).toString('hex');
async function until(check, label, timeout = 45000) {
  const end = Date.now() + timeout;
  do {
    const result = await check();
    if (result) return result;
    await delay(350);
  } while (Date.now() < end);
  throw new Error('Timed out waiting for ' + label);
}
export async function alphaBrowser({ root, env, repo }) {
  mkdirSync(evidence, { recursive: true });
  const cron = secret();
  const settings = {
    ...env,
    ANTHROPIC_API_KEY: 'synthetic-form-check-only',
    PATH: process.env.PATH,
    HOME: process.env.HOME,
    TMPDIR: process.env.TMPDIR,
    NODE_OPTIONS:
      '--import=' + pathToFileURL(resolve('scripts/trial-postgres.mjs')).href,
    NEXT_TELEMETRY_DISABLED: '1',
    // The test drives the real reconciliation endpoint at each checkpoint.
    // Disable Next's independent 10-second sweep during the restart trial.
    AGENTOS_E2E_SEED: 'enabled',
    PASSERINE_TRIAL_DIR: root,
    AGENTOS_PUBLIC_URL: url,
    AGENTOS_SESSION_SECRET: secret(),
    GITHUB_ALLOWED_LOGIN: 'operator',
    AGENTOS_REPOSITORY: 'neon',
    DATABASE_URL: 'postgresql://trial:test@db.passerine.invalid/postgres',
    CRON_SECRET: cron,
  };
  let server, browser, page;
  function launch() {
    return spawn(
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
        cwd: resolve('../../apps/control-plane'),
        stdio: 'inherit',
        env: settings,
      },
    );
  }
  async function start() {
    let canRelaunch = Boolean(server);
    let missing = 0;
    server = launch();
    await until(async () => {
      if (server.exitCode !== null || server.signalCode !== null)
        throw new Error('Next exited');
      const response = await fetch(url + '/api/health').catch(() => null);
      if (!response) return false;
      if (response.ok) return (await response.json()).status === 'ok';
      await response.body?.cancel();
      if (response.status !== 404)
        throw new Error('Health check returned HTTP ' + response.status);
      // In CI a restarted Next can report ready but serve only 404s.
      // Replace that process once within the same deadline, before any
      // browser action or workflow sweep. Never replay a project operation.
      if (++missing < 3) return false;
      if (!canRelaunch)
        throw new Error('Next repeatedly returned 404 for /api/health');
      console.warn(
        'Repeated 404s for /api/health after restart. Relaunching Next once.',
      );
      canRelaunch = false;
      missing = 0;
      await stop();
      server = launch();
      return false;
    }, 'local server');
  }
  async function stop() {
    if (server && server.exitCode === null && server.signalCode === null) {
      const stopped = new Promise((ok) => server.once('exit', ok));
      // Next forwards SIGTERM and waits for its own worker to finish.
      server.kill('SIGTERM');
      await stopped;
    }
  }
  async function sweep() {
    const r = await fetch(url + '/api/internal/workflows/reconcile', {
      headers: { authorization: 'Bearer ' + cron },
    });
    assert.ok(r.ok);
    assert.equal((await r.json()).failed, 0);
  }
  const button = (name) => page.getByRole('button', { name, exact: true });
  const field = (name) => page.getByLabel(name);
  async function action(name) {
    const pending = page.waitForResponse((r) => r.url().endsWith('/api/alpha'));
    const inline =
      /^(Save draft|Generate proposal|Continue with|Save for later|Revise with)/.test(
        name,
      );
    const before = inline
      ? await page.locator('#alpha').getAttribute('data-revision')
      : null;
    const loaded = inline
      ? null
      : page.waitForEvent('domcontentloaded').catch(() => null);
    await button(name).click();
    const r = await pending;
    if (!r.ok()) throw new Error(name + ' failed: ' + (await r.text()));
    if (inline)
      await page
        .locator('#alpha[data-revision]:not([data-revision="' + before + '"])')
        .waitFor();
    else await loaded;
  }
  async function generate() {
    assert.equal(await field('Allow one read-only').count(), 0);
    await action('Generate proposal with Codex');
  }
  async function baseline() {
    await field('Test command').waitFor();
    await page
      .getByRole('combobox', { name: 'Agent', exact: true })
      .selectOption('anthropic/claude-haiku-4-5');
    assert.equal(await field('Budget per task').inputValue(), '10');
    assert.equal(await field('Daily budget').inputValue(), '20');
    assert.equal(await field('Maximum attempts per task').count(), 0);
    await field('Allow this workspace').check();
    await page
      .getByRole('combobox', { name: 'Agent', exact: true })
      .selectOption('codex/chatgpt');
    assert.equal(await field('Allow this workspace').isChecked(), false);
    assert.equal(await field('Budget per task').count(), 0);
    assert.equal(await field('Daily budget').count(), 0);
    await page.getByText('Advanced limits', { exact: true }).click();
    assert.equal(await field('Maximum tasks per day').inputValue(), '10');
    assert.equal(await field('Maximum attempts per task').inputValue(), '2');
    assert.equal(await field('Maximum execution time').inputValue(), '15');
    await field('Maximum tasks per day').fill('8');
    await field('Maximum execution time').fill('12');
    await field('Allow this workspace').check();
    await button('Run baseline and configure').click();
  }
  async function configure(hasDraft = false) {
    await baseline();
    await page.getByRole('link', { name: 'Open project' }).click();
    await page.waitForURL('**/projects/*');
    if (hasDraft) {
      await button('Generate proposal with Codex').waitFor();
      assert.equal(await page.locator('.project-limits').count(), 0);
    } else {
      await page.getByText('8 tasks/day', { exact: true }).waitFor();
      await page
        .getByText('2 attempts per task · 12 min each', { exact: true })
        .waitFor();
    }
    return page.url().split('/projects/')[1];
  }
  async function draft(text) {
    await button('Plan from a brief').click();
    await field('Project brief').fill(text);
    await action('Save draft');
    await generate();
  }
  const current = async (id) =>
    (await repo.getProjectDocument(id, 'alpha:current'))?.data;
  async function advance(id, expected, restart = false) {
    const record = await current(id);
    assert.equal(record.status, 'running');
    const approvals = new Set();
    let snapshot = record;
    while (snapshot) {
      if (snapshot.approvedId) approvals.add(snapshot.approvedId);
      snapshot = snapshot.previousId
        ? (
            await repo.getProjectDocument(
              id,
              'alpha:revision:' + snapshot.previousId,
            )
          )?.data
        : null;
    }
    assert.equal(approvals.size, record.replaces ? 2 : 1);
    const items = await repo.listBacklogItems(record.backlogId);
    assert.ok(
      items[0]?.runId,
      'Approval must attach the first run without a sweep',
    );
    assert.equal(items[0].attempts.length, 1);
    for (const [i, item] of items.entries()) {
      if (i > 0) await sweep();
      const run = await until(async () => {
        const live = (await repo.listBacklogItems(record.backlogId)).find(
          (t) => t.id === item.id,
        );
        if (
          live.status === 'failed' ||
          (await repo.getBacklog(record.backlogId)).status === 'paused'
        )
          throw new Error('Task paused ' + JSON.stringify(live));
        const result = live.runId && (await repo.getRun(live.runId));
        if (['failed', 'waiting', 'cancelled'].includes(result?.status))
          throw new Error(
            'Unexpected run ' +
              JSON.stringify([result.status, result.error, result.output]),
          );
        return result?.status === 'succeeded' && result;
      }, 'publication ' + i);
      console.log('Published', run.id, run.output.publishedCommitSha);
      if (restart && i === 0) {
        await page.goto('about:blank');
        await stop();
        await start();
      }
    }
    await sweep();
    const done = await current(id);
    assert.equal(
      done.status,
      expected,
      JSON.stringify([done.status, done.message]),
    );
    const attempts = (await repo.listBacklogItems(record.backlogId)).map(
      (item) => item.attempts.length,
    );
    assert.deepEqual(
      attempts,
      items.map(() => 1),
    );
    console.log(
      'Scope approvals',
      approvals.size,
      'Planning requests',
      record.calls,
      'Task attempts',
      attempts,
    );
    return done;
  }
  // Reserved .invalid hosts never resolve. The page works without these files.
  const externalFiles =
    '<link rel="stylesheet" href="https://cdn.passerine.invalid/lib.css"><script src="https://cdn.passerine.invalid/lib.js"></script>';
  async function importWithBrief(localPath) {
    await page.goto('/projects');
    await page.getByRole('link', { name: 'Add project' }).click();
    await button('Import existing project').click();
    await page.getByRole('radio', { name: 'Local repository' }).click();
    await page.getByLabel('Repository path', { exact: true }).fill(localPath);
    await button('Inspect repository').click();
    await page
      .getByRole('combobox', { name: 'Project brief' })
      .selectOption('codex/chatgpt');
    await button('Import and draft brief').click();
    await page.waitForURL('**/projects/*');
    return new URL(page.url()).pathname.split('/').at(-1);
  }
  const briefRequests = () =>
    readFileSync(join(root, 'brief-requests'), 'utf8').trim().split('\n')
      .length;
  // A page split across files can never pass, so no request may be spent on it.
  async function separateFilesJourney() {
    const source = await seedTaskList(
      root,
      'separate-files',
      '# Separate files\n',
      '<script src="app.js"></script>',
    );
    const before = briefRequests();
    const id = await importWithBrief(source.localPath);
    const refused = page
      .getByRole('alert')
      .filter({ hasText: 'its own separate script or stylesheet files' });
    await refused.waitFor();
    assert.equal(briefRequests(), before);
    assert.equal(await current(id), undefined);
    await field('Project brief').fill('Show unfinished tasks');
    await field('Proposal agent').selectOption('codex/chatgpt');
    await action('Save draft');
    await page
      .getByRole('note')
      .filter({ hasText: 'can’t be delivered as an alpha' })
      .waitFor();
    await page.screenshot({ path: join(evidence, 'separate-files.png') });
    await field('Proposal agent').selectOption('codex/chatgpt');
    await button('Generate proposal with Codex').click();
    await refused.waitFor();
    const draft = await current(id);
    assert.deepEqual([draft.status, draft.calls], ['draft', 0]);
    console.log('Refused a page with separate files before any request');
  }
  // From an imported repository to a delivered feature, starting with the brief
  // the agent drafts. The first request fails and the second is held open so
  // the trial can refresh and reopen the project while it is running.
  async function repositoryBriefJourney() {
    const source = await seedTaskList(
      root,
      'household',
      '# Household\n\nTasks for a shared house.\n',
      externalFiles,
    );
    writeFileSync(join(source.localPath, 'README.md'), 'uncommitted notes');
    const requests = briefRequests;
    writeFileSync(join(root, 'refuse-brief'), '');
    const id = await importWithBrief(source.localPath);
    const alpha = page.locator('#alpha');
    await alpha.getByText('No brief yet', { exact: true }).waitFor();
    await alpha.getByText(/reached a usage limit/).waitFor();
    assert.equal(await field('Project brief').inputValue(), '');
    assert.equal(requests(), 1);

    const hold = join(root, 'hold-brief');
    writeFileSync(hold, '');
    await field('Proposal agent').selectOption('codex/chatgpt');
    await button('Draft from repository').click();
    try {
      await until(async () => {
        const record = await current(id);
        return record.status === 'drafting' && !record.message;
      }, 'reserved repository draft');
      const reopened = await page.context().newPage();
      for (const tab of [reopened, page]) {
        await tab.goto(url + '/projects/' + id);
        const panel = tab.locator('#alpha');
        await panel.getByText('Codex is drafting your brief').waitFor();
        await panel.getByRole('timer').waitFor();
        assert.equal(await panel.getByRole('button').count(), 0);
        assert.ok(await panel.getByLabel('Project brief').isHidden());
      }
      await page.screenshot({ path: join(evidence, 'brief-drafting.png') });
      await reopened.goto(url + '/');
      await reopened.getByText('Codex is drafting your brief').waitFor();
      await reopened.close();
      const pending = await current(id);
      const duplicate = await page.evaluate(
        async (body) =>
          (
            await fetch('/api/alpha', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                ...body,
                key: globalThis.crypto.randomUUID(),
              }),
            })
          ).status,
        {
          action: 'extract',
          projectId: id,
          revision: pending.revision,
          branch: 'main',
          modelId: 'codex/chatgpt',
          billing: 'subscription',
        },
      );
      assert.equal(duplicate, 409);
    } finally {
      unlinkSync(hold);
    }
    // The reopened page fills in by itself.
    const text = field('Project brief');
    await until(
      async () => /shared house/.test(await text.inputValue()),
      'repository draft',
    );
    assert.equal(requests(), 2);
    const drafted = await current(id);
    assert.deepEqual(
      [drafted.status, drafted.calls, drafted.briefOrigin.sha],
      ['draft', 2, source.sha],
    );
    const attribution = alpha.getByText(/^Drafted by Codex from \d+ files at/);
    assert.ok(
      (await attribution.innerText()).endsWith(source.sha.slice(0, 10)),
    );
    await text.fill(drafted.brief + ' Add a way to show unfinished tasks.');
    await action('Save draft');
    await attribution.getByText(/Edited by you/).waitFor();
    await attribution.click();
    await alpha.getByText('README.md', { exact: true }).waitFor();
    await page.screenshot({ path: join(evidence, 'brief-edited.png') });

    await page.goto('/setup?projectId=' + id);
    await configure(true);
    const notice = alpha.getByText(
      /scripts and stylesheets from other hosts\. They will not load/,
    );
    await notice.waitFor();
    await page.screenshot({ path: join(evidence, 'external-planning.png') });
    await generate();
    await button('Continue to build').click();
    await button('Approve and start').waitFor();
    assert.equal(await notice.count(), 1);
    assert.ok(await notice.isVisible());
    await page.screenshot({ path: join(evidence, 'external-approval.png') });
    await action('Approve and start');
    const delivered = await advance(id, 'ready');
    // Verification passed on a page that still asks for the blocked files.
    assert.ok(
      source
        .git('show', delivered.finalSha + ':index.html')
        .startsWith(externalFiles),
    );
    assert.deepEqual(delivered.briefOrigin, {
      ...drafted.briefOrigin,
      edited: true,
    });
    assert.equal(delivered.source.sha, source.sha);
    source.verify(delivered.finalSha);
    assert.equal(requests(), 2);
    console.log(
      'Repository brief survived refresh, kept its source and delivered',
      delivered.finalSha,
    );
  }
  try {
    await start();
    browser = await chromium.launch();
    const context = await browser.newContext({
      baseURL: url,
      viewport: { width: 1280, height: 2400 },
    });
    page = await context.newPage();
    page.setDefaultTimeout(16000);
    await page.goto('/auth/local?returnTo=/');
    const add = page.getByRole('link', { name: 'Add project' });
    await add.waitFor();
    await page.setViewportSize({ width: 1024, height: 720 });
    await page.screenshot({ path: join(evidence, 'empty-home.png') });
    await add.click();
    await until(
      () => button('Start from scratch').isEnabled(),
      'interactive project chooser',
    );
    await page.screenshot({ path: join(evidence, 'add-project.png') });
    await page.setViewportSize({ width: 390, height: 780 });
    await page.screenshot({ path: join(evidence, 'add-project-mobile.png') });
    await button('Start from scratch').click();
    await page.setViewportSize({ width: 1280, height: 2400 });
    await field('New project name').fill('invoices');
    await button('Create project').click();
    const id = await configure();
    const invoiceStart = Date.now();
    const home = await page.context().newPage();
    home.setDefaultTimeout(12000);
    await home.goto(url + '/');
    assert.equal(
      await home.getByRole('link', { name: 'Add project' }).count(),
      0,
    );
    const hold = join(root, 'hold-planning');
    writeFileSync(hold, '');
    await button('Plan from a brief').click();
    await field('Project brief').fill(
      'Create invoices for a client, calculate totals and mark them paid. Exclude PDF export and online payments.',
    );
    await action('Save draft');
    await home.getByText('Brief saved', { exact: true }).waitFor();
    const generating = generate();
    try {
      await page
        .getByText('Codex is preparing a proposal', { exact: true })
        .waitFor();
      await home
        .getByText('Codex is preparing a proposal', { exact: true })
        .waitFor();
      const reopened = await page.context().newPage();
      await reopened.goto(page.url());
      const planning = reopened.locator('#alpha');
      await planning.getByText('Codex is preparing a proposal').waitFor();
      await planning.getByRole('timer').waitFor();
      assert.equal(await planning.getByRole('button').count(), 0);
      assert.equal(
        await planning.getByRole('list', { name: 'Delivery stages' }).count(),
        0,
      );
      await reopened.close();
      await home.screenshot({ path: join(evidence, 'home-planning.png') });
      assert.equal((await repo.listBacklogs(id)).length, 0);
    } finally {
      unlinkSync(hold);
      await generating;
    }
    const choices = page.getByRole('radiogroup', { name: /How should tax/ });
    await choices.waitFor();
    assert.equal(await choices.getByRole('radio').count(), 4);
    assert.equal(await button('Continue with Codex').isDisabled(), true);
    await home.getByText('Codex has a question', { exact: true }).waitFor();
    await home.close();
    await page.goto('about:blank');
    await stop();
    await start();
    assert.equal((await current(id)).status, 'question');
    const at = new Date().toISOString();
    await repo.createProject({
      id: 'other',
      name: 'Other',
      createdAt: at,
      updatedAt: at,
    });
    for (let i = 0; i < 50; i++)
      await repo.createRun({
        id: 'other-' + i,
        projectId: 'other',
        pipeline: 'feature',
        status: 'succeeded',
        createdAt: at,
        updatedAt: at,
        completedAt: at,
      });
    await page.goto('/auth/local?returnTo=/');
    await page.getByText('How should tax affect the total?').waitFor();
    await page.goto('/inbox');
    await page.getByText('How should tax affect the total?').click();
    const manual = choices.getByRole('radio', { name: 'Write my own answer' });
    await manual.click();
    const custom = 'No tax. Use one currency and session-only data.';
    await field('Your answer').fill(custom);
    await choices.getByRole('radio', { name: 'Add a flat rate' }).click();
    assert.equal(await field('Your answer').count(), 0);
    await manual.click();
    assert.equal(await field('Your answer').inputValue(), custom);
    await action('Continue with Codex');
    await button('Continue to build').click();
    await button('Approve and start').waitFor();
    assert.equal((await repo.listBacklogs(id)).length, 0);
    await page
      .locator('#alpha')
      .screenshot({ path: join(evidence, 'proposal.png') });
    const proposal = await current(id);
    await page
      .getByText(/^Out of scope \(/)
      .first()
      .click();
    await page.locator('.plan-milestone > summary').first().click();
    const details = await page.locator('#alpha').innerText();
    for (const expected of [
      'Sample Studio',
      'Can edit index.html',
      'PDF export',
      '2 ordered tasks',
      'ChatGPT subscription',
      'node --test',
      'one attempt per task',
      'expires',
    ])
      assert.ok(details.includes(expected), expected);
    assert.ok(!details.includes(proposal.source.sha));
    assert.equal(details.split('one attempt per task').length, 2);
    await page.getByText('Project brief and planning details').click();
    await page.getByText(proposal.source.sha, { exact: true }).waitFor();
    await page.getByText('Test steps', { exact: true }).first().click();
    await page
      .getByText(/Expect Outstanding to show .*30.00/)
      .first()
      .waitFor();
    await page.getByText('Inspect 2 ordered tasks', { exact: false }).click();
    await page.getByText('index.html', { exact: true }).first().waitFor();
    await action('Approve and start');
    const stale = await page.evaluate(
      async ({ projectId, proposalId, revision }) =>
        (
          await fetch('/api/alpha', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              action: 'approve',
              key: globalThis.crypto.randomUUID(),
              projectId,
              proposalId,
              revision,
            }),
          })
        ).status,
      { projectId: id, proposalId: proposal.id, revision: proposal.revision },
    );
    assert.equal(stale, 409);
    assert.equal((await repo.listBacklogs(id)).length, 1);
    await page.getByRole('link', { name: 'View backlog' }).waitFor();
    const active = page.getByRole('link', { name: 'View run activity' });
    await active.waitFor();
    const firstRun = (
      await repo.listBacklogItems((await current(id)).backlogId)
    )[0].runId;
    assert.equal(await active.getAttribute('href'), '/runs/' + firstRun);
    assert.equal(
      await page
        .getByText('Approved plan and requirements')
        .evaluate((e) => e.parentElement.open),
      false,
    );
    await page.setViewportSize({ width: 957, height: 1035 });
    const box = await active.boundingBox();
    assert.ok(box && box.y > 0 && box.y + box.height < 1035);
    await page.screenshot({ path: join(evidence, 'active-project.png') });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: join(evidence, 'active-mobile.png') });
    assert.ok(
      await page
        .locator('#alpha')
        .evaluate((el) => el.scrollWidth <= el.clientWidth),
    );
    await page.setViewportSize({ width: 1280, height: 2400 });
    const overview = await page.context().newPage();
    await overview.goto(url + '/');
    assert.equal(
      await overview
        .getByRole('link', { name: 'View run activity' })
        .getAttribute('href'),
      '/runs/' + firstRun,
    );
    await overview.getByText(/Milestone · Record invoices/).waitFor();
    await page
      .locator('#alpha')
      .getByText(/Milestone · Record invoices/)
      .waitFor();
    await overview.close();
    await page
      .getByText('Waiting for the next task', { exact: true })
      .waitFor();
    const delivery = await advance(id, 'manual', true);
    console.log('Time to delivery review (ms)', Date.now() - invoiceStart);
    await page.goto('/');
    const panel = page.getByRole('region', { name: 'Alpha evidence' });
    await panel.getByText('Needs your test', { exact: true }).waitFor();
    assert.ok(await button('Accept alpha').isDisabled());
    // Direct app access must stay separate from evidence and owner acceptance.
    const open = page.context().waitForEvent('page');
    await panel.getByRole('button', { name: 'Run app', exact: true }).click();
    const appTab = await open;
    await appTab.getByLabel('Client', { exact: true }).fill('Sample Studio');
    for (const [name, value] of [
      ['Quantity 1', '2'],
      ['Unit price 1', '12.50'],
      ['Quantity 2', '1'],
      ['Unit price 2', '5'],
    ])
      await appTab.getByLabel(name).fill(value);
    await appTab.getByRole('button', { name: 'Create invoice' }).click();
    assert.equal(await appTab.getByLabel('Outstanding').innerText(), '30.00');
    const address = appTab.url();
    assert.equal(new URL(address).hostname, '127.0.0.1');
    assert.notEqual(new URL(address).port, String(port));
    await appTab.close();
    await page.goto('/projects/' + id);
    await page.reload();
    const reopen = page.getByRole('link', { name: 'Open app', exact: true });
    await reopen.waitFor();
    assert.equal(await reopen.getAttribute('href'), address);
    await button('Stop app').click();
    await button('Run app').waitFor();
    await assert.rejects(fetch(address));
    assert.equal((await current(id)).status, 'manual');
    await page.goto('/');
    await panel.getByRole('button', { name: 'Mobile', exact: true }).click();
    await panel.locator('img').first().waitFor();
    await panel.screenshot({ path: join(evidence, 'checks.png') });
    await field('Test result for layout').fill(
      'Reviewed the mobile form in the synthetic trial.',
    );
    await action('Record passing test');
    await panel.getByText('Ready for review', { exact: true }).waitFor();
    await action('Accept alpha');
    assert.equal((await current(id)).status, 'accepted');
    console.log('Invoice alpha accepted', delivery.finalSha);

    await page.goto('/projects/' + id);
    await button('Add a feature').waitFor();
    assert.equal(await page.locator('#alpha img').count(), 0);
    await page.getByText('Preview, evidence and scope changes').click();
    await page.getByText('Request a scope change', { exact: true }).click();
    await field('What should change in this alpha?').fill(
      'Change the title to Studio invoice',
    );
    await action('Draft scope change');
    await generate();
    await action('Decline scope change');
    assert.equal((await current(id)).status, 'paused');
    await page.getByText('Request a scope change', { exact: true }).click();
    await field('What should change in this alpha?').fill(
      'Use Studio invoice as the heading',
    );
    await action('Draft scope change');
    await generate();
    await button('Continue to build').click();
    await action('Approve change and start');
    const updated = await advance(id, 'manual');
    assert.equal(updated.source.sha, delivery.finalSha);
    assert.equal(updated.calls, 4);
    const revisionRun = await repo.getRun(updated.finalRunId);
    assert.equal(revisionRun.input.chain.baseCommitSha, delivery.finalSha);
    console.log('Approved replacement built on', delivery.finalSha);

    const existing = await seedTaskList(root);
    await page.goto('/projects');
    await add.click();
    await button('Import existing project').click();
    await page.getByRole('radio', { name: 'Local repository' }).click();
    await page
      .getByLabel('Repository path', { exact: true })
      .fill(existing.localPath);
    await button('Inspect repository').click();
    // Keep this manual-entry trial independent of the connected subscriptions.
    // The repository-generated brief has its own journey below.
    await page
      .getByRole('combobox', { name: 'Project brief' })
      .selectOption('');
    await button('Import and open project').click();
    await page.waitForURL('**/projects/*');
    const imported = page.url().split('/projects/')[1];
    await button('Plan from a brief').click();
    const taskStart = Date.now();
    await field('Project brief').fill(
      'Add a way to show only unfinished tasks in this local task list. Keep the original list and completion behavior.',
    );
    await action('Save draft');
    assert.ok(await button('Generate proposal').isDisabled());
    await field('Proposal agent').selectOption('claude-code/subscription');
    assert.ok(await button('Generate proposal with Claude Code').isEnabled());
    await page.goto('/setup?projectId=' + imported);
    const restore = existing.breakBaseline();
    await page.reload();
    await baseline();
    await page.getByText(/Baseline failed\./).waitFor();
    assert.equal(await repo.getLatestConfigRevision(imported), undefined);
    restore();
    await page.reload();
    const tasks = await configure(true);
    assert.equal(tasks, imported);
    await generate();
    const planned = await current(tasks);
    assert.equal(planned.source.sha, existing.sha);
    existing.git(
      'commit',
      '--allow-empty',
      '-qm',
      'Advance source after planning',
    );
    await button('Continue to build').click();
    await button('Approve and start').click();
    await page
      .getByRole('alert')
      .filter({ hasText: 'starting branch moved' })
      .waitFor();
    assert.equal((await repo.listBacklogs(tasks)).length, 0);
    existing.git(
      'update-ref',
      'refs/heads/main',
      existing.sha,
      existing.git('rev-parse', 'HEAD'),
    );
    await action('Approve and start');
    const feature = await advance(tasks, 'ready');
    console.log('Time to feature review (ms)', Date.now() - taskStart);
    existing.verify(feature.finalSha);
    const ref =
      'refs/heads/' +
      (await repo.getRun(feature.finalRunId)).output.publishedBranch;
    existing.git('update-ref', ref, existing.sha, feature.finalSha);
    await sweep();
    const staleEvidence = await current(tasks);
    assert.equal(staleEvidence.status, 'failed');
    assert.match(staleEvidence.message, /revision or its evidence/);
    existing.git('update-ref', ref, feature.finalSha, existing.sha);
    await page.goto('/projects/' + tasks);
    await action('Retry verification');
    await sweep();
    const rechecked = await current(tasks);
    assert.equal(rechecked.status, 'ready');
    assert.notEqual(rechecked.evidenceId, feature.evidenceId);
    assert.equal(rechecked.finalSha, feature.finalSha);
    await page.goto('/');
    const taskPanel = page
      .locator('article.alpha-plan')
      .filter({ hasText: 'Filter the existing list' });
    await taskPanel.getByText('Ready for review', { exact: true }).waitFor();
    await taskPanel.locator('img').first().waitFor();
    await taskPanel.screenshot({ path: join(evidence, 'existing.png') });
    await taskPanel.getByRole('button', { name: 'Accept alpha' }).click();
    await until(
      async () => (await current(tasks)).status === 'accepted',
      'feature acceptance',
    );
    assert.equal((await current(id)).status, 'manual');
    console.log('Task list alpha accepted', feature.finalSha);

    // A scope change the owner drops must not cost them the accepted app.
    await page.goto('/projects/' + tasks);
    await page.getByText('Preview, evidence and scope changes').click();
    await page.getByText('Request a scope change', { exact: true }).click();
    await field('What should change in this alpha?').fill('Sort by date');
    await action('Draft scope change');
    const working = page
      .getByLabel('Completed feature')
      .locator('option', { hasText: 'Latest working revision' });
    assert.equal(await working.getAttribute('value'), feature.finalRunId);
    await action('Decline scope change');
    assert.equal((await current(tasks)).status, 'paused');
    await button('Add a feature').click();
    const from = page.getByLabel('Start from');
    assert.equal(await from.inputValue(), feature.finalRunId);
    await page.getByLabel('Title', { exact: true }).fill('Rename the list');
    await field('What should it build?').fill('Call the list Errands.');
    await button('Start run').click();
    await page.waitForURL('**/runs/*');
    const nextRun = decodeURIComponent(
      new URL(page.url()).pathname.split('/').at(-1),
    );
    const settled = (status) =>
      until(async () => {
        const run = await repo.getRun(nextRun);
        if (run.status === 'failed') throw new Error(JSON.stringify(run.error));
        return run.status === status && run;
      }, 'continued feature ' + status);
    await settled('waiting');
    await page.goto('/inbox?runId=' + nextRun);
    const approved = page.waitForResponse((r) => r.url().endsWith('/approve'));
    await button('Approve request').click();
    assert.ok((await approved).ok());
    const continued = await settled('succeeded');
    assert.equal(continued.input.chain.baseRunId, feature.finalRunId);
    const continuedSha = continued.output.publishedCommitSha;
    assert.equal(
      existing.git('rev-parse', continuedSha + '^'),
      feature.finalSha,
    );
    const page2 = existing.git('show', continuedSha + ':index.html');
    assert.match(page2, /<h1>Errands/);
    assert.match(page2, /alpha-filter/);
    await page.goto('/projects/' + tasks);
    assert.equal(await working.getAttribute('value'), nextRun);
    console.log(
      'Continued from the accepted app after declining a change',
      continuedSha,
    );
    await page.goto('/projects/' + tasks + '/settings');
    await page.getByText('Advanced configuration', { exact: true }).click();
    await button('Edit configuration').click();
    const yaml = field('Project configuration YAML');
    const original = await yaml.inputValue();
    assert.match(original, /tasksPerDay: 8\b/);
    await yaml.fill(original.replace('tasksPerDay: 8', 'tasksPerDay: 7'));
    await button('Preview changes').click();
    await field('Configuration preview')
      .getByText(/tasksPerDay/)
      .waitFor();
    const applied = page.waitForResponse((r) =>
      r.url().endsWith('/api/setup/apply'),
    );
    await button('Apply configuration').click();
    assert.equal((await applied).status(), 201);
    await page
      .getByText(/Configuration saved\. Revision \d+ is active/)
      .waitFor();
    await page.goto('/projects/' + tasks);
    await page.getByText('Request a scope change', { exact: true }).click();
    await field('What should change in this alpha?').fill('Change the title');
    await action('Draft scope change');
    assert.equal(await field('Allow one read-only').count(), 0);
    await button('Generate proposal with Codex').click();
    await page
      .getByRole('alert')
      .filter({ hasText: 'Configuration changed' })
      .waitFor();
    await page.getByText('Start a fresh brief', { exact: true }).click();
    await field('New project brief').fill('Update the unfinished task filter');
    await action('Close plan and save fresh brief');
    const fresh = await current(tasks);
    assert.deepEqual(
      [
        fresh.status,
        fresh.approvedId,
        fresh.source,
        fresh.calls,
        fresh.replaces,
      ],
      ['draft', null, null, 0, null],
    );
    // Saving reloads the page, and the button stays disabled until it hydrates.
    await page
      .getByRole('button', {
        name: 'Generate proposal with Codex',
        exact: true,
        disabled: false,
      })
      .waitFor();
    assert.ok(
      await repo.getProjectDocument(
        tasks,
        'alpha:evidence:' +
          rechecked.approvedId +
          ':' +
          rechecked.finalSha +
          ':' +
          rechecked.evidenceId,
      ),
    );
    await generate();
    const restarted = await current(tasks);
    assert.equal(restarted.status, 'proposal');
    assert.equal(restarted.source.subscription.tasksPerDay, 7);
    assert.equal(restarted.source.parentRunId, null);
    assert.equal(restarted.approvedId, null);
    await page.getByText('Project brief and planning details').click();
    await action('Discard draft');
    console.log(
      'Fresh brief preserved evidence and rechecked the new baseline after reconfiguration',
    );

    await repositoryBriefJourney();
    await separateFilesJourney();

    await page.goto('/setup');
    await button('Start from scratch').click();
    for (const clipped of [false, true]) {
      await field('New project name').fill(clipped ? 'clipped' : 'negative');
      await button('Create project').click();
      const bad = await configure();
      await draft(
        clipped
          ? 'Invoice tracker clipped case'
          : 'Invoice tracker regression case',
      );
      await choices
        .getByRole('radio', { name: /Exclude tax, recommended/i })
        .click();
      await action('Save for later');
      assert.equal((await current(bad)).calls, 1);
      await action('Continue with Codex');
      await button('Continue to build').click();
      await page.getByText('2 tasks planned · 8 remaining today').waitFor();
      const day = 'subscription:day:' + new Date().toISOString().slice(0, 10);
      const occupied = await repo.saveProjectDocument(
        bad,
        day,
        0,
        Array.from({ length: 7 }, (_, i) => 'hold:item:competing-' + i),
      );
      assert.ok(occupied);
      await button('Approve and start').click();
      await page
        .getByRole('alert')
        .filter({ hasText: '1 remaining' })
        .waitFor();
      assert.equal((await repo.listBacklogs(bad)).length, 0);
      await page.reload();
      await button('Continue to build').click();
      await page.getByText('2 tasks planned · 1 remaining today').waitFor();
      assert.ok(await button('Approve and start').isDisabled());
      assert.ok(await repo.saveProjectDocument(bad, day, 1, []));
      await page.reload();
      await button('Continue to build').click();
      await action('Approve and start');
      const broken = await advance(bad, 'failed');
      const checks = (
        await repo.getProjectDocument(
          bad,
          'alpha:evidence:' +
            broken.approvedId +
            ':' +
            broken.finalSha +
            ':' +
            broken.evidenceId,
        )
      ).data;
      assert.equal(checks.baseline, 'passed');
      assert.equal(checks.checks[0].passed, false);
      assert.match(
        checks.checks[0].observed,
        clipped ? /Outstanding = hidden/ : /25.00/,
      );
      await page.goto('/projects/' + bad);
      assert.ok(await button('Accept alpha').isDisabled());
      for (const fields of [
        {
          action: 'observe',
          journeyId: 'layout',
          passed: true,
          observed: 'Simulated pass',
        },
        { action: 'accept' },
      ]) {
        const status = await page.evaluate(
          async (body) =>
            (
              await fetch('/api/alpha', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  ...body,
                  key: globalThis.crypto.randomUUID(),
                }),
              })
            ).status,
          {
            ...fields,
            projectId: bad,
            sha: broken.finalSha,
            revision: broken.revision,
          },
        );
        assert.equal(status, 409);
      }
      assert.equal((await current(bad)).status, 'failed');
      console.log(
        clipped
          ? 'Rejected clipped total and manual override'
          : 'Rejected hidden total and earlier journey regression',
        broken.finalSha,
      );
      await page.goto('/setup');
      await button('Start from scratch').click();
    }
    await field('New project name').fill('discovery');
    await button('Create project').click();
    const interrupted = await configure();
    await draft('Invoice tracker discovery case');
    await choices
      .getByRole('radio', { name: /Exclude tax, recommended/i })
      .click();
    await action('Continue with Codex');
    await button('Continue to build').click();
    await action('Approve and start');
    const started = await current(interrupted);
    const first = (await repo.listBacklogItems(started.backlogId))[0];
    const published = await until(async () => {
      const run = await repo.getRun(first.runId);
      return run.status === 'succeeded' && run.output.publishedCommitSha;
    }, 'first discovery task');
    await sweep();
    const second = (await repo.listBacklogItems(started.backlogId))[1];
    await until(
      async () => (await repo.getRun(second.runId)).status === 'failed',
      'discovery pause',
    );
    await sweep();
    const stopped = await current(interrupted);
    assert.equal(stopped.status, 'paused');
    assert.match(stopped.message, /payment gateway/);
    assert.equal(
      (await repo.getRun(second.runId)).output?.publishedCommitSha,
      undefined,
    );
    await sweep();
    assert.equal((await current(interrupted)).revision, stopped.revision);
    await page.goto('/');
    await page
      .getByText(/Worker discovery/)
      .first()
      .waitFor();
    await page.goto('/projects/' + interrupted);
    await page.getByText('Request a scope change', { exact: true }).click();
    assert.match(
      await field('What should change in this alpha?').inputValue(),
      /Record a payment locally/,
    );
    await action('Draft scope change');
    await generate();
    const change = await current(interrupted);
    assert.equal(change.source.sha, published);
    assert.equal(change.source.parentRunId, first.runId);
    const diff = page.getByRole('region', { name: 'Scope changes' });
    for (const fragment of [
      '1 task preserved',
      '1 remaining task',
      'Changed check',
      'index.html',
      '12 min',
      'node --test',
      published.slice(0, 10),
    ])
      await diff.getByText(fragment, { exact: false }).first().waitFor();
    await button('Continue to build').click();
    await action('Approve change and start');
    const fixed = await advance(interrupted, 'manual');
    assert.notEqual(fixed.finalSha, published);
    console.log(
      'Worker discovery paused safely, preserved the prefix and verified the approved replacement',
    );

    // No project configuration, repository access or worker grants.
    await page.goto('/settings');
    await field('Default model for new runs').selectOption(
      'claude-code/subscription',
    );
    const saved = page.waitForResponse((r) =>
      r.url().endsWith('/api/settings/run-model'),
    );
    await button('Save model').click();
    assert.ok((await saved).ok());
    await page.goto('/projects/other');
    await button('Plan from a brief').click();
    await field('Project brief').fill('Track invoices and payments');
    await button('Generate proposal with Claude Code').waitFor();
    assert.equal(await field('Proposal agent').count(), 0);
    assert.doesNotMatch(await page.locator('#alpha').innerText(), /ChatGPT/);
    await action('Generate proposal with Claude Code');
    await page.getByText('Claude Code has a question').waitFor();
    await page.getByRole('radio', { name: /Exclude tax/ }).click();
    await action('Continue with Claude Code');
    await page.getByText(/Planned with Claude Code/).waitFor();
    assert.equal(await button('Approve and start').count(), 0);
    const review = await current('other');
    assert.equal(review.status, 'proposal');
    assert.equal(review.source, null);
    assert.equal(review.plannerModelId, 'claude-code/subscription');
    assert.equal(review.calls, 2);
    const downloading = page.waitForEvent('download');
    await page.getByText('Export', { exact: true }).click();
    await button('Download').click();
    const file = await downloading;
    assert.match(file.suggestedFilename(), /proposal-other.txt/);
    assert.match(
      readFileSync(await file.path(), 'utf8'),
      /No tax for this alpha/,
    );
    await button('Revise plan').click();
    await field('What should change?').fill('Keep it compact.');
    await action('Revise with Claude Code');
    const revised = await current('other');
    assert.equal(revised.status, 'proposal');
    assert.equal(revised.calls, 3);
    assert.equal(revised.answers.at(-1).answer, 'Keep it compact.');
    assert.equal((await repo.listBacklogs('other')).length, 0);
    // Start from the same brief-only state, with a new, unconfigured local repository.
    await page.goto('/setup');
    await button('Start from scratch').click();
    await field('New project name').fill('inline-build');
    await button('Create project').click();
    await page.getByRole('link', { name: 'Plan from a brief' }).click();
    const projectUrl = page.url();
    const localId = new URL(projectUrl).pathname.split('/').at(-1);
    // This link opens the panel in the server HTML. fill() ignores inert, and
    // React clears text entered before it takes over.
    await page.locator('#alpha > .alpha-details:not([inert])').waitFor();
    await field('Project brief').fill('Track invoices and payments');
    await action('Generate proposal with Claude Code');
    await page.getByRole('radio', { name: /Exclude tax/ }).click();
    await action('Continue with Claude Code');
    const briefOnly = await current(localId);
    assert.equal(briefOnly.source, null);
    assert.equal(await page.locator('.plan-milestone[open]').count(), 0);
    await page.setViewportSize({ width: 390, height: 844 });
    await button('Continue to build').click();
    await button('Allow access and run checks').waitFor();
    assert.ok(
      await page.evaluate(
        () =>
          globalThis.document.documentElement.scrollWidth <=
          globalThis.innerWidth,
      ),
    );
    await page.screenshot({
      path: join(evidence, 'inline-mobile.png'),
      fullPage: true,
    });
    await page.setViewportSize({ width: 1280, height: 1050 });
    await button('Allow access and run checks').click();
    await button('Approve and start').waitFor();
    const prepared = await current(localId);
    assert.equal(prepared.source.modelId, 'claude-code/subscription');
    assert.deepEqual(prepared.plan, briefOnly.plan);
    assert.deepEqual(prepared.answers, briefOnly.answers);
    assert.equal(prepared.calls, briefOnly.calls);
    assert.equal((await repo.listBacklogs(localId)).length, 0);
    await page.screenshot({ path: join(evidence, 'inline-approval.png') });
    await action('Approve and start');
    await advance(localId, 'manual');
    await button('Run app').click();
    const embedded = page.frameLocator('iframe[title="Local app"]');
    await embedded.getByLabel('Client', { exact: true }).fill('Sample Studio');
    await embedded.getByLabel('Quantity 1').fill('2');
    await embedded.getByLabel('Unit price 1').fill('8');
    await embedded.getByRole('button', { name: 'Create invoice' }).click();
    assert.equal(await embedded.getByLabel('Outstanding').innerText(), '16.00');
    assert.equal(new URL(page.url()).pathname, new URL(projectUrl).pathname);
    assert.equal((await current(localId)).status, 'manual');
    await page.screenshot({ path: join(evidence, 'inline-running.png') });
    await button('Stop app').click();
    await button('Run app').waitFor();
    console.log('Claude brief to interactive local app passed.');
  } catch (error) {
    if (page)
      console.error(
        (
          await page
            .locator('body')
            .innerText({ timeout: 2000 })
            .catch(() => '')
        ).slice(0, 1700),
      );
    throw error;
  } finally {
    await browser?.close();
    await stop();
  }
}
