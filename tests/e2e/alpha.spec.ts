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
  await page.getByRole('button', { name: 'Plan from a brief' }).click();
  await page
    .getByLabel('Project brief')
    .fill('Track invoices and mark them paid.');
  await page.getByRole('button', { name: 'Save draft' }).click();
  await expect(
    page.getByRole('button', { name: 'Generate proposal' }),
  ).toBeDisabled({ timeout: 10000 });
  const panel = page.getByRole('region', { name: 'Alpha plan' });
  await expect(panel.getByRole('checkbox')).toHaveCount(0);
  await expect(panel.getByLabel('Proposal agent')).toBeEnabled();
  await panel
    .getByLabel('Proposal agent')
    .selectOption('anthropic/claude-haiku-4-5');
  await expect(panel.getByText(/Metered API request/)).toBeVisible();
  await expect(
    panel.getByRole('button', {
      name: 'Generate proposal with Claude Haiku 4.5',
    }),
  ).toBeEnabled();
  await panel.getByText('What gets shared?').click();
  await expect(panel.getByText(/No repository files/)).toBeVisible();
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
    page.getByRole('button', { name: 'Plan from a brief' }),
  ).toBeVisible();
});

test('isolated journey evidence rejects hidden or ambiguous success text', () => {
  const checks = JSON.parse(
    execFileSync(process.execPath, ['scripts/verify-alpha.mjs'], {
      input: JSON.stringify({
        html: `<output aria-label="Total"><strong>25</strong>.00</output><span hidden>30.00</span><button>Save</button><button>Save</button>
<div style="overflow:hidden;height:0"><output aria-label="Clipped">30.00</output></div>
<output aria-label="Transparent"><span style="opacity:0">30.00</span></output>
<output aria-label="Clear"><span style="color:transparent">30.00</span></output>
<div style="position:relative"><output aria-label="Covered">30.00</output><div style="position:absolute;inset:0;background:white">25.00</div></div>`,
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
          ...['Clipped', 'Transparent', 'Clear', 'Covered'].map((label) => ({
            id: label,
            steps: [{ action: 'expect', label, value: '30.00' }],
          })),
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
    ...Array(4).fill({ passed: false }),
  ]);
});

test('a project question saves the selected alternative on mobile', async ({
  page,
}) => {
  const seeded = await page.evaluate(
    async () =>
      (await fetch('/api/test/seed?question=1', { method: 'POST' })).ok,
  );
  expect(seeded).toBe(true);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/projects/e2e-project#alpha');
  const panel = page.getByRole('region', { name: 'Alpha plan' });
  await expect(panel.getByRole('radio')).toHaveCount(4);
  await expect(panel.getByRole('radio', { checked: true })).toHaveCount(0);
  await expect(panel.getByRole('radio', { name: /recommended/i })).toHaveCount(
    1,
  );
  expect(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  );
  await panel.getByText('Build a path').click();
  await expect(
    panel.getByRole('radio', { name: 'Build a path' }),
  ).toBeChecked();
  await expect(
    panel.getByLabel('Delivery stages').locator('[aria-current]'),
  ).toHaveText('Discuss');
  await expect(
    panel.getByText('Reach 100 points.', { exact: false }),
  ).toBeVisible();
  await panel
    .getByLabel('Proposal agent')
    .selectOption('anthropic/claude-haiku-4-5');
  await expect(panel.getByText(/Metered API request/)).toBeVisible();
  // Reject the request before any provider can be called, as a stale project would.
  const turns: unknown[] = [];
  await page.route('**/api/alpha', async (route) => {
    const payload = route.request().postDataJSON();
    if (payload.action !== 'generate') return route.continue();
    turns.push(payload);
    await route.fulfill({
      status: 409,
      json: { error: { message: 'The agent or project changed.' } },
    });
  });
  await panel
    .getByRole('button', { name: 'Continue with Claude Haiku 4.5' })
    .click();
  await expect(panel.getByRole('alert')).toContainText(
    'The agent or project changed.',
  );
  await expect(
    panel.getByRole('radio', { name: 'Build a path' }),
  ).toBeChecked();
  await panel.getByRole('button', { name: 'Save for later' }).click();
  await expect(panel.getByText('Answer saved')).toBeVisible();
  expect(turns).toEqual([
    expect.objectContaining({
      modelId: 'anthropic/claude-haiku-4-5',
      billing: 'metered',
      mode: 'brief',
      turn: {
        kind: 'answer',
        text: 'Connect tiles from edge to edge and earn a bonus for every bend.',
      },
    }),
  ]);
  await page.reload();
  await expect(
    panel.getByText(/Connect tiles from edge to edge/),
  ).toBeVisible();
  await expect(panel.getByRole('radio')).toHaveCount(0);
  await panel.getByText('Planning details').click();
  await panel.getByRole('button', { name: 'Discard draft' }).click();
  await expect(
    page.getByRole('button', { name: 'Plan from a brief' }),
  ).toBeVisible();
});

test('a portable plan restores the conversation without carrying authority into the demo', async ({
  page,
}) => {
  await page.evaluate(() => fetch('/api/test/seed', { method: 'POST' }));
  await page.goto('/projects/e2e-project');
  await page.getByRole('button', { name: 'Plan from a brief' }).click();
  const panel = page.locator('#alpha');
  const backup = {
    format: 'passerine-plan-v1',
    brief: 'Build a one-page counter.',
    answers: [{ question: 'Increment?', answer: 'Count by two.' }],
    plan: {
      version: 'alpha-v1',
      summary: 'Count in pairs',
      assumptions: [],
      exclusions: [],
      journeys: [
        {
          id: 'count',
          outcome: 'See two',
          sample: 'One click',
          steps: [
            { action: 'click', label: 'Add' },
            { action: 'expect', label: 'Total', value: '2' },
          ],
          manual: null,
        },
      ],
      milestones: [{ id: 'm', title: 'Counter', journeyIds: ['count'] }],
      tasks: [
        {
          id: 't',
          title: 'Add counter',
          description: 'Implement a counter.',
          milestoneId: 'm',
          journeyIds: ['count'],
          after: [],
          path: 'index.html',
          contains: 'Total',
        },
      ],
    },
  };
  const restore = async (data: unknown) => {
    const result = page.waitForResponse((response) =>
      response.url().endsWith('/api/alpha'),
    );
    await panel.getByLabel('Saved plan file').setInputFiles({
      name: 'backup.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(data)),
    });
    return (await result).status();
  };
  await panel.getByText('Restore a saved plan').click();
  expect(await restore({ ...backup, approvedId: 'forged' })).toBe(422);
  await expect(panel.getByRole('alert')).toBeVisible();
  expect(await restore(backup)).toBe(200);
  await expect(
    panel.getByText('Count by two.', { exact: true }).first(),
  ).toBeVisible();
  await panel.getByRole('button', { name: 'Continue to build' }).click();
  await expect(
    panel.getByRole('button', { name: 'Approve and start' }),
  ).toHaveCount(0);
  const file = page.waitForEvent('download');
  await panel
    .getByRole('button', { name: 'Save plan for local build' })
    .click();
  const { readFile } = await import('node:fs/promises');
  expect(JSON.parse(await readFile(await (await file).path(), 'utf8'))).toEqual(
    backup,
  );
  await panel.getByText('Project brief and planning details').click();
  await panel.getByRole('button', { name: 'Discard draft' }).click();
  await expect(
    page.getByRole('button', { name: 'Plan from a brief' }),
  ).toBeVisible();
});
