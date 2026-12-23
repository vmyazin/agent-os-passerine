import { expect, test } from '@playwright/test';
import {
  issueSession,
  SESSION_COOKIE,
} from '../../apps/control-plane/src/auth/auth';
test.beforeEach(async ({ context, page }) => {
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
});
test('inspect two revisions, exercise the delivery, send feedback and retain decisions across agents', async ({
  page,
}) => {
  test.setTimeout(75000);
  page.setDefaultTimeout(10000);
  expect(
    await page.evaluate(
      async () =>
        (await fetch('/api/test/seed?review=1&recovery=1', { method: 'POST' }))
          .ok,
    ),
  ).toBe(true);
  const reviewIds = new Set<string>();
  page.on('request', (request) => {
    if (request.url().endsWith('/api/review'))
      reviewIds.add(request.postDataJSON().runId);
  });
  await page.goto('/');
  await expect(
    page.getByRole('heading', { name: 'Needs attention' }),
  ).toBeVisible();
  await expect(
    page.getByRole('link', {
      name: /E2E Project · Failed Export completed todos/,
    }),
  ).toBeVisible();
  const card = page.getByRole('article', {
    name: 'Show progress toward five sessions',
  });
  await expect(
    card.getByRole('img', { name: 'Delivered revision · desktop' }),
  ).toBeVisible({ timeout: 20000 });
  await page.screenshot({ path: '.turbo/home.png' });
  await card.getByText('Compare revisions').click();
  await expect(
    card.getByRole('img', { name: 'Previous revision · desktop' }),
  ).toBeVisible({ timeout: 15000 });
  await card.getByText('Mobile', { exact: true }).click();
  await expect(
    card.getByRole('img', { name: 'Previous revision · mobile' }),
  ).toBeVisible();
  await expect(
    card.getByRole('img', { name: 'Delivered revision · mobile' }),
  ).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 1250 });
  await card.screenshot({ path: '.turbo/compare.png' });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect
    .poll(async () =>
      page.locator('main').evaluate((el) => el.scrollWidth - el.clientWidth),
    )
    .toBeLessThanOrEqual(1);
  await expect(
    page.getByRole('complementary').getByRole('link', { name: 'Settings' }),
  ).toBeVisible();
  await expect
    .poll(async () => page.locator('main').evaluate((el) => el.clientWidth))
    .toBeGreaterThan(350);
  await page.locator('.app-content-scroll').evaluate((el) => el.scrollTo(0, 0));
  await page.screenshot({ path: '.turbo/home-mobile.png' });
  await page.setViewportSize({ width: 1280, height: 800 });
  await card.getByText('Test this flow').click();
  const surface = card.getByRole('button', {
    name: 'Click inside the isolated preview',
  });
  const box = (await surface.boundingBox())!;
  await surface.click({
    position: { x: box.width * 0.5, y: box.height * 0.62 },
  });
  await expect(card.getByText(/3 sessions completed/)).toBeVisible({
    timeout: 12000,
  });
  expect([...reviewIds].sort()).toEqual(['e2e-visual-a', 'e2e-visual-b']);
  await card.getByText('Request a change').click();
  await card
    .getByLabel('What should change?')
    .fill('Use a larger number above the progress bar.');
  await card.getByText('Create feedback task').click();
  await card.getByText(/Review paused feedback task/).click();
  await expect(page.getByText('the previous revision')).toHaveAttribute(
    'href',
    '/runs/e2e-visual-b',
  );
  await page
    .locator('details:not([inert]) > summary')
    .filter({ hasText: 'Project memory' })
    .click();
  await page
    .getByLabel('Decisions and constraints')
    .fill('Use large type for session counts.');
  await page.getByText('Save decisions').click();
  await expect(page.getByText(/Project memory · 1/)).toBeVisible();
  for (const model of ['anthropic/claude-sonnet-4-6', 'kimi/kimi-k2.7-code']) {
    await page.goto('/settings');
    await page.locator('#run-model').selectOption(model);
    await page.getByText('Save model', { exact: true }).click();
    await expect(page.locator('#run-model-message')).toContainText('Saved');
  }
  await page.goto('/projects/e2e-project');
  await page
    .locator('details:not([inert]) > summary')
    .filter({ hasText: 'Project memory' })
    .click();
  await expect(page.getByLabel('Decisions and constraints')).toHaveValue(
    'Use large type for session counts.',
  );
});

