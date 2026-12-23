// tests/e2e/scaffold.spec.ts
import { execFileSync } from 'node:child_process';
import { expect, test } from '@playwright/test';
import {
  issueSession,
  SESSION_COOKIE,
} from '../../apps/control-plane/src/auth/auth';
import { timeOfDayGreeting } from '../../apps/control-plane/src/ui/time-of-day-greeting';

test.beforeEach(async ({ context, page }, testInfo) => {
  const session = issueSession(
    {
      clientId: 'e2e',
      clientSecret: 'e2e',
      allowedLogin: 'test-operator',
      publicUrl: 'http://127.0.0.1:3107',
      sessionSecret: '0123456789abcdef0123456789abcdef',
    },
    'test-operator',
    new Date(),
  );
  await context.addCookies([
    {
      name: SESSION_COOKIE,
      value: session,
      url: 'https://127.0.0.1:3107',
      httpOnly: true,
      secure: true,
      sameSite: 'Lax',
    },
  ]);
  // /login redirects signed-in operators, which destroyed the old
  // evaluate() context. Hit a public JSON route so the origin cookie
  // is available without rendering the app shell or HomePage first.
  await page.goto('/api/health');
  // The import flow deliberately starts from an empty in-memory directory and
  // does not need the unrelated artifact fixture (which is immutable across
  // repeated local smoke runs).
  if (
    testInfo.title.includes('keyboard-import') ||
    testInfo.title.includes('folder picker')
  )
    return;
  const seeded = await page.evaluate(
    async () => (await fetch('/api/test/seed', { method: 'POST' })).ok,
  );
  expect(seeded).toBeTruthy();
});

test('control plane renders its accessible dashboard', async ({ page }) => {
  await page.goto('/');

  await expect(
    page.getByRole('heading', {
      level: 1,
      name: `${timeOfDayGreeting()}, test-operator.`,
    }),
  ).toBeVisible();
  await expect(
    page.getByRole('navigation', { name: 'Primary navigation' }),
  ).toBeVisible();
  await expect(
    page.getByRole('complementary').getByRole('button', { name: 'Sign Out' }),
  ).toBeVisible();
  await expect(
    page.getByLabel('Primary navigation').getByRole('link'),
  ).toHaveCount(4);
  await expect(page.getByRole('link', { name: 'Settings' })).toHaveAttribute(
    'href',
    '/settings',
  );
  await expect(page.getByRole('link', { name: 'Projects, 1' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Setup' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Add project' })).toHaveCount(0);
});

test('operator timezone persists and formats absolute UI times', async ({
  page,
}) => {
  await page.goto('/configuration');
  const selector = page.getByRole('combobox', { name: 'Timezone' });
  await expect(selector).toHaveValue('UTC');

  const preview = page.getByText('Preview ·');
  const originalPreview = await preview.innerText();
  await selector.fill('America/Sao_Paulo');
  await expect(preview).not.toHaveText(originalPreview);
  await page.getByRole('button', { name: 'Save timezone' }).click();
  await expect(
    page.getByText('Saved. Updating displayed times…'),
  ).toBeVisible();

  await page.reload();
  await expect(selector).toHaveValue('America/Sao_Paulo');
  await expect(
    page.getByRole('button', { name: 'Save timezone' }),
  ).toBeDisabled();

  await page.goto('/inbox');
  // The fixture is noon UTC. Absolute timestamps omit the zone suffix.
  await expect(
    page.getByLabel('Selected request').locator('time').first(),
  ).toHaveText('Aug 17, 2026, 9:00 AM');

  // Leave the shared e2e identity at the backward-compatible default for
  // tests that follow this one.
  await page.goto('/configuration');
  await page.getByRole('combobox', { name: 'Timezone' }).fill('UTC');
  await page.getByRole('button', { name: 'Save timezone' }).click();
  await expect(
    page.getByText('Saved. Updating displayed times…'),
  ).toBeVisible();
});

test('operator can open projects from the metric card by keyboard', async ({
  page,
}) => {
  await page.goto('/');

  const summary = page.getByRole('region', { name: 'Workspace summary' });
  const projectsMetric = summary.getByRole('link', {
    name: /^Projects 1 \d+ open milestones$/,
  });
  await projectsMetric.focus();
  await expect(projectsMetric).toBeFocused();
  await page.keyboard.press('Enter');

  await expect(page).toHaveURL('/projects');
  await expect(
    page.getByRole('heading', { level: 1, name: 'Projects' }),
  ).toBeVisible();
});

