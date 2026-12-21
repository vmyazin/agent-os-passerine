import { test, expect } from '@playwright/test';

test('edit, reorder and skip pending work with durable history', async ({
  page,
}) => {
  await page.goto('/auth/local?returnTo=/projects');
  const title = 'Task recovery ' + crypto.randomUUID().slice(0, 8);
  const result = await page.evaluate(async (title) => {
    const seed = await fetch('/api/test/seed', { method: 'POST' });
    if (!seed.ok) return 'seed failed ' + seed.status;
    const response = await fetch('/api/backlogs', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Idempotency-Key': crypto.randomUUID(),
      },
      body: JSON.stringify({
        projectId: 'e2e-project',
        title,
        items: [
          { title: 'Write notes', description: 'Before editing' },
          { title: 'Add filter', description: 'Sort tasks' },
        ],
      }),
    });
    return response.ok ? 'created' : await response.text();
  }, title);
  expect(result).toBe('created');
  await page.goto('/projects/e2e-project');
  const queue = page
    .locator('article.backlog')
    .filter({ hasText: title })
    .last();
  await queue.getByRole('button', { name: 'Edit' }).first().click();
  await queue.getByLabel('Task title').fill('Release notes');
  await queue.getByLabel('Expected outcome').fill('Document the new filter');
  await queue.getByRole('button', { name: 'Save changes' }).click();
  await expect(queue.getByText('Release notes', { exact: true })).toBeVisible();
  await queue.getByRole('button', { name: 'Move up' }).click();
  await expect(queue.locator('li').first()).toContainText('Add filter');
  await queue.getByRole('button', { name: 'Skip' }).first().click();
  await queue.getByRole('button', { name: 'Confirm skip' }).click();
  await expect(queue.locator('li').first()).toContainText('skipped');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await queue.getByRole('button', { name: 'Edit' }).click();
  await expect(queue.getByLabel('Expected outcome')).toHaveValue(
    'Document the new filter',
  );
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
});

test('retry keeps a link to the failed attempt after a reload', async ({
  page,
}) => {
  await page.goto('/auth/local?returnTo=/projects');
  expect(
    await page.evaluate(
      async () =>
        (await fetch('/api/test/seed?recovery=1', { method: 'POST' })).ok,
    ),
  ).toBeTruthy();
  await page.goto('/projects/e2e-project');
  const queue = page
    .locator('article.backlog')
    .filter({ hasText: 'CSV export' });
  await queue.getByRole('button', { name: 'Retry and resume' }).click();
  const prior = queue.getByRole('link', { name: 'Attempt 1' });
  await expect(prior).toHaveAttribute('href', '/runs/e2e-failed-export');
  await page.reload();
  await expect(prior).toBeVisible();
  await expect(queue.getByRole('button', { name: 'Pause' })).toBeVisible();
  await expect(queue.getByRole('button', { name: 'Delete' })).toHaveCount(0);
});
