import { execFileSync } from 'node:child_process';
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
test('a brief is a durable draft and a stale tab cannot edit it', async ({
  page,
}) => {
  await page.goto('/api/health');
  await page.evaluate(() => fetch('/api/test/seed', { method: 'POST' }));
  await page.goto('/projects/e2e-project');
  await page.getByRole('button', { name: 'Start from a brief' }).click();
  await page
    .getByLabel('Project brief')
    .fill('Track invoices and mark them paid.');
  await page.getByRole('button', { name: 'Save draft' }).click();
  await expect(
    page.getByRole('button', { name: 'Generate proposal' }),
  ).toBeDisabled({ timeout: 10000 });
  await page.reload();
  await expect(page.getByLabel('Project brief')).toHaveValue(
    'Track invoices and mark them paid.',
  );
  const status = await page.evaluate(
    async () =>
      (
        await fetch('/api/alpha', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            projectId: 'e2e-project',
            action: 'save',
            key: crypto.randomUUID(),
            revision: 0,
            brief: 'stale',
          }),
        })
      ).status,
  );
  expect(status).toBe(409);
  await page.getByRole('button', { name: 'Discard draft' }).click();
  await expect(
    page.getByRole('button', { name: 'Start from a brief' }),
  ).toBeVisible();
});

test('isolated journey evidence rejects hidden or ambiguous success text', () => {
  const checks = JSON.parse(
    execFileSync(process.execPath, ['scripts/verify-alpha.mjs'], {
      input: JSON.stringify({
        html: '<output aria-label="Total">25.00</output><span hidden>30.00</span><button>Save</button><button>Save</button>',
        journeys: [
          {
            id: 'total',
            steps: [{ action: 'expect', label: 'Total', value: '30.00' }],
          },
          {
            id: 'ambiguous',
            steps: [
              { action: 'click', label: 'Save' },
              { action: 'expect', label: 'Total', value: '25.00' },
            ],
          },
          {
            id: 'correct',
            steps: [{ action: 'expect', label: 'Total', value: '25.00' }],
          },
        ],
      }),
      encoding: 'utf8',
      timeout: 15000,
    }),
  );
  expect(checks).toMatchObject([
    { observed: 'Total = 25.00', passed: false },
    { passed: false },
    { passed: true },
  ]);
});