test('operator can open the projects directory', async ({ page }) => {
  await page.goto('/projects');

  await expect(
    page.getByRole('heading', { level: 1, name: 'Projects' }),
  ).toBeVisible();
  await expect(page.getByRole('table', { name: 'Projects' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'E2E Project' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Projects, 1' })).toHaveAttribute(
    'aria-current',
    'page',
  );
});

test('operator can keyboard-import a local project and browse commits', async ({
  page,
}, testInfo) => {
  // PR checkouts can have a detached HEAD and only a single commit.
  const repository = testInfo.outputPath('history');
  const env = {
    ...process.env,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: '/dev/null',
  };
  execFileSync(
    'git',
    ['init', '--quiet', '--template=', '-b', 'main', repository],
    { env },
  );
  for (let i = 1; i <= 26; i++) {
    execFileSync(
      'git',
      [
        '-C',
        repository,
        '-c',
        'user.name=Test operator',
        '-c',
        'user.email=operator@example.invalid',
        'commit',
        '--quiet',
        '--allow-empty',
        '-m',
        `Revision ${i}`,
      ],
      { env },
    );
  }

  await page.goto('/projects');
  await page.getByRole('link', { name: 'Add project' }).click();
  const trigger = page.getByRole('button', { name: 'Import existing project' });
  await trigger.click();
  const dialog = page.getByRole('dialog', {
    name: 'Import an existing project',
  });
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).not.toBeVisible();
  await expect(trigger).toBeFocused();

  await trigger.click();
  const local = page.getByRole('radio', { name: 'Local repository' });
  await local.focus();
  await page.keyboard.press('Space');
  await expect(local).toBeChecked();
  await page.getByLabel('Repository path', { exact: true }).fill(repository);
  await page.getByRole('button', { name: 'Inspect repository' }).click();
  await expect(page.getByLabel('Default branch')).toHaveValue('main');
  await expect(dialog.getByText('Repository found')).toHaveCount(0);
  await expect(
    dialog.getByRole('button', { name: 'Inspect repository' }),
  ).toHaveCount(0);
  const brief = dialog.getByRole('combobox', { name: 'Project brief' });
  if (await brief.isVisible()) await brief.selectOption('');
  await page.getByRole('button', { name: 'Import and open project' }).click();

  await expect(page).toHaveURL(/\/projects\/project_/);
  await expect(
    page.getByRole('link', { name: 'Configure local execution' }),
  ).toHaveCount(1);
  await expect(page.getByText('Default branch')).toBeHidden();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByText('Project details', { exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'Copy repository location' }),
  ).toBeVisible();
  await expect(page.locator('.project-provenance-list')).toContainText(
    repository,
  );
  expect(
    await page
      .locator('.app-content-scroll')
      .first()
      .evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBe(0);
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.getByText('Commit history', { exact: true }).click();
  await expect(page.getByText('Default branch')).toBeVisible();
  await expect(page.locator('.commit-feed-item').first()).toBeVisible();

  const loadMore = page.getByRole('button', { name: 'Load 25 more' });
  const rows = page.locator('.commit-feed-item');
  await expect(rows).toHaveCount(25);
  await expect(loadMore).toBeVisible();
  await page.route(
    '**/api/projects/*/commits?cursor=*',
    async (route) =>
      route.fulfill({
        status: 502,
        contentType: 'application/json',
        body: JSON.stringify({
          error: { code: 'provider_unavailable', message: 'Unavailable' },
        }),
      }),
    { times: 1 },
  );
  await loadMore.click();
  await expect(page.getByText('Could not load more commits.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Retry' })).toBeVisible();
  await expect(rows).toHaveCount(25);
  await page.getByRole('button', { name: 'Retry' }).click();
  await expect(rows).toHaveCount(26);
  await expect(loadMore).toHaveCount(0);
});