test('local setup requires explicit consent, then an operator can grant and withdraw a scoped milestone', async ({
  page,
}) => {
  test.setTimeout(32000);
  page.setDefaultTimeout(6500);
  await page.goto('/projects');
  await page.getByRole('link', { name: 'Add project' }).click();
  await expect(
    page.getByRole('navigation').getByRole('link', { name: /^Projects/ }),
  ).toHaveAttribute('aria-current', 'page');
  await page.getByRole('button', { name: 'Start from scratch' }).click();
  const projectName = 'trial-' + Date.now();
  await page.getByLabel('New project name').fill(projectName);
  await page.getByRole('button', { name: 'Create project' }).click();
  const testCommand = page.getByLabel('Test command');
  await expect(testCommand).toHaveValue('node --test', { timeout: 15000 });
  const reviewUrl = page.url();
  await page.getByRole('link', { name: 'Plan from a brief' }).click();
  await expect(page.getByLabel('Project brief')).toBeVisible();
  await page.goto(reviewUrl);
  await expect(testCommand).toHaveValue('node --test');
  const agent = page.getByRole('combobox', { name: 'Agent', exact: true });
  if (await agent.isEnabled()) await agent.selectOption('kimi/kimi-k2.7-code');
  await expect(agent.locator('option[value="codex/chatgpt"]')).toHaveJSProperty(
    'disabled',
    true,
  );
  const configure = page.getByRole('button', {
    name: 'Run baseline and configure',
  });
  await expect(configure).toBeDisabled();
  const consent = page.getByLabel('Allow this workspace');
  await consent.check();
  await page.getByLabel('Budget per task').fill('5');
  await expect(consent).not.toBeChecked();
  await consent.check();
  await configure.click();
  await expect(page.getByText(/Baseline passed with/)).toBeVisible({
    timeout: 16000,
  });
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(projectName);
  const open = page.getByRole('link', { name: 'Open project' });
  await expect(open).toBeInViewport();
  await expect(open).toHaveCSS('display', 'inline-flex');
  await expect(open).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  for (const name of ['Choose another project', 'Advanced setup']) {
    await expect(page.getByRole('link', { name })).toHaveCSS(
      'background-color',
      'rgba(0, 0, 0, 0)',
    );
  }
  await open.click();
  await page.setViewportSize({ width: 390, height: 844 });
  const feature = page.getByRole('button', { name: 'Add a feature' });
  const plan = page.getByRole('button', { name: 'Plan from a brief' });
  await expect(feature).toBeInViewport();
  await expect(plan).toBeInViewport();
  const viewport = page.locator('.app-content-scroll').first();
  expect(await viewport.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(
    0,
  );
  await feature.click();
  await expect(plan).toBeHidden();
  await expect(page.getByLabel('What should it build?')).toBeVisible();
  expect(await viewport.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(
    0,
  );
  await page
    .locator('.start-run-form')
    .getByRole('button', { name: 'Cancel' })
    .click();
  await plan.click();
  await expect(feature).toBeHidden();
  await page.locator('#alpha').getByRole('button', { name: 'Cancel' }).click();
  await expect(feature).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.getByText('Create a backlog', { exact: true }).click();
  await page.getByLabel('Backlog title').fill('Visual fixes');
  await page.getByLabel('Item 1 title').fill('Increase heading size');
  await page.getByLabel('Item 1 description').fill('Show a large heading.');
  await page.getByLabel('Start paused').check();
  await page.getByText('Create backlog (1)').click();
  await page
    .locator('details:not([inert]) > summary')
    .filter({ hasText: 'Delegate this milestone' })
    .click();
  await page.getByLabel('Allowed file').fill('index.html');
  await page.getByLabel('Required text').fill('<h1>');
  // Project memory has its own agent choice, so scope this to the grant.
  await page
    .locator('.owner-panel')
    .filter({ hasText: 'Delegate this milestone' })
    .locator('select')
    .first()
    .selectOption('kimi/kimi-k2.7-code');
  await page.getByLabel('I authorize these tasks').check();
  await page.getByRole('button', { name: 'Approve scope' }).click();
  await page
    .locator('details:not([inert]) > summary')
    .filter({ hasText: /Delegated to kimi/ })
    .click();
  await page.getByText('Return to supervised approval').click();
  await expect(page.getByText('Delegate this milestone')).toBeVisible();
});

for (const viewport of [
  { width: 1366, height: 840 },
  { width: 390, height: 844 },
]) {
  test(
    'project settings review and apply at ' + viewport.width + 'px',
    async ({ page }) => {
      test.setTimeout(55000);
      await page.setViewportSize(viewport);
      const button = (name: string) =>
        page.getByRole('button', { name, exact: true });
      const fits = async () => {
        for (const selector of ['main', '.app-content-scroll']) {
          expect(
            await page
              .locator(selector)
              .evaluate((el) => el.scrollWidth - el.clientWidth),
            selector,
          ).toBe(0);
        }
      };
      await page.goto('/configuration');
      await expect(page).toHaveURL(/\/settings$/);
      await expect(
        page.getByRole('heading', { name: 'Agents and connections' }),
      ).toBeVisible();
      await expect(page.getByText('Project settings')).toHaveCount(0);
      await button('Connect Codex').click();
      await expect(page.getByText('codex login')).toBeVisible();
      await expect(page.getByText('claude auth login')).toHaveCount(0);
      await button('Connect Claude Code').click();
      await expect(page.getByText('codex login')).toHaveCount(0);
      await expect(page.getByText('claude auth login')).toBeVisible();
      await fits();
      await button('Check again').click();
      await expect(
        page.getByText('Subscription status updated.'),
      ).toBeVisible();
      await button('Close').click();
      await page.getByText('Add another API key').click();
      const provider = page.getByRole('combobox', { name: 'Provider' });
      await provider.selectOption('deepseek');
      const keyInput = page.getByLabel('DeepSeek API key');
      await keyInput.fill('throwaway-test-key');
      await button('Cancel').click();
      await provider.selectOption('deepseek');
      await expect(keyInput).toHaveValue('');
      await fits();
      const model = page.locator('#run-model');
      if ((await model.inputValue()) !== 'kimi/kimi-k2.7-code') {
        await model.selectOption('kimi/kimi-k2.7-code');
        await button('Save model').click();
        await expect(page.locator('#run-model-message')).toContainText('Saved');
      }
      await page.goto('/setup?advanced=1');
      await expect(button('Apply configuration')).toBeDisabled();
      await fits();
      await page.goto('/setup');
      await button('Start from scratch').click();
      const name = 'settings-' + Date.now();
      await page.getByLabel('New project name').fill(name);
      await button('Create project').click();
      await page.getByLabel('Allow this workspace').waitFor();
      const importedId = new URL(page.url()).searchParams.get('projectId');
      await page.goto('/projects/' + importedId + '/settings');
      const setup = page.getByRole('link', { name: 'Configure this project' });
      await expect(setup).toHaveAttribute(
        'href',
        '/setup?projectId=' + importedId,
      );
      await setup.click();
      await page.getByLabel('Allow this workspace').check();
      await button('Run baseline and configure').click();
      await page.getByRole('link', { name: 'Open project' }).click();
      await page.getByRole('link', { name: 'Project settings' }).click();
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(name);
      const projectId = new URL(page.url()).pathname.split('/')[2]!;
      await page.goto('/configuration?projectId=' + projectId);
      await expect(page).toHaveURL(
        new RegExp('/projects/' + projectId + '/settings$'),
      );
      await expect(
        page.getByRole('link', { name: 'Global override' }),
      ).toHaveAttribute('href', '/settings#run-model-settings');
      await expect(
        page.getByText('node --test', { exact: true }),
      ).toBeVisible();
      const advanced = page.getByText('Advanced configuration', {
        exact: true,
      });
      const source = page.getByLabel('Redacted configuration YAML');
      await expect(source).toBeHidden();
      await fits();
      await advanced.click();
      await page.getByText('View redacted source').click();
      await expect(source).toBeVisible();
      await fits();
      await page.getByText('View redacted source').click();
      await button('Edit configuration').click();
      const yaml = page.getByLabel('Project configuration YAML');
      const original = await yaml.inputValue();
      expect(original).toContain('localPath:');
      const preview = button('Preview changes');
      const apply = button('Apply configuration');
      await expect(apply).toBeDisabled();
      await preview.click();
      await expect(page.getByText('No changes to apply.')).toBeVisible();
      await expect(apply).toBeDisabled();
      await yaml.fill(
        original.replace(/localPath:.*/, 'localPath: /different/repository'),
      );
      await preview.click();
      await expect(
        page.getByText(/belongs to a different project/),
      ).toBeVisible();
      await expect(apply).toBeDisabled();
      await fits();
      const change = original.replace(
        /dailyMicrodollars: \d+/,
        'dailyMicrodollars: 31000000',
      );
      await yaml.fill(change);
      await preview.click();
      const review = page.getByLabel('Configuration preview');
      await expect(review).toContainText(name);
      await expect(review).toContainText('Current revision 1');
      await expect(review).toContainText('dailyMicrodollars');
      await expect(review).toContainText('→ $31');
      await expect(apply).toBeEnabled();
      await fits();
      await yaml.fill(change + '\n');
      await expect(apply).toBeDisabled();
      await button('Cancel').click();
      await button('Edit configuration').click();
      await expect(yaml).toHaveValue(original);
      await yaml.fill(change);
      await preview.click();
      await apply.click();
      await expect(
        page.getByText('Configuration saved. Revision 2 is active.'),
      ).toBeVisible();
      await expect(page.getByText(/\$31 per day/)).toBeVisible();
      await fits();
    },
  );
}