test('operator can enter a repository path with the folder picker or manually', async ({
  page,
}) => {
  let pickerRequest = 0;
  await page.route('**/api/projects/import/select-directory', async (route) => {
    pickerRequest += 1;
    if (pickerRequest === 1) {
      await route.fulfill({
        contentType: 'application/json',
        body: JSON.stringify({
          status: 'selected',
          path: process.cwd(),
        }),
      });
      return;
    }
    if (pickerRequest === 2) {
      await route.fulfill({
        contentType: 'application/json',
        body: JSON.stringify({ status: 'cancelled' }),
      });
      return;
    }
    await route.fulfill({
      status: 503,
      contentType: 'application/json',
      body: JSON.stringify({
        error: {
          code: 'directory_picker_failed',
          message: 'Could not open the macOS folder picker.',
        },
      }),
    });
  });
  await page.goto('/projects');
  await page.getByRole('link', { name: 'Add project' }).click();
  await page.getByRole('button', { name: 'Import existing project' }).click();
  await page.getByRole('radio', { name: 'Local repository' }).click();

  const path = page.getByLabel('Repository path', { exact: true });
  const choose = page.getByRole('button', { name: 'Choose folder…' });
  if (process.platform !== 'darwin') {
    await expect(choose).toHaveCount(0);
    await expect(path).toBeEditable();
    await path.fill('/home/operator/project');
    await expect(path).toHaveValue('/home/operator/project');
    await expect(
      page.getByRole('button', { name: 'Inspect repository' }),
    ).toBeEnabled();
    expect(pickerRequest).toBe(0);
    return;
  }
  await choose.click();
  await expect(path).toHaveValue(process.cwd());
  await expect(path).toBeFocused();

  await path.fill('/Users/operator/keep-this-path');
  await choose.click();
  await expect(path).toHaveValue('/Users/operator/keep-this-path');

  await choose.click();
  await expect(path).toHaveValue('/Users/operator/keep-this-path');
  await expect(
    page.getByText('Could not open the macOS folder picker.'),
  ).toBeVisible();
});

test('operator can monitor a waiting run and consume a scoped approval', async ({
  page,
}) => {
  await page.goto('/runs/e2e-run');
  await expect(
    page.getByRole('heading', { name: 'Approval inbox monitoring' }),
  ).toBeVisible();
  await expect(page.getByLabel('Run status: Waiting')).toBeVisible();

  await page.getByRole('link', { name: 'View Inbox' }).click();
  await expect(page).toHaveURL(/\/inbox\?runId=e2e-run$/);
  await expect(page.getByLabel('Selected request')).toContainText(
    'Merge pull request #42',
  );
  const primaryNavigation = page.getByRole('navigation', {
    name: 'Primary navigation',
  });
  await expect(
    primaryNavigation.getByRole('link', {
      name: 'Inbox, 3 items need attention',
    }),
  ).toBeVisible();
  await expect(page.getByLabel('Agent requests')).toBeVisible();
  await expect(page.getByLabel('Selected request')).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByLabel('Agent requests')).toBeHidden();
  await expect(
    page.getByRole('button', { name: 'Approve request' }),
  ).toBeInViewport();
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.getByText('Review request details').click();
  await expect(page.getByText('scope_hash_42')).toBeVisible();
  await page.evaluate(() => {
    (
      window as Window & { __agentosInboxDocumentMarker?: string }
    ).__agentosInboxDocumentMarker = 'preserved';
  });
  await page.getByRole('button', { name: 'Approve request' }).click();
  await expect(
    primaryNavigation.getByRole('link', {
      name: 'Inbox, 2 items need attention',
    }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () =>
        (window as Window & { __agentosInboxDocumentMarker?: string })
          .__agentosInboxDocumentMarker,
    ),
  ).toBe('preserved');
  await expect(page.getByText('scope_hash_42')).not.toBeVisible();
  await page
    .getByRole('button', { name: /Which deployment window should we use/ })
    .click();
  await expect(
    page.getByRole('heading', {
      name: 'Which deployment window should we use?',
    }),
  ).toBeVisible();
  const choices = page.getByRole('radiogroup', {
    name: /Which deployment window/,
  });
  await expect(choices.getByRole('radio')).toHaveCount(4);
  await expect(page.getByRole('button', { name: 'Send reply' })).toBeDisabled();
  const first = choices.getByRole('radio', {
    name: /Tuesday morning, recommended/i,
  });
  await first.click();
  await expect(first).toBeChecked();
  // Radix moves focus asynchronously and selects while the key is down.
  await page.keyboard.down('ArrowDown');
  await expect(
    choices.getByRole('radio', { name: 'Thursday afternoon' }),
  ).toBeChecked();
  await page.keyboard.up('ArrowDown');
  await choices.getByRole('radio', { name: 'Write my own answer' }).click();
  await expect(page.getByRole('button', { name: 'Send reply' })).toBeDisabled();
  await expect(page.getByLabel('Your reply')).toBeVisible();
  await page.getByLabel('Your reply').fill('Use Tuesday morning.');
  await page.getByRole('button', { name: 'Send reply' }).click();
  await expect(
    primaryNavigation.getByRole('link', {
      name: 'Inbox, 1 item needs attention',
    }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () =>
        (window as Window & { __agentosInboxDocumentMarker?: string })
          .__agentosInboxDocumentMarker,
    ),
  ).toBe('preserved');
  await expect(page.getByText('Reply sent')).toBeVisible();
  await page
    .getByRole('button', { name: /Which deployment window should we use/ })
    .click();
  await expect(
    page.getByLabel('Sent reply').getByText('Use Tuesday morning.'),
  ).toBeVisible();
  await page.reload();
  await page
    .getByRole('button', { name: /Which deployment window should we use/ })
    .click();
  await expect(
    page.getByLabel('Sent reply').getByText('Use Tuesday morning.'),
  ).toBeVisible();
});

test('inbox remains usable on a narrow touch viewport', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/inbox');

  await expect(page.getByRole('heading', { name: 'Inbox' })).toBeVisible();
  await expect(page.getByLabel('Primary navigation')).toBeVisible();
  await expect(page.getByLabel('Agent requests')).toBeVisible();
  await expect(page.getByLabel('Selected request')).toBeHidden();
  await page.getByRole('button', { name: /Which deployment window/ }).click();
  await expect(page.getByLabel('Agent requests')).toBeHidden();
  await expect(page.getByLabel('Selected request')).toBeVisible();
  await page.getByRole('button', { name: /Back to list/ }).click();
  await expect(page.getByLabel('Agent requests')).toBeVisible();
  await page.goto('/inbox?runId=e2e-run');
  await expect(page.getByLabel('Selected request')).toContainText(
    'Merge pull request #42',
  );
  await expect(page.getByLabel('Agent requests')).toBeHidden();
  await expect(page.getByLabel('Selected request')).toBeVisible();
  await page.goto('/inbox?runId=e2e-spec-run');
  const pane = page.getByLabel('Selected request');
  await expect(
    pane.getByRole('heading', { name: 'Deep-copy the todo store' }),
  ).toBeVisible();
  const source = pane.locator('.inbox-acceptance-test-body');
  await expect(source).toBeHidden();
  await pane.getByText('Inspect acceptance tests').click();
  await expect(source).toBeVisible();
  expect(await pane.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBeTruthy();
});

test('inbox project filters remain fully above the mailbox', async ({
  page,
}) => {
  await page.goto('/inbox');

  const filters = page.getByRole('navigation', { name: 'Project filters' });
  const mailbox = page.getByRole('region', { name: 'Inbox mailbox' });
  await expect(filters).toBeVisible();
  await expect(mailbox).toBeVisible();

  const [filtersBox, mailboxBox] = await Promise.all([
    filters.boundingBox(),
    mailbox.boundingBox(),
  ]);
  expect(filtersBox).not.toBeNull();
  expect(mailboxBox).not.toBeNull();
  expect(filtersBox!.y + filtersBox!.height).toBeLessThanOrEqual(mailboxBox!.y);
});

test('operator can sign in via the localhost "Get In" bypass CTA', async ({
  context,
  page,
}) => {
  await context.clearCookies();
  await page.goto('/login');

  const getInButton = page.getByRole('link', { name: 'Get In' });
  await expect(getInButton).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sign Out' })).toHaveCount(0);
  await expect(
    page.getByRole('navigation', { name: 'Primary navigation' }),
  ).toHaveCount(0);
  await getInButton.click();

  await expect(page).toHaveURL('http://127.0.0.1:3107/');
  await expect(
    page.getByRole('heading', {
      level: 1,
      name: `${timeOfDayGreeting()}, test-operator.`,
    }),
  ).toBeVisible();
  await expect(
    page.getByRole('complementary').getByRole('button', { name: 'Sign Out' }),
  ).toBeVisible();
});
